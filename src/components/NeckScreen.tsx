import { useCallback, useEffect, useRef, useState } from 'react';
import { CHORDS } from '../data/chords';
import {
  DEFAULT_NECK_CALIBRATION,
  getOrCreateDeviceId,
  loadProfile,
  saveProfile,
} from '../storage/calibrationStorage';
import type {
  ChordId,
  ConnectionStatus,
  LatencyStats,
  NeckCalibration,
  NeckPlayMode,
  SavedPairProfile,
} from '../types/guitar';
import { PeerManager } from '../webrtc/PeerManager';
import { CalibrationWizard } from './CalibrationWizard';
import { PairingPanel } from './PairingPanel';

interface NeckScreenProps {
  onBack: () => void;
}

const INLAY_FRETS = new Set([3, 5, 7, 9, 12]);
const TILT_DEADZONE_DEG = 5;
const BEND_SEND_INTERVAL_MS = 33;

function triggerHapticTick(): void {
  try {
    navigator.vibrate?.(12);
  } catch {
    // Ignore unsupported environments
  }
}

export function NeckScreen({ onBack }: NeckScreenProps) {
  const peerRef = useRef<PeerManager | null>(null);
  const localDeviceIdRef = useRef<string>(getOrCreateDeviceId());
  const mutePointerIdRef = useRef<number | null>(null);
  const chordStripRef = useRef<HTMLDivElement | null>(null);
  const fretboardRef = useRef<HTMLDivElement | null>(null);

  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('idle');
  const [latency, setLatency] = useState<LatencyStats>({
    rttMs: null,
    oneWayMs: null,
    lastPongAt: null,
  });
  const [pairError, setPairError] = useState<string | null>(null);
  const [answerCode, setAnswerCode] = useState<string | null>(null);
  const [activePairId, setActivePairId] = useState<string | null>(null);

  // Calibration & resync state
  const [calibration, setCalibration] = useState<NeckCalibration>(DEFAULT_NECK_CALIBRATION);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [resyncPromptProfile, setResyncPromptProfile] = useState<SavedPairProfile | null>(null);

  // Playing state
  const [playMode, setPlayMode] = useState<NeckPlayMode>('chords');
  const [activeChord, setActiveChord] = useState<ChordId>('Em');
  const [activeFret, setActiveFret] = useState<number>(0);
  const [bend, setBend] = useState<number>(0);
  const [muted, setMuted] = useState(false);

  // Refs for low-latency event handlers
  const playModeRef = useRef<NeckPlayMode>(playMode);
  const activeChordRef = useRef<ChordId>(activeChord);
  const activeFretRef = useRef<number>(activeFret);
  const bendRef = useRef<number>(bend);
  const mutedRef = useRef<boolean>(muted);
  const calibrationRef = useRef<NeckCalibration>(calibration);
  const lastBendSentRef = useRef<{ value: number; ts: number }>({ value: 0, ts: 0 });

  useEffect(() => {
    playModeRef.current = playMode;
  }, [playMode]);

  useEffect(() => {
    activeChordRef.current = activeChord;
  }, [activeChord]);

  useEffect(() => {
    activeFretRef.current = activeFret;
  }, [activeFret]);

  useEffect(() => {
    bendRef.current = bend;
  }, [bend]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    calibrationRef.current = calibration;
  }, [calibration]);

  const sendStatePacket = useCallback(
    (mode: NeckPlayMode, chord: ChordId, fret: number, bendVal: number, isMuted: boolean) => {
      peerRef.current?.sendState({
        fret: mode === 'frets' ? fret : 0,
        chord: mode === 'chords' ? chord : null,
        bend: Math.round(bendVal * 100) / 100,
        mute: isMuted,
        ts: Date.now(),
      });
    },
    [],
  );

  useEffect(() => {
    const peer = new PeerManager({
      localDeviceId: localDeviceIdRef.current,
      role: 'neck',
      onStatusChange: (status) => {
        setConnStatus(status);
        if (status === 'disconnected' || status === 'idle') {
          setMuted(false);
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
        // Neck is the sender
      },
      onLatencyChange: setLatency,
      onError: setPairError,
    });
    peerRef.current = peer;

    return () => {
      peer.dispose();
      peerRef.current = null;
    };
  }, []);

  // DeviceOrientation tilt pitch bend listener
  useEffect(() => {
    const onOrientation = (e: DeviceOrientationEvent) => {
      const cal = calibrationRef.current;
      if (!cal.tiltEnabled || e.beta === null || e.gamma === null) {
        return;
      }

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
        sendStatePacket(
          playModeRef.current,
          activeChordRef.current,
          activeFretRef.current,
          nextBend,
          mutedRef.current,
        );
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, [sendStatePacket]);

  const handleAcceptOffer = useCallback(async (offerCode: string) => {
    const peer = peerRef.current;
    if (!peer) return;
    setPairError(null);
    setAnswerCode(null);
    try {
      const code = await peer.acceptOfferAndCreateAnswer(offerCode);
      setAnswerCode(code);
    } catch {
      // Error surfaced via callback
    }
  }, []);

  const handleDisconnect = useCallback(() => {
    peerRef.current?.disconnect();
    setAnswerCode(null);
    setPairError(null);
    setMuted(false);
    setActivePairId(null);
    setResyncPromptProfile(null);
  }, []);

  const handleResyncNo = useCallback(() => {
    if (resyncPromptProfile) {
      setCalibration(resyncPromptProfile.neckCalibration);
      calibrationRef.current = resyncPromptProfile.neckCalibration;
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

  const handleModeChange = useCallback(
    (nextMode: NeckPlayMode) => {
      setPlayMode(nextMode);
      playModeRef.current = nextMode;
      triggerHapticTick();
      sendStatePacket(
        nextMode,
        activeChordRef.current,
        activeFretRef.current,
        bendRef.current,
        mutedRef.current,
      );
    },
    [sendStatePacket],
  );

  const selectChordAtClientX = useCallback(
    (clientX: number) => {
      const container = chordStripRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const norm = (clientX - rect.left) / Math.max(rect.width, 1);
      const idx = Math.min(CHORDS.length - 1, Math.max(0, Math.floor(norm * CHORDS.length)));
      const chord = CHORDS[idx].id;
      if (chord !== activeChordRef.current) {
        setActiveChord(chord);
        activeChordRef.current = chord;
        triggerHapticTick();
        sendStatePacket('chords', chord, 0, bendRef.current, mutedRef.current);
      }
    },
    [sendStatePacket],
  );

  const selectFretAtClientX = useCallback(
    (clientX: number) => {
      const board = fretboardRef.current;
      if (!board) return;
      const rect = board.getBoundingClientRect();
      const norm = (clientX - rect.left) / Math.max(rect.width, 1);
      const { minTouchNorm, maxTouchNorm, fretCount } = calibrationRef.current;
      let fret = 0;
      if (norm >= minTouchNorm) {
        const span = Math.max(0.2, maxTouchNorm - minTouchNorm);
        const rel = Math.min(0.9999, Math.max(0, (norm - minTouchNorm) / span));
        fret = Math.floor(rel * fretCount) + 1;
      }

      if (fret !== activeFretRef.current) {
        setActiveFret(fret);
        activeFretRef.current = fret;
        triggerHapticTick();
        sendStatePacket('frets', activeChordRef.current, fret, bendRef.current, mutedRef.current);
      }
    },
    [sendStatePacket],
  );

  const handleChordPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const container = chordStripRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const norm = (e.clientX - rect.left) / Math.max(rect.width, 1);
        const idx = Math.min(CHORDS.length - 1, Math.max(0, Math.floor(norm * CHORDS.length)));
        const chord = CHORDS[idx].id;
        setActiveChord(chord);
        activeChordRef.current = chord;
        triggerHapticTick();
        sendStatePacket('chords', chord, 0, bendRef.current, mutedRef.current);
      }
    },
    [sendStatePacket],
  );

  const handleChordPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.preventDefault();
      selectChordAtClientX(e.clientX);
    },
    [selectChordAtClientX],
  );

  const handleFretPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const board = fretboardRef.current;
      if (!board) return;
      const rect = board.getBoundingClientRect();
      const norm = (e.clientX - rect.left) / Math.max(rect.width, 1);
      const { minTouchNorm, maxTouchNorm, fretCount } = calibrationRef.current;
      let fret = 0;
      if (norm >= minTouchNorm) {
        const span = Math.max(0.2, maxTouchNorm - minTouchNorm);
        const rel = Math.min(0.9999, Math.max(0, (norm - minTouchNorm) / span));
        fret = Math.floor(rel * fretCount) + 1;
      }
      setActiveFret(fret);
      activeFretRef.current = fret;
      triggerHapticTick();
      sendStatePacket('frets', activeChordRef.current, fret, bendRef.current, mutedRef.current);
    },
    [sendStatePacket],
  );

  const handleFretPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.preventDefault();
      selectFretAtClientX(e.clientX);
    },
    [selectFretAtClientX],
  );

  const handlePointerRelease = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const handleMuteDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      mutePointerIdRef.current = e.pointerId;
      mutedRef.current = true;
      setMuted(true);
      sendStatePacket(
        playModeRef.current,
        activeChordRef.current,
        activeFretRef.current,
        bendRef.current,
        true,
      );
    },
    [sendStatePacket],
  );

  const handleMuteUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (mutePointerIdRef.current !== null && e.pointerId !== mutePointerIdRef.current) {
        return;
      }
      mutePointerIdRef.current = null;
      mutedRef.current = false;
      setMuted(false);
      sendStatePacket(
        playModeRef.current,
        activeChordRef.current,
        activeFretRef.current,
        bendRef.current,
        false,
      );
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    },
    [sendStatePacket],
  );

  const isConnected = connStatus === 'connected';
  const frets = Array.from({ length: calibration.fretCount }, (_, i) => i + 1);
  const bendPercent = Math.round((bend / 2) * 100);

  return (
    <main className="neck-screen">
      <header className="top-bar neck-top-bar">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Back to roles">
          &larr; Roles
        </button>

        <div className="preset-toggle" role="group" aria-label="Neck play mode">
          <button
            type="button"
            className={`preset-btn ${playMode === 'chords' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('chords')}
            aria-pressed={playMode === 'chords'}
          >
            Easy Chords
          </button>
          <button
            type="button"
            className={`preset-btn ${playMode === 'frets' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('frets')}
            aria-pressed={playMode === 'frets'}
          >
            Free Frets
          </button>
        </div>

        <div className="neck-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setWizardOpen(true)}
            aria-label="Calibrate neck"
          >
            Calibrate
          </button>

          <button
            type="button"
            className={`pair-pill-btn ${isConnected ? 'is-connected' : ''}`}
            onClick={() => setPairModalOpen(true)}
          >
            <span className="pair-dot" aria-hidden="true" />
            {isConnected
              ? latency.rttMs !== null
                ? `${latency.rttMs}ms`
                : 'Live'
              : 'Pair'}
          </button>
        </div>
      </header>

      <div className="neck-status-strip">
        <span className="neck-status-active">
          {playMode === 'chords'
            ? `Chord: ${activeChord}`
            : activeFret === 0
              ? 'Open Strings (0)'
              : `Fret ${activeFret} (Barre)`}
        </span>
        <div className="bend-meter-wrap">
          <span className="bend-label">Bend {bend > 0 ? `+${bend.toFixed(1)}st` : '0.0st'}</span>
          <div className="velocity-meter">
            <div className="velocity-fill bend-fill" style={{ width: `${bendPercent}%` }} />
          </div>
        </div>
        {!isConnected && (
          <button type="button" className="text-btn compact-text-btn" onClick={() => setPairModalOpen(true)}>
            Not paired — tap to connect
          </button>
        )}
      </div>

      <div className="body-play-area neck-play-area">
        <div className="neck-surface-wrap">
          {playMode === 'chords' ? (
            <section
              ref={chordStripRef}
              className="neck-chord-rail"
              onPointerDown={handleChordPointerDown}
              onPointerMove={handleChordPointerMove}
              onPointerUp={handlePointerRelease}
              onPointerCancel={handlePointerRelease}
              aria-label="Slide or tap chord lanes"
            >
              {CHORDS.map((chord) => (
                <div
                  key={chord.id}
                  className={`neck-chord-lane ${activeChord === chord.id ? 'is-active' : ''}`}
                >
                  <span className="neck-chord-lane-label">{chord.label}</span>
                  <span className="neck-chord-lane-sub">Slide / Tap</span>
                </div>
              ))}
            </section>
          ) : (
            <section
              ref={fretboardRef}
              className="fretboard-surface"
              onPointerDown={handleFretPointerDown}
              onPointerMove={handleFretPointerMove}
              onPointerUp={handlePointerRelease}
              onPointerCancel={handlePointerRelease}
              aria-label="Calibrated 12-fret neck"
            >
              <div
                className="fret-bound-marker"
                style={{ left: `${calibration.minTouchNorm * 100}%` }}
                aria-hidden="true"
              />
              <div
                className="fret-bound-marker is-end"
                style={{ left: `${calibration.maxTouchNorm * 100}%` }}
                aria-hidden="true"
              />

              <div className={`fret-cell is-open ${activeFret === 0 ? 'is-active' : ''}`}>
                <span className="fret-num">0</span>
                <span className="fret-tag">OPEN</span>
              </div>

              {frets.map((fretNum) => (
                <div
                  key={fretNum}
                  className={`fret-cell ${activeFret === fretNum ? 'is-active' : ''}`}
                >
                  <span className="fret-num">{fretNum}</span>
                  {INLAY_FRETS.has(fretNum) && (
                    <span
                      className={`fret-inlay ${fretNum === 12 ? 'is-double' : ''}`}
                      aria-hidden="true"
                    />
                  )}
                </div>
              ))}
            </section>
          )}
        </div>

        <footer className="mute-footer play-mute-rail">
          <button
            type="button"
            className={`palm-mute-btn ${muted ? 'is-active' : ''}`}
            onPointerDown={handleMuteDown}
            onPointerUp={handleMuteUp}
            onPointerCancel={handleMuteUp}
            onContextMenu={(e) => e.preventDefault()}
            aria-pressed={muted}
          >
            <span className="palm-mute-dot" aria-hidden="true" />
            <span>{muted ? 'MUTED' : 'MUTE'}</span>
          </button>
        </footer>
      </div>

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
            <p className="muted-text">
              Saved calibration found. Resync? (Yes / No)
            </p>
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
