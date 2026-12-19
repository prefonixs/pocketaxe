import { useCallback, useEffect, useRef, useState } from 'react';
import { GuitarSynth } from '../audio/GuitarSynth';
import {
  CHORD_MAP,
  CHORDS,
  getFretsForFreeFret,
  getStringFrequency,
  STRINGS,
} from '../data/chords';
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
  PeerDiagnostics,
  TonePreset,
} from '../types/guitar';
import { PeerManager } from '../webrtc/PeerManager';
import { PairingPanel } from './PairingPanel';

interface BodyScreenProps {
  onBack: () => void;
  cssRotated?: boolean;
}

interface PointerTrack {
  prevY: number;
  prevTime: number;
  lastPluckTime: number[];
}

const STRING_COUNT = STRINGS.length;
const RETRIGGER_COOLDOWN_MS = 45;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mapSpeedToVelocity(pxPerMs: number): number {
  const normalized = (pxPerMs - 0.15) / 1.85;
  return clamp(0.25 + normalized * 0.75, 0.25, 1.0);
}

export function BodyScreen({ onBack, cssRotated = false }: BodyScreenProps) {
  const synthRef = useRef<GuitarSynth | null>(null);
  const peerRef = useRef<PeerManager | null>(null);
  const localDeviceIdRef = useRef<string>(getOrCreateDeviceId());
  const strumZoneRef = useRef<HTMLDivElement | null>(null);
  const laneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const pointersRef = useRef<Map<number, PointerTrack>>(new Map());
  const vibeTimersRef = useRef<number[]>([]);
  const mutePointerIdRef = useRef<number | null>(null);
  const cssRotatedRef = useRef<boolean>(cssRotated);

  useEffect(() => {
    cssRotatedRef.current = cssRotated;
  }, [cssRotated]);

  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [preset, setPreset] = useState<TonePreset>('acoustic');
  const [chordId, setChordId] = useState<ChordId>('Em');
  const [soloDrawerOpen, setSoloDrawerOpen] = useState(false);
  const [remoteFrets, setRemoteFrets] = useState<FretArray | null>(null);
  const [remoteBend, setRemoteBend] = useState<number>(0);
  const [palmMuted, setPalmMuted] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [bridgeSide, setBridgeSide] = useState<'right' | 'left'>(() => {
    try {
      return window.localStorage.getItem('pocketaxe:bridgeSide') === 'left'
        ? 'left'
        : 'right';
    } catch {
      return 'right';
    }
  });
  const [vibrating, setVibrating] = useState<boolean[]>(() =>
    Array.from({ length: STRING_COUNT }, () => false),
  );

  // WebRTC pairing state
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
  const [offerCode, setOfferCode] = useState<string | null>(null);
  const [activePairId, setActivePairId] = useState<string | null>(null);

  const effectiveMuted = palmMuted || remoteMuted;

  const chordIdRef = useRef<ChordId>(chordId);
  const remoteFretsRef = useRef<FretArray | null>(remoteFrets);
  const effectiveMutedRef = useRef<boolean>(effectiveMuted);
  const audioUnlockedRef = useRef<boolean>(audioUnlocked);
  const presetRef = useRef<TonePreset>(preset);

  useEffect(() => {
    chordIdRef.current = chordId;
  }, [chordId]);

  useEffect(() => {
    remoteFretsRef.current = remoteFrets;
  }, [remoteFrets]);

  useEffect(() => {
    effectiveMutedRef.current = effectiveMuted;
  }, [effectiveMuted]);

  useEffect(() => {
    audioUnlockedRef.current = audioUnlocked;
  }, [audioUnlocked]);

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    const synth = new GuitarSynth();
    synthRef.current = synth;

    const peer = new PeerManager({
      localDeviceId: localDeviceIdRef.current,
      role: 'body',
      onStatusChange: (status) => {
        setConnStatus(status);
        if (status === 'disconnected' || status === 'idle') {
          setRemoteMuted(false);
          setRemoteFrets(null);
          setRemoteBend(0);
          synthRef.current?.setBend(0);
          setActivePairId(null);
        }
      },
      onPeerIdentified: (pairId) => {
        setActivePairId(pairId);
        const existing = loadProfile(pairId);
        if (existing) {
          setPreset(existing.audioPreset);
          synthRef.current?.setPreset(existing.audioPreset);
        } else {
          saveProfile({
            pairId,
            role: 'body',
            neckCalibration: DEFAULT_NECK_CALIBRATION,
            audioPreset: presetRef.current,
            lastPairedAt: new Date().toISOString(),
          });
        }
      },
      onStatePacket: (packet) => {
        if (Array.isArray(packet.frets) && packet.frets.length === 6) {
          const next = packet.frets as FretArray;
          remoteFretsRef.current = next;
          setRemoteFrets(next);
        } else if (packet.chord && packet.chord in CHORD_MAP) {
          remoteFretsRef.current = null;
          setRemoteFrets(null);
          setChordId(packet.chord);
        } else {
          const barre = getFretsForFreeFret(Math.max(0, Math.round(packet.fret)));
          remoteFretsRef.current = barre;
          setRemoteFrets(barre);
        }

        const nextBend = Number.isFinite(packet.bend) ? packet.bend : 0;
        setRemoteBend(nextBend);
        synthRef.current?.setBend(nextBend);

        setRemoteMuted((prev) => {
          if (packet.mute && !prev) {
            synthRef.current?.dampAll();
          }
          return packet.mute;
        });
      },
      onLatencyChange: setLatency,
      onDiagnosticsChange: setDiagnostics,
      onError: setPairError,
    });
    peerRef.current = peer;

    const timers = vibeTimersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
      peer.dispose();
      peerRef.current = null;
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  const handleStartAudio = useCallback(async () => {
    setAudioError(null);
    const synth = synthRef.current;
    if (!synth) return;

    try {
      const ok = await synth.unlock();
      if (ok) {
        synth.setPreset(presetRef.current);
        setAudioUnlocked(true);
      } else {
        setAudioError('AudioContext could not start. Please tap again.');
      }
    } catch {
      setAudioError('Browser blocked audio startup. Please tap again.');
    }
  }, []);

  const handlePresetChange = useCallback(
    (next: TonePreset) => {
      setPreset(next);
      synthRef.current?.setPreset(next);
      if (activePairId) {
        const existing = loadProfile(activePairId);
        saveProfile({
          pairId: activePairId,
          role: 'body',
          neckCalibration: existing?.neckCalibration ?? DEFAULT_NECK_CALIBRATION,
          audioPreset: next,
          lastPairedAt: new Date().toISOString(),
        });
      }
    },
    [activePairId],
  );

  const handleSelectSoloChord = useCallback((nextChord: ChordId) => {
    setRemoteFrets(null);
    remoteFretsRef.current = null;
    setChordId(nextChord);
  }, []);

  const handleToggleBridgeSide = useCallback(() => {
    setBridgeSide((prev) => {
      const next = prev === 'right' ? 'left' : 'right';
      try {
        window.localStorage.setItem('pocketaxe:bridgeSide', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleStartOffer = useCallback(async () => {
    const peer = peerRef.current;
    if (!peer) return;
    setPairError(null);
    setOfferCode(null);
    try {
      const code = await peer.createOffer();
      setOfferCode(code);
    } catch {
      // Surfaced via callback
    }
  }, []);

  const handleAcceptAnswer = useCallback(async (code: string) => {
    const peer = peerRef.current;
    if (!peer) return;
    setPairError(null);
    try {
      await peer.acceptAnswer(code);
    } catch {
      // Surfaced via callback
    }
  }, []);

  const handleDisconnect = useCallback(() => {
    peerRef.current?.disconnect();
    setOfferCode(null);
    setPairError(null);
    setRemoteMuted(false);
    setRemoteFrets(null);
    setRemoteBend(0);
    synthRef.current?.setBend(0);
    setActivePairId(null);
  }, []);

  const triggerStringVisual = useCallback((stringIndex: number, isMuted: boolean) => {
    setVibrating((prev) => {
      if (prev[stringIndex]) return prev;
      const next = prev.slice();
      next[stringIndex] = true;
      return next;
    });

    const prevTimer = vibeTimersRef.current[stringIndex];
    if (prevTimer) {
      window.clearTimeout(prevTimer);
    }
    const duration = isMuted ? 120 : 280;
    vibeTimersRef.current[stringIndex] = window.setTimeout(() => {
      setVibrating((prev) => {
        if (!prev[stringIndex]) return prev;
        const next = prev.slice();
        next[stringIndex] = false;
        return next;
      });
    }, duration);
  }, []);

  const pluckStringAt = useCallback(
    (stringIndex: number, velocity: number) => {
      if (!audioUnlockedRef.current) return;
      const synth = synthRef.current;
      if (!synth) return;

      const frets = remoteFretsRef.current ?? CHORD_MAP[chordIdRef.current].frets;
      const fret = frets[stringIndex];
      if (fret === null) {
        return;
      }

      const freq = getStringFrequency(stringIndex, fret);
      const muted = effectiveMutedRef.current;
      synth.pluckString(stringIndex, freq, velocity, muted);
      triggerStringVisual(stringIndex, muted);
    },
    [triggerStringVisual],
  );

  const getLogicalY = useCallback((clientX: number, clientY: number): number => {
    if (!cssRotatedRef.current) return clientY;
    const zoneRect = strumZoneRef.current?.getBoundingClientRect();
    if (!zoneRect) return clientY;
    return zoneRect.right - clientX;
  }, []);

  const getStringCenters = useCallback((): number[] => {
    const centers: number[] = [];
    const rotated = cssRotatedRef.current;
    const zoneRect = rotated ? strumZoneRef.current?.getBoundingClientRect() : null;

    for (let i = 0; i < STRING_COUNT; i++) {
      const el = laneRefs.current[i];
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rotated && zoneRect) {
          centers.push(zoneRect.right - (rect.left + rect.width / 2));
        } else {
          centers.push(rect.top + rect.height / 2);
        }
      } else {
        centers.push(0);
      }
    }
    return centers;
  }, []);

  const handleZonePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!audioUnlockedRef.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);

      const now = performance.now();
      const rotated = cssRotatedRef.current;
      const zoneRect = rotated ? strumZoneRef.current?.getBoundingClientRect() : null;
      const y = getLogicalY(e.clientX, e.clientY);
      const lastPluckTime = Array.from({ length: STRING_COUNT }, () => 0);

      const laneIdx = laneRefs.current.findIndex((el) => {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        if (rotated && zoneRect) {
          const top = zoneRect.right - rect.right;
          const bottom = zoneRect.right - rect.left;
          return y >= top && y <= bottom;
        }
        return y >= rect.top && y <= rect.bottom;
      });

      if (laneIdx !== -1) {
        lastPluckTime[laneIdx] = now;
        pluckStringAt(laneIdx, 0.65);
      }

      pointersRef.current.set(e.pointerId, {
        prevY: y,
        prevTime: now,
        lastPluckTime,
      });
    },
    [getLogicalY, pluckStringAt],
  );

  const handleZonePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const track = pointersRef.current.get(e.pointerId);
      if (!track || !audioUnlockedRef.current) return;
      e.preventDefault();

      const now = performance.now();
      const currY = getLogicalY(e.clientX, e.clientY);
      const dy = currY - track.prevY;
      const dt = Math.max(now - track.prevTime, 1);

      if (Math.abs(dy) < 1) {
        return;
      }

      const direction: 'down' | 'up' = dy > 0 ? 'down' : 'up';
      const velocity = mapSpeedToVelocity(Math.abs(dy) / dt);
      const centers = getStringCenters();

      if (direction === 'down') {
        for (let i = 0; i < STRING_COUNT; i++) {
          const c = centers[i];
          if (track.prevY < c && currY >= c) {
            if (now - track.lastPluckTime[i] >= RETRIGGER_COOLDOWN_MS) {
              track.lastPluckTime[i] = now;
              pluckStringAt(i, velocity);
            }
          }
        }
      } else {
        for (let i = STRING_COUNT - 1; i >= 0; i--) {
          const c = centers[i];
          if (track.prevY > c && currY <= c) {
            if (now - track.lastPluckTime[i] >= RETRIGGER_COOLDOWN_MS) {
              track.lastPluckTime[i] = now;
              pluckStringAt(i, velocity);
            }
          }
        }
      }

      track.prevY = currY;
      track.prevTime = now;
    },
    [getLogicalY, getStringCenters, pluckStringAt],
  );

  const handleZonePointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const handleMuteDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    mutePointerIdRef.current = e.pointerId;
    effectiveMutedRef.current = true;
    setPalmMuted(true);
    synthRef.current?.dampAll();
  }, []);

  const handleMuteUp = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (mutePointerIdRef.current !== null && e.pointerId !== mutePointerIdRef.current) {
      return;
    }
    mutePointerIdRef.current = null;
    setPalmMuted(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const activeFrets = remoteFrets ?? CHORD_MAP[chordId].frets;
  const isConnected = connStatus === 'connected';

  return (
    <main className={`body-real-screen ${preset === 'electric' ? 'is-electric' : 'is-acoustic'}`}>
      {/* Ultra-slim floating top bezel */}
      <header className="guitar-hud-bar">
        <button type="button" className="hud-btn" onClick={onBack} aria-label="Back to roles">
          &larr;
        </button>

        <div className="hud-preset-group" role="group" aria-label="Guitar type">
          <button
            type="button"
            className={`hud-btn ${preset === 'acoustic' ? 'is-on' : ''}`}
            onClick={() => handlePresetChange('acoustic')}
            aria-pressed={preset === 'acoustic'}
          >
            Acoustic
          </button>
          <button
            type="button"
            className={`hud-btn ${preset === 'electric' ? 'is-on' : ''}`}
            onClick={() => handlePresetChange('electric')}
            aria-pressed={preset === 'electric'}
          >
            Electric
          </button>
        </div>

        <button
          type="button"
          className={`hud-btn ${soloDrawerOpen ? 'is-on' : ''}`}
          onClick={() => setSoloDrawerOpen((o) => !o)}
        >
          {remoteFrets ? 'Neck Live' : `Chord: ${chordId}`}
        </button>

        <button
          type="button"
          className="hud-btn"
          onClick={handleToggleBridgeSide}
          title="Move palm-mute bridge to the other side"
        >
          Mute: {bridgeSide === 'right' ? 'R ⇄' : 'L ⇄'}
        </button>

        {remoteBend >= 0.05 && (
          <span className="bend-pill">+{remoteBend.toFixed(1)}st</span>
        )}

        <button
          type="button"
          className={`pair-pill-btn ${isConnected ? 'is-connected' : ''}`}
          onClick={() => setPairModalOpen(true)}
        >
          <span className="pair-dot" aria-hidden="true" />
          {isConnected ? (latency.rttMs !== null ? `${latency.rttMs}ms` : 'Live') : 'Pair'}
        </button>
      </header>

      {/* Optional compact Solo Chord Strip */}
      {soloDrawerOpen && (
        <div className="guide-drawer">
          {CHORDS.map((chord) => (
            <button
              key={chord.id}
              type="button"
              className={`guide-chip ${!remoteFrets && chordId === chord.id ? 'is-active' : ''}`}
              onClick={() => handleSelectSoloChord(chord.id)}
            >
              {chord.label}
            </button>
          ))}
        </div>
      )}

      {/* Full-bleed Photorealistic Guitar Body */}
      <section
        className={`guitar-body-surface ${bridgeSide === 'left' ? 'is-bridge-left' : ''}`}
      >
        {/* Decorative body hardware (Soundhole + Rosette + Pickguard OR Twin Humbuckers) */}
        {preset === 'acoustic' ? (
          <div className="acoustic-decor" aria-hidden="true">
            <div className="acoustic-soundhole">
              <div className="rosette-outer" />
              <div className="rosette-inner" />
              <div className="soundhole-cavity" />
            </div>
            <div className="acoustic-pickguard" />
          </div>
        ) : (
          <div className="electric-decor" aria-hidden="true">
            <div className="electric-pickguard" />
            <div className="humbucker humbucker--neck">
              <div className="humbucker-coil">
                {STRINGS.map((s) => (
                  <span key={`n1-${s.index}`} className="pole-piece" />
                ))}
              </div>
              <div className="humbucker-coil">
                {STRINGS.map((s) => (
                  <span key={`n2-${s.index}`} className="pole-piece" />
                ))}
              </div>
            </div>
            <div className="humbucker humbucker--bridge">
              <div className="humbucker-coil">
                {STRINGS.map((s) => (
                  <span key={`b1-${s.index}`} className="pole-piece" />
                ))}
              </div>
              <div className="humbucker-coil">
                {STRINGS.map((s) => (
                  <span key={`b2-${s.index}`} className="pole-piece" />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Interactive 6-string strum area */}
        <div
          ref={strumZoneRef}
          className={`body-strum-zone ${effectiveMuted ? 'is-muted' : ''}`}
          onPointerDown={handleZonePointerDown}
          onPointerMove={handleZonePointerMove}
          onPointerUp={handleZonePointerEnd}
          onPointerCancel={handleZonePointerEnd}
          aria-label="6-string strum area"
        >
          {STRINGS.map((str, idx) => {
            const fret = activeFrets[idx];
            const isChordMuted = fret === null;
            const isVibrating = vibrating[idx] && !isChordMuted;

            return (
              <div
                key={str.name}
                ref={(el) => {
                  laneRefs.current[idx] = el;
                }}
                className={`body-string-lane ${isChordMuted ? 'is-chord-muted' : ''}`}
              >
                <span className={`body-fret-tag ${isChordMuted ? 'is-x' : ''}`}>
                  {isChordMuted ? '×' : fret === 0 ? str.name : fret}
                </span>
                <div
                  className={`real-string-line body-string-wire ${
                    preset === 'electric'
                      ? idx < 3
                        ? 'is-electric-wound'
                        : 'is-plain'
                      : idx < 4
                        ? 'is-bronze'
                        : 'is-plain'
                  } ${isVibrating ? 'vibrate' : ''}`}
                  style={{ height: `${str.gaugePx}px` }}
                />
              </div>
            );
          })}
        </div>

        {/* Right-side interactive Bridge = Palm Mute rest zone */}
        <button
          type="button"
          className={`guitar-bridge-mute ${effectiveMuted ? 'is-active' : ''}`}
          onPointerDown={handleMuteDown}
          onPointerUp={handleMuteUp}
          onPointerCancel={handleMuteUp}
          onContextMenu={(e) => e.preventDefault()}
          aria-pressed={effectiveMuted}
          aria-label="Hold bridge to palm mute"
        >
          <div className="bridge-saddle" aria-hidden="true" />
          <div className="bridge-pins" aria-hidden="true">
            {STRINGS.map((s) => (
              <span key={s.index} className="bridge-pin" />
            ))}
          </div>
          <span className="bridge-mute-label">
            {effectiveMuted ? 'MUTED' : 'PALM MUTE'}
          </span>
        </button>

        {/* Audio Unlock Overlay */}
        {!audioUnlocked && (
          <div className="audio-gate">
            <div className="audio-gate-card">
              <h2>PocketAxe Body</h2>
              <p className="muted-text">
                Tap to wake the Web Audio guitar engine. Rest your palm on the right bridge to
                palm-mute.
              </p>
              <button type="button" className="start-audio-btn" onClick={handleStartAudio}>
                Tap to Start Audio
              </button>
              {audioError && <p className="error-text">{audioError}</p>}
            </div>
          </div>
        )}
      </section>

      {pairModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Pair Neck Phone"
        >
          <div className="modal-sheet">
            <PairingPanel
              role="body"
              status={connStatus}
              latency={latency}
              diagnostics={diagnostics}
              error={pairError}
              offerCode={offerCode}
              answerCode={null}
              onStartOffer={handleStartOffer}
              onAcceptAnswer={handleAcceptAnswer}
              onDisconnect={handleDisconnect}
              onClose={() => setPairModalOpen(false)}
            />
          </div>
        </div>
      )}
    </main>
  );
}
