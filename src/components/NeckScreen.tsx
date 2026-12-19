import { useCallback, useEffect, useRef, useState } from 'react';
import { CHORD_MAP, CHORDS, STRINGS } from '../data/chords';
import {
  DEFAULT_NECK_CALIBRATION,
  getOrCreateDeviceId,
  loadProfile,
  saveProfile,
} from '../storage/calibrationStorage';
import type {
  ChordId,
  ConnectionStatus,
  FretArray,
  LatencyStats,
  NeckCalibration,
  PeerDiagnostics,
  SavedPairProfile,
} from '../types/guitar';
import { PeerManager } from '../webrtc/PeerManager';
import { CalibrationWizard, shortestSignedAngle } from './CalibrationWizard';
import { PairingPanel } from './PairingPanel';

interface NeckScreenProps {
  onBack: () => void;
  cssRotated?: boolean;
}

interface ActiveFinger {
  pointerId: number;
  stringIndex: number;
  fret: number;
}

const VISIBLE_FRETS = 6;
const MAX_BASE_FRET = 10; // Frets 10..15
const INLAY_SINGLE = new Set([3, 5, 7, 9, 15]);
const TILT_DEADZONE_DEG = 5;
const BEND_SEND_INTERVAL_MS = 33;
const SLIDE_HYSTERESIS = 0.18;

const GUIDE_OPTIONS: readonly ChordId[] = ['Em', 'G', 'C', 'D', 'Am', 'E'];

