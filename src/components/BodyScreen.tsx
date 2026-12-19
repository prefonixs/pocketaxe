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
  LatencyStats,
  TonePreset,
} from '../types/guitar';
import { PeerManager } from '../webrtc/PeerManager';
import { PairingPanel } from './PairingPanel';

interface BodyScreenProps {
  onBack: () => void;
}

interface PointerTrack {
  prevY: number;
  prevTime: number;
  lastPluckTime: number[];
}

interface StrumReadout {
  direction: 'down' | 'up' | 'tap';
  velocity: number;
  stringName: string;
  ts: number;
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

export function BodyScreen({ onBack }: BodyScreenProps) {
  const synthRef = useRef<GuitarSynth | null>(null);
  const peerRef = useRef<PeerManager | null>(null);
  const localDeviceIdRef = useRef<string>(getOrCreateDeviceId());
  const laneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const stringZoneRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, PointerTrack>>(new Map());
  const vibeTimersRef = useRef<number[]>([]);
  const mutePointerIdRef = useRef<number | null>(null);

  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [preset, setPreset] = useState<TonePreset>('acoustic');
  const [chordId, setChordId] = useState<ChordId>('Em');
  const [remoteFret, setRemoteFret] = useState<number | null>(null);
  const [remoteBend, setRemoteBend] = useState<number>(0);
  const [palmMuted, setPalmMuted] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [vibrating, setVibrating] = useState<boolean[]>(() =>
    Array.from({ length: STRING_COUNT }, () => false),
  );
  const [lastStrum, setLastStrum] = useState<StrumReadout | null>(null);

  // WebRTC pairing state
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('idle');
  const [latency, setLatency] = useState<LatencyStats>({
    rttMs: null,
    oneWayMs: null,
    lastPongAt: null,
  });
  const [pairError, setPairError] = useState<string | null>(null);
  const [offerCode, setOfferCode] = useState<string | null>(null);
  const [activePairId, setActivePairId] = useState<string | null>(null);

  const effectiveMuted = palmMuted || remoteMuted;

  // Refs mirror frequently read state so pointer handlers never see stale values
  const chordIdRef = useRef<ChordId>(chordId);
  const remoteFretRef = useRef<number | null>(remoteFret);
  const effectiveMutedRef = useRef<boolean>(effectiveMuted);
  const audioUnlockedRef = useRef<boolean>(audioUnlocked);
  const presetRef = useRef<TonePreset>(preset);

  useEffect(() => {
    chordIdRef.current = chordId;
  }, [chordId]);

  useEffect(() => {
    remoteFretRef.current = remoteFret;
  }, [remoteFret]);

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
          setRemoteFret(null);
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
        if (packet.chord && packet.chord in CHORD_MAP) {
          setRemoteFret(null);
          setChordId(packet.chord);
        } else {
          setRemoteFret(Math.max(0, Math.round(packet.fret)));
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
    setRemoteFret(null);
    remoteFretRef.current = null;
    setChordId(nextChord);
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
      // Error surfaced via PeerManager callback
    }
  }, []);

  const handleAcceptAnswer = useCallback(async (code: string) => {
    const peer = peerRef.current;
    if (!peer) return;
    setPairError(null);
    try {
      await peer.acceptAnswer(code);
    } catch {
      // Error surfaced via PeerManager callback
    }
  }, []);

  const handleDisconnect = useCallback(() => {
    peerRef.current?.disconnect();
    setOfferCode(null);
    setPairError(null);
    setRemoteMuted(false);
    setRemoteFret(null);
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
    (stringIndex: number, velocity: number, direction: 'down' | 'up' | 'tap') => {
      if (!audioUnlockedRef.current) return;
      const synth = synthRef.current;
      if (!synth) return;

      const frets =
        remoteFretRef.current !== null
          ? getFretsForFreeFret(remoteFretRef.current)
          : CHORD_MAP[chordIdRef.current].frets;
      const fret = frets[stringIndex];
      if (fret === null) {
        return;
      }

      const freq = getStringFrequency(stringIndex, fret);
      const muted = effectiveMutedRef.current;
      synth.pluckString(stringIndex, freq, velocity, muted);
      triggerStringVisual(stringIndex, muted);

      setLastStrum({
        direction,
        velocity,
        stringName: STRINGS[stringIndex].name,
        ts: performance.now(),
      });
    },
    [triggerStringVisual],
  );

  const getStringCenters = useCallback((): number[] => {
    const centers: number[] = [];
    for (let i = 0; i < STRING_COUNT; i++) {
      const el = laneRefs.current[i];
      if (el) {
        const rect = el.getBoundingClientRect();
        centers.push(rect.top + rect.height / 2);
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
      const y = e.clientY;
      const lastPluckTime = Array.from({ length: STRING_COUNT }, () => 0);

      const laneIdx = laneRefs.current.findIndex((el) => {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return y >= rect.top && y <= rect.bottom;
      });

      if (laneIdx !== -1) {
        lastPluckTime[laneIdx] = now;
        pluckStringAt(laneIdx, 0.65, 'tap');
      }

      pointersRef.current.set(e.pointerId, {
        prevY: y,
        prevTime: now,
        lastPluckTime,
      });
    },
    [pluckStringAt],
  );

  const handleZonePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const track = pointersRef.current.get(e.pointerId);
      if (!track || !audioUnlockedRef.current) return;
      e.preventDefault();

      const now = performance.now();
      const currY = e.clientY;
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
              pluckStringAt(i, velocity, 'down');
            }
          }
        }
      } else {
        for (let i = STRING_COUNT - 1; i >= 0; i--) {
          const c = centers[i];
          if (track.prevY > c && currY <= c) {
            if (now - track.lastPluckTime[i] >= RETRIGGER_COOLDOWN_MS) {
              track.lastPluckTime[i] = now;
              pluckStringAt(i, velocity, 'up');
            }
          }
        }
      }

      track.prevY = currY;
      track.prevTime = now;
    },
    [getStringCenters, pluckStringAt],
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

  const activeFrets =
    remoteFret !== null ? getFretsForFreeFret(remoteFret) : CHORD_MAP[chordId].frets;
  const velocityPercent = lastStrum ? Math.round(lastStrum.velocity * 100) : 0;
  const isConnected = connStatus === 'connected';

  return (
    <main className="body-screen">
      <header className="top-bar">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Back to roles">
          &larr; Roles
        </button>

        <div className="preset-toggle" role="group" aria-label="Tone preset">
          <button
            type="button"
            className={`preset-btn ${preset === 'acoustic' ? 'is-active' : ''}`}
            onClick={() => handlePresetChange('acoustic')}
            aria-pressed={preset === 'acoustic'}
          >
            Acoustic
          </button>
          <button
            type="button"
            className={`preset-btn ${preset === 'electric' ? 'is-active' : ''}`}
            onClick={() => handlePresetChange('electric')}
            aria-pressed={preset === 'electric'}
          >
            Electric
          </button>
        </div>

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
      </header>

      <section className="chord-strip" aria-label="Solo chord selector">
        <div className="chord-strip-head">
          <span className="chord-strip-label">
            {remoteFret !== null ? `Neck: Fret ${remoteFret}` : 'Chord'}
          </span>
          <div className="sync-badges">
            {remoteBend >= 0.05 && (
              <span className="bend-pill">Bend +{remoteBend.toFixed(1)}st</span>
            )}
            {isConnected && (
              <span className="neck-sync-badge">
                {remoteFret !== null ? `Fret ${remoteFret}` : 'Neck synced'}
              </span>
            )}
          </div>
        </div>
        <div className="chord-buttons">
          {CHORDS.map((chord) => (
            <button
              key={chord.id}
              type="button"
              className={`chord-btn ${
                remoteFret === null && chordId === chord.id ? 'is-active' : ''
              }`}
              onClick={() => handleSelectSoloChord(chord.id)}
              aria-pressed={remoteFret === null && chordId === chord.id}
            >
              {chord.label}
            </button>
          ))}
        </div>
      </section>

      <div className="strum-status" aria-live="polite">
        <span className="strum-direction">
          {lastStrum
            ? lastStrum.direction === 'down'
              ? '↓ Downstroke'
              : lastStrum.direction === 'up'
                ? '↑ Upstroke'
                : `• Pluck ${lastStrum.stringName}`
            : 'Swipe across strings ↓ / ↑'}
        </span>
        <div className="velocity-meter" aria-label={`Velocity ${velocityPercent}%`}>
          <div className="velocity-fill" style={{ width: `${velocityPercent}%` }} />
        </div>
        <span className="velocity-label">{lastStrum ? `${velocityPercent}%` : '--'}</span>
      </div>

      <div className="body-play-area">
        <footer className="mute-footer play-mute-rail">
          <button
            type="button"
            className={`palm-mute-btn ${effectiveMuted ? 'is-active' : ''}`}
            onPointerDown={handleMuteDown}
            onPointerUp={handleMuteUp}
            onPointerCancel={handleMuteUp}
            onContextMenu={(e) => e.preventDefault()}
            aria-pressed={effectiveMuted}
          >
            <span className="palm-mute-dot" aria-hidden="true" />
            <span>
              {remoteMuted && !palmMuted
                ? 'NECK MUTE'
                : palmMuted
                  ? 'MUTED'
                  : 'PALM MUTE'}
            </span>
          </button>
        </footer>

        <section
          ref={stringZoneRef}
          className={`string-zone ${effectiveMuted ? 'is-muted' : ''}`}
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
                className={`string-lane ${isChordMuted ? 'is-chord-muted' : ''} ${
                  isVibrating ? 'is-vibrating' : ''
                }`}
              >
                <div className="string-meta">
                  <span className="string-name">{str.name}</span>
                  <span className={`fret-badge ${isChordMuted ? 'is-x' : ''}`}>
                    {isChordMuted ? '×' : fret}
                  </span>
                </div>

                <div className="string-track">
                  <div
                    className={`string-wire ${isVibrating ? 'vibrate' : ''} ${
                      preset === 'electric' ? 'is-electric' : ''
                    }`}
                    style={{ height: `${str.gaugePx}px` }}
                  />
                </div>
              </div>
            );
          })}

          {!audioUnlocked && (
            <div className="audio-gate">
              <div className="audio-gate-card">
                <h2>PocketAxe Body</h2>
                <p className="muted-text">
                  Chrome requires a tap before Web Audio can play sound.
                </p>
                <button type="button" className="start-audio-btn" onClick={handleStartAudio}>
                  Tap to Start Audio
                </button>
                {audioError && <p className="error-text">{audioError}</p>}
              </div>
            </div>
          )}
        </section>
      </div>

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