function triggerHapticTick(): void {
  try {
    navigator.vibrate?.(12);
  } catch {
    // Ignore unsupported environments
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function computeFretArrayFromFingers(
  fingers: ActiveFinger[],
  guideChord: ChordId | null,
  holdGuide: boolean,
): FretArray {
  if (holdGuide && guideChord) {
    return [...CHORD_MAP[guideChord].frets] as FretArray;
  }

  const out: FretArray = [0, 0, 0, 0, 0, 0];
  for (const f of fingers) {
    const current = out[f.stringIndex] ?? 0;
    if (f.fret > current) {
      out[f.stringIndex] = f.fret;
    }
  }
  return out;
}

function arraysEqual(a: FretArray, b: FretArray): boolean {
  for (let i = 0; i < 6; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function NeckScreen({ onBack, cssRotated = false }: NeckScreenProps) {
  const peerRef = useRef<PeerManager | null>(null);
  const localDeviceIdRef = useRef<string>(getOrCreateDeviceId());
  const fretboardRef = useRef<HTMLDivElement | null>(null);
  const fingersRef = useRef<Map<number, ActiveFinger>>(new Map());
  const lastSentFretsRef = useRef<FretArray>([0, 0, 0, 0, 0, 0]);
  const lastBendSentRef = useRef<{ value: number; ts: number }>({ value: 0, ts: 0 });
  const cssRotatedRef = useRef<boolean>(cssRotated);

  useEffect(() => {
    cssRotatedRef.current = cssRotated;
  }, [cssRotated]);

  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('idle');
  const [latency, setLatency] = useState<LatencyStats>({
    rttMs: null,
    oneWayMs: null,
    lastPongAt: null,
  });
  const [diagnostics, setDiagnostics] = useState<PeerDiagnostics>({
    iceState: 'new',
    candidateSummary: 'none yet',
  });
  const [pairError, setPairError] = useState<string | null>(null);
  const [answerCode, setAnswerCode] = useState<string | null>(null);
  const [activePairId, setActivePairId] = useState<string | null>(null);

  // Calibration & resync state
  const [calibration, setCalibration] = useState<NeckCalibration>(DEFAULT_NECK_CALIBRATION);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [resyncPromptProfile, setResyncPromptProfile] = useState<SavedPairProfile | null>(null);

  // Sliding 6-fret window state (1..10 -> shows baseFret .. baseFret + 5)
  const [baseFret, setBaseFret] = useState<number>(1);
  const [reversedFrets, setReversedFrets] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem('pocketaxe:neckReversed');
      return stored === null ? true : stored === 'true';
    } catch {
      return true;
    }
  });
  const [motionEnabled, setMotionEnabled] = useState<boolean>(true);
  const [activeFingers, setActiveFingers] = useState<ActiveFinger[]>([]);
  const [bend, setBend] = useState<number>(0);

  // Optional beginner Chord Guide overlay
  const [guideOpen, setGuideOpen] = useState<boolean>(false);
  const [guideChord, setGuideChord] = useState<ChordId | null>(null);
  const [holdGuide, setHoldGuide] = useState<boolean>(false);

  // Refs for low-latency sensor & pointer callbacks
  const baseFretRef = useRef<number>(baseFret);
  const reversedFretsRef = useRef<boolean>(reversedFrets);
  const motionEnabledRef = useRef<boolean>(motionEnabled);
  const calibrationRef = useRef<NeckCalibration>(calibration);
  const bendRef = useRef<number>(bend);
  const guideChordRef = useRef<ChordId | null>(guideChord);
  const holdGuideRef = useRef<boolean>(holdGuide);

  useEffect(() => {
    baseFretRef.current = baseFret;
  }, [baseFret]);

  useEffect(() => {
    reversedFretsRef.current = reversedFrets;
  }, [reversedFrets]);

  useEffect(() => {
    motionEnabledRef.current = motionEnabled;
  }, [motionEnabled]);

  useEffect(() => {
    calibrationRef.current = calibration;
  }, [calibration]);

  useEffect(() => {
    bendRef.current = bend;
  }, [bend]);

  useEffect(() => {
    guideChordRef.current = guideChord;
  }, [guideChord]);

  useEffect(() => {
    holdGuideRef.current = holdGuide;
  }, [holdGuide]);

  const sendFretState = useCallback(
    (frets: FretArray, bendVal: number, chord: ChordId | null = null) => {
      let highest = 0;
      for (const f of frets) {
        if (f !== null && f > highest) highest = f;
      }
      peerRef.current?.sendState({
        fret: highest,
        frets,
        chord,
        bend: Math.round(bendVal * 100) / 100,
        mute: false,
        ts: Date.now(),
      });
    },
    [],
  );

  const syncFingersAndSend = useCallback(
    (force = false) => {
      const list = Array.from(fingersRef.current.values());
      setActiveFingers(list);

      const nextFrets = computeFretArrayFromFingers(
        list,
        guideChordRef.current,
        holdGuideRef.current,
      );
      if (force || !arraysEqual(nextFrets, lastSentFretsRef.current)) {
        lastSentFretsRef.current = nextFrets;
        sendFretState(
          nextFrets,
          bendRef.current,
          holdGuideRef.current ? guideChordRef.current : null,
        );
      }
    },
    [sendFretState],
  );

  useEffect(() => {
    const peer = new PeerManager({
      localDeviceId: localDeviceIdRef.current,
      role: 'neck',
      onStatusChange: (status) => {
        setConnStatus(status);
        if (status === 'disconnected' || status === 'idle') {
          setActivePairId(null);
        }
      },
      onPeerIdentified: (pairId) => {
        setActivePairId(pairId);
        const existing = loadProfile(pairId);
        if (existing) {
          setResyncPromptProfile(existing);
        } else {
          saveProfile({
            pairId,
            role: 'neck',
            neckCalibration: calibrationRef.current,
            audioPreset: 'acoustic',
            lastPairedAt: new Date().toISOString(),
          });
        }
      },
      onStatePacket: () => {
        // Neck is sender
      },
      onLatencyChange: setLatency,
      onDiagnosticsChange: setDiagnostics,
      onError: setPairError,
    });
    peerRef.current = peer;

    return () => {
      peer.dispose();
      peerRef.current = null;
    };
  }, []);

  // DeviceOrientation drives BOTH left-to-right fret sliding AND upward tilt pitch bend
  useEffect(() => {
    const onOrientation = (e: DeviceOrientationEvent) => {
      const cal = calibrationRef.current;

      // 1. Full 3D calibrated orientation arc (alpha, beta, gamma) -> zero-drift fret sliding
      if (
        motionEnabledRef.current &&
        cal.motionSlideEnabled &&
        (e.alpha !== null || e.beta !== null || e.gamma !== null)
      ) {
        const vA = shortestSignedAngle(cal.leftAlpha, cal.rightAlpha);
        const vB = (cal.rightBeta ?? cal.neutralBeta) - cal.neutralBeta;
        const vG = (cal.rightGamma ?? cal.neutralGamma) - cal.neutralGamma;
        const magSq = vA * vA + vB * vB + vG * vG;

        if (magSq >= 36) {
          const dA = shortestSignedAngle(cal.leftAlpha, e.alpha ?? cal.leftAlpha);
          const dB = (e.beta ?? cal.neutralBeta) - cal.neutralBeta;
          const dG = (e.gamma ?? cal.neutralGamma) - cal.neutralGamma;
          const dot = dA * vA + dB * vB + dG * vG;
          const progress = clamp(dot / magSq, 0, 1);
          const targetFloat = 1 + progress * (MAX_BASE_FRET - 1);
          const currentBase = baseFretRef.current;

          let nextBase = currentBase;
          if (targetFloat > currentBase + 0.5 + SLIDE_HYSTERESIS) {
            nextBase = Math.min(MAX_BASE_FRET, Math.round(targetFloat));
          } else if (targetFloat < currentBase - 0.5 - SLIDE_HYSTERESIS) {
            nextBase = Math.max(1, Math.round(targetFloat));
          }

          if (nextBase !== currentBase) {
            baseFretRef.current = nextBase;
            setBaseFret(nextBase);
            triggerHapticTick();
          }
        }
      }

      // 2. Tilt pitch bend
      if (cal.tiltEnabled && e.beta !== null && e.gamma !== null) {
        const delta = Math.hypot(e.beta - cal.neutralBeta, e.gamma - cal.neutralGamma);
        const effectiveDelta = Math.max(0, delta - TILT_DEADZONE_DEG);
        const maxRange = Math.max(10, cal.maxTiltBendDeg - TILT_DEADZONE_DEG);
        const nextBend = Math.min(2, Math.round((effectiveDelta / maxRange) * 200) / 100);

        setBend(nextBend);
        bendRef.current = nextBend;

        const now = performance.now();
        const prev = lastBendSentRef.current;
        if (
          Math.abs(nextBend - prev.value) >= 0.05 &&
          now - prev.ts >= BEND_SEND_INTERVAL_MS
        ) {
          lastBendSentRef.current = { value: nextBend, ts: now };
          sendFretState(
            lastSentFretsRef.current,
            nextBend,
            holdGuideRef.current ? guideChordRef.current : null,
          );
        }
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, [sendFretState]);

  const mapPointerToStringAndFret = useCallback(
    (clientX: number, clientY: number): { stringIndex: number; fret: number } | null => {
      const board = fretboardRef.current;
      if (!board) return null;
      const rect = board.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const xRaw = cssRotatedRef.current
        ? (clientY - rect.top) / rect.height
        : (clientX - rect.left) / rect.width;
      const yNorm = clamp(
        cssRotatedRef.current
          ? (rect.right - clientX) / rect.width
          : (clientY - rect.top) / rect.height,
        0,
        0.9999,
      );
      const stringIndex = Math.floor(yNorm * STRINGS.length);

      const { minTouchNorm, maxTouchNorm } = calibrationRef.current;
      const span = Math.max(0.35, maxTouchNorm - minTouchNorm);
      const xNorm = clamp((xRaw - minTouchNorm) / span, 0, 0.9999);
      const col = Math.floor(xNorm * VISIBLE_FRETS);
      const fret = reversedFretsRef.current
        ? baseFretRef.current + VISIBLE_FRETS - 1 - col
        : baseFretRef.current + col;

      return { stringIndex, fret };
    },
    [],
  );

  const handleFretboardPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pos = mapPointerToStringAndFret(e.clientX, e.clientY);
      if (!pos) return;

      fingersRef.current.set(e.pointerId, {
        pointerId: e.pointerId,
        stringIndex: pos.stringIndex,
        fret: pos.fret,
      });
      triggerHapticTick();
      syncFingersAndSend();
    },
    [mapPointerToStringAndFret, syncFingersAndSend],
  );

  const handleFretboardPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const prev = fingersRef.current.get(e.pointerId);
      if (!prev) return;
      e.preventDefault();

      const pos = mapPointerToStringAndFret(e.clientX, e.clientY);
      if (!pos) return;

      if (pos.stringIndex !== prev.stringIndex || pos.fret !== prev.fret) {
        fingersRef.current.set(e.pointerId, {
          pointerId: e.pointerId,
          stringIndex: pos.stringIndex,
          fret: pos.fret,
        });
        triggerHapticTick();
        syncFingersAndSend();
      }
    },
    [mapPointerToStringAndFret, syncFingersAndSend],
  );

  const handleFretboardPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (fingersRef.current.delete(e.pointerId)) {
        syncFingersAndSend();
      }
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    },
    [syncFingersAndSend],
  );

  const shiftBaseFret = useCallback((delta: number) => {
    setBaseFret((prev) => {
      const next = clamp(prev + delta, 1, MAX_BASE_FRET);
      if (next !== prev) {
        baseFretRef.current = next;
        triggerHapticTick();
      }
      return next;
    });
  }, []);

  const handleAcceptOffer = useCallback(async (offerCode: string) => {
    const peer = peerRef.current;
    if (!peer) return;
    setPairError(null);
    setAnswerCode(null);
    try {
      const code = await peer.acceptOfferAndCreateAnswer(offerCode);
      setAnswerCode(code);
    } catch {
      // Surfaced via callback
    }
  }, []);

  const handleDisconnect = useCallback(() => {
    peerRef.current?.disconnect();
    setAnswerCode(null);
    setPairError(null);
    setActivePairId(null);
    setResyncPromptProfile(null);
  }, []);

  const handleResyncNo = useCallback(() => {
    if (resyncPromptProfile) {
      setCalibration(resyncPromptProfile.neckCalibration);
      calibrationRef.current = resyncPromptProfile.neckCalibration;
      setMotionEnabled(resyncPromptProfile.neckCalibration.motionSlideEnabled);
    }
    setResyncPromptProfile(null);
  }, [resyncPromptProfile]);

  const handleResyncYes = useCallback(() => {
    setResyncPromptProfile(null);
    setPairModalOpen(false);
    setWizardOpen(true);
  }, []);

  const handleCalibrationComplete = useCallback(
    (nextCal: NeckCalibration) => {
      setCalibration(nextCal);
      calibrationRef.current = nextCal;
      setMotionEnabled(nextCal.motionSlideEnabled);
      setWizardOpen(false);
      if (activePairId) {
        saveProfile({
          pairId: activePairId,
          role: 'neck',
          neckCalibration: nextCal,
          audioPreset: 'acoustic',
          lastPairedAt: new Date().toISOString(),
        });
      }
    },
    [activePairId],
  );

  const handleSelectGuide = useCallback(
    (chord: ChordId | null) => {
      setGuideChord(chord);
      guideChordRef.current = chord;
      if (chord === null) {
        setHoldGuide(false);
        holdGuideRef.current = false;
      }
      if (holdGuideRef.current) {
        syncFingersAndSend(true);
      }
    },
    [syncFingersAndSend],
  );

  const handleToggleHoldGuide = useCallback(() => {
    setHoldGuide((prev) => {
      const next = !prev;
      holdGuideRef.current = next;
      syncFingersAndSend(true);
      return next;
    });
  }, [syncFingersAndSend]);

  const handleToggleFretOrder = useCallback(() => {
    setReversedFrets((prev) => {
      const next = !prev;
      reversedFretsRef.current = next;
      try {
        window.localStorage.setItem('pocketaxe:neckReversed', String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const isConnected = connStatus === 'connected';
  const visibleFrets = Array.from({ length: VISIBLE_FRETS }, (_, i) =>
    reversedFrets ? baseFret + VISIBLE_FRETS - 1 - i : baseFret + i,
  );
  const guideFrets = guideChord ? CHORD_MAP[guideChord].frets : null;
  const fretToCol = (fret: number) =>
    reversedFrets ? baseFret + VISIBLE_FRETS - 1 - fret : fret - baseFret;

  // Build quick lookup of pressed positions inside the visible 6-fret window
  const pressedSet = new Set<string>();
  for (const f of activeFingers) {
    pressedSet.add(`${f.stringIndex}:${f.fret}`);
  }

  return (
    <main className="neck-real-screen">
      {/* Slim translucent top bezel */}
      <header className="guitar-hud-bar">
        <button type="button" className="hud-btn" onClick={onBack} aria-label="Back to roles">
          &larr;
        </button>

        <div className="hud-group">
          <button
            type="button"
            className="hud-btn"
            onClick={() => shiftBaseFret(-1)}
            disabled={baseFret <= 1}
            aria-label="Shift to lower frets"
          >
            ◀
          </button>
          <span className="hud-fret-range">
            {reversedFrets
              ? `F${baseFret + VISIBLE_FRETS - 1}–${baseFret}`
              : `F${baseFret}–${baseFret + VISIBLE_FRETS - 1}`}
          </span>
          <button
            type="button"
            className="hud-btn"
            onClick={() => shiftBaseFret(1)}
            disabled={baseFret >= MAX_BASE_FRET}
            aria-label="Shift to higher frets"
          >
            ▶
          </button>
        </div>

        <button
          type="button"
          className="hud-btn"
          onClick={handleToggleFretOrder}
          title="Flip fret numbering direction"
        >
          {reversedFrets ? '6→1' : '1→6'}
        </button>

        <button
          type="button"
          className={`hud-btn ${motionEnabled ? 'is-on' : ''}`}
          onClick={() => setMotionEnabled((m) => !m)}
          title="Toggle left-to-right motion fret sliding"
        >
          {motionEnabled ? 'Slide ON' : 'Locked'}
        </button>

        <button
          type="button"
          className={`hud-btn ${guideChord ? 'is-on' : ''}`}
          onClick={() => setGuideOpen((o) => !o)}
        >
          {guideChord ? `Guide: ${guideChord}` : 'Guide'}
        </button>

        <button type="button" className="hud-btn" onClick={() => setWizardOpen(true)}>
          Cal
        </button>

        <button
          type="button"
          className={`pair-pill-btn ${isConnected ? 'is-connected' : ''}`}
          onClick={() => setPairModalOpen(true)}
        >
          <span className="pair-dot" aria-hidden="true" />
          {isConnected ? (latency.rttMs !== null ? `${latency.rttMs}ms` : 'Live') : 'Pair'}
        </button>
      </header>

      {/* Optional floating Chord Guide picker */}
      {guideOpen && (
        <div className="guide-drawer">
          <button
            type="button"
            className={`guide-chip ${guideChord === null ? 'is-active' : ''}`}
            onClick={() => handleSelectGuide(null)}
          >
            Off
          </button>
          {GUIDE_OPTIONS.map((cid) => (
            <button
              key={cid}
              type="button"
              className={`guide-chip ${guideChord === cid ? 'is-active' : ''}`}
              onClick={() => handleSelectGuide(cid)}
            >
              {CHORDS.find((c) => c.id === cid)?.label ?? cid}
            </button>
          ))}
          {guideChord && (
            <button
              type="button"
              className={`guide-chip guide-chip--hold ${holdGuide ? 'is-active' : ''}`}
              onClick={handleToggleHoldGuide}
            >
              {holdGuide ? 'Holding ✓' : 'Hold Chord'}
            </button>
          )}
        </div>
      )}

      {/* Full-bleed Realistic Rosewood Guitar Neck */}
      <section className="guitar-neck-shell" aria-label="Realistic guitar neck">
        {/* Top cream neck binding with subtle fret numbers */}
        <div className="neck-binding neck-binding--top" aria-hidden="true">
          {visibleFrets.map((fretNum) => (
            <span key={fretNum} className="binding-fret-num">
              {fretNum}
            </span>
          ))}
        </div>

        <div
          ref={fretboardRef}
          className={`real-fretboard ${baseFret === 1 ? 'has-nut' : ''} ${
            reversedFrets ? 'is-reversed' : ''
          }`}
          onPointerDown={handleFretboardPointerDown}
          onPointerMove={handleFretboardPointerMove}
          onPointerUp={handleFretboardPointerUp}
          onPointerCancel={handleFretboardPointerUp}
        >
          {/* Ivory bone Nut (on right when 6→1, on left when 1→6) */}
          {baseFret === 1 && (
            <div
              className={`ivory-nut ${reversedFrets ? 'is-right' : ''}`}
              aria-hidden="true"
            />
          )}

          {/* Background fret columns with metallic fret wires & pearloid inlays */}
          <div className="fret-columns" aria-hidden="true">
            {visibleFrets.map((fretNum) => (
              <div key={fretNum} className="real-fret-col">
                {INLAY_SINGLE.has(fretNum) && <span className="pearl-inlay" />}
                {fretNum === 12 && (
                  <div className="pearl-inlay-double">
                    <span className="pearl-inlay" />
                    <span className="pearl-inlay" />
                  </div>
                )}
                <span className="fret-wire-bar" />
              </div>
            ))}
          </div>

          {/* 6 lengthwise metallic strings (Low E top -> High e bottom) */}
          <div className="neck-strings-layer" aria-hidden="true">
            {STRINGS.map((str) => {
              const isPressedOnString = activeFingers.some(
                (f) => f.stringIndex === str.index,
              );
              const isMutedByGuide = guideFrets ? guideFrets[str.index] === null : false;
              return (
                <div key={str.name} className="neck-string-row">
                  <span
                    className={`neck-string-label ${isMutedByGuide ? 'is-muted' : ''}`}
                  >
                    {isMutedByGuide ? '×' : str.name}
                  </span>
                  <div
                    className={`real-string-line ${
                      str.index < 4 ? 'is-wound' : 'is-plain'
                    } ${isPressedOnString ? 'is-pressed' : ''}`}
                    style={{ height: `${str.gaugePx}px` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Guide rings (optional beginner overlay) */}
          {guideFrets && (
            <div className="neck-markers-layer" aria-hidden="true">
              {STRINGS.map((str) => {
                const targetFret = guideFrets[str.index];
                if (targetFret === null || targetFret === 0) return null;
                const colIdx = fretToCol(targetFret);
                if (colIdx < 0 || colIdx >= VISIBLE_FRETS) return null;
                const isMatched =
                  holdGuide || pressedSet.has(`${str.index}:${targetFret}`);
                return (
                  <div
                    key={`guide-${str.index}`}
                    className={`guide-ring ${isMatched ? 'is-matched' : ''}`}
                    style={{
                      left: `${((colIdx + 0.5) / VISIBLE_FRETS) * 100}%`,
                      top: `${((str.index + 0.5) / STRINGS.length) * 100}%`,
                    }}
                  />
                );
              })}
            </div>
          )}

          {/* Active fingertip touch dots */}
          <div className="neck-markers-layer" aria-hidden="true">
            {activeFingers.map((finger) => {
              const colIdx = fretToCol(finger.fret);
              if (colIdx < 0 || colIdx >= VISIBLE_FRETS) return null;
              return (
                <div
                  key={finger.pointerId}
                  className="finger-press-dot"
                  style={{
                    left: `${((colIdx + 0.5) / VISIBLE_FRETS) * 100}%`,
                    top: `${((finger.stringIndex + 0.5) / STRINGS.length) * 100}%`,
                  }}
                >
                  {finger.fret}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom cream binding with subtle position dots & bend indicator */}
        <div className="neck-binding neck-binding--bottom" aria-hidden="true">
          <span className="binding-hint">
            {baseFret > 1 ? '◀ Nut' : 'NUT'} · Move phone left ↔ right to slide frets
            {bend >= 0.05 ? ` · Bend +${bend.toFixed(1)}st` : ''} ·{' '}
            {baseFret < MAX_BASE_FRET ? 'High Frets ▶' : 'MAX'}
          </span>
        </div>
      </section>

      {pairModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Pair with Body Phone"
        >
          <div className="modal-sheet">
            <PairingPanel
              role="neck"
              status={connStatus}
              latency={latency}
              diagnostics={diagnostics}
              error={pairError}
              offerCode={null}
              answerCode={answerCode}
              onAcceptOffer={handleAcceptOffer}
              onDisconnect={handleDisconnect}
              onClose={() => setPairModalOpen(false)}
            />
          </div>
        </div>
      )}

      {resyncPromptProfile && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Saved calibration prompt"
        >
          <div className="modal-sheet resync-sheet">
            <h2>Saved calibration found.</h2>
            <p className="muted-text">Saved calibration found. Resync? (Yes / No)</p>
            <p className="cal-meta">
              Last paired:{' '}
              <strong>
                {new Date(resyncPromptProfile.lastPairedAt).toLocaleString()}
              </strong>
            </p>
            <div className="wizard-actions">
              <button type="button" className="secondary-btn" onClick={handleResyncNo}>
                No (Use Saved)
              </button>
              <button type="button" className="primary-btn" onClick={handleResyncYes}>
                Yes (Resync)
              </button>
            </div>
          </div>
        </div>
      )}

      {wizardOpen && (
        <CalibrationWizard
          initial={calibration}
          onComplete={handleCalibrationComplete}
          onCancel={() => setWizardOpen(false)}
        />
      )}
    </main>
  );
}
