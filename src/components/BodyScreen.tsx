import { useCallback, useEffect, useRef, useState } from 'react';
import { GuitarSynth } from '../audio/GuitarSynth';
import { CHORD_MAP, CHORDS, getStringFrequency, STRINGS } from '../data/chords';
import type { ChordId, TonePreset } from '../types/guitar';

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
  // Typical gentle finger swipe ~0.2 px/ms, energetic strum ~2.0+ px/ms
  const normalized = (pxPerMs - 0.15) / 1.85;
  return clamp(0.25 + normalized * 0.75, 0.25, 1.0);
}

export function BodyScreen({ onBack }: BodyScreenProps) {
  const synthRef = useRef<GuitarSynth | null>(null);
  const laneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const stringZoneRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, PointerTrack>>(new Map());
  const vibeTimersRef = useRef<number[]>([]);
  const mutePointerIdRef = useRef<number | null>(null);

  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [preset, setPreset] = useState<TonePreset>('acoustic');
  const [chordId, setChordId] = useState<ChordId>('Em');
  const [palmMuted, setPalmMuted] = useState(false);
  const [vibrating, setVibrating] = useState<boolean[]>(() =>
    Array.from({ length: STRING_COUNT }, () => false),
  );
  const [lastStrum, setLastStrum] = useState<StrumReadout | null>(null);

  // Refs mirror frequently read state so pointer handlers never see stale values
  const chordIdRef = useRef<ChordId>(chordId);
  const palmMutedRef = useRef<boolean>(palmMuted);
  const audioUnlockedRef = useRef<boolean>(audioUnlocked);

  useEffect(() => {
    chordIdRef.current = chordId;
  }, [chordId]);

  useEffect(() => {
    palmMutedRef.current = palmMuted;
  }, [palmMuted]);

  useEffect(() => {
    audioUnlockedRef.current = audioUnlocked;
  }, [audioUnlocked]);

  useEffect(() => {
    const synth = new GuitarSynth();
    synthRef.current = synth;

    const timers = vibeTimersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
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
        synth.setPreset(preset);
        setAudioUnlocked(true);
      } else {
        setAudioError('AudioContext could not start. Please tap again.');
      }
    } catch {
      setAudioError('Browser blocked audio startup. Please tap again.');
    }
  }, [preset]);

  const handlePresetChange = useCallback((next: TonePreset) => {
    setPreset(next);
    synthRef.current?.setPreset(next);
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

      const chord = CHORD_MAP[chordIdRef.current];
      const fret = chord.frets[stringIndex];
      if (fret === null) {
        return;
      }

      const freq = getStringFrequency(stringIndex, fret);
      const muted = palmMutedRef.current;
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

      // Determine tapped lane directly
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
    palmMutedRef.current = true;
    setPalmMuted(true);
    synthRef.current?.dampAll();
  }, []);

  const handleMuteUp = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (mutePointerIdRef.current !== null && e.pointerId !== mutePointerIdRef.current) {
      return;
    }
    mutePointerIdRef.current = null;
    palmMutedRef.current = false;
    setPalmMuted(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const activeChord = CHORD_MAP[chordId];
  const velocityPercent = lastStrum ? Math.round(lastStrum.velocity * 100) : 0;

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
            Clean Acoustic
          </button>
          <button
            type="button"
            className={`preset-btn ${preset === 'electric' ? 'is-active' : ''}`}
            onClick={() => handlePresetChange('electric')}
            aria-pressed={preset === 'electric'}
          >
            Overdriven Electric
          </button>
        </div>
      </header>

      <section className="chord-strip" aria-label="Solo chord selector">
        <span className="chord-strip-label">Chord (Solo)</span>
        <div className="chord-buttons">
          {CHORDS.map((chord) => (
            <button
              key={chord.id}
              type="button"
              className={`chord-btn ${chordId === chord.id ? 'is-active' : ''}`}
              onClick={() => setChordId(chord.id)}
              aria-pressed={chordId === chord.id}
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

      <section
        ref={stringZoneRef}
        className={`string-zone ${palmMuted ? 'is-muted' : ''}`}
        onPointerDown={handleZonePointerDown}
        onPointerMove={handleZonePointerMove}
        onPointerUp={handleZonePointerEnd}
        onPointerCancel={handleZonePointerEnd}
        aria-label="6-string strum area"
      >
        {STRINGS.map((str, idx) => {
          const fret = activeChord.frets[idx];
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

      <footer className="mute-footer">
        <button
          type="button"
          className={`palm-mute-btn ${palmMuted ? 'is-active' : ''}`}
          onPointerDown={handleMuteDown}
          onPointerUp={handleMuteUp}
          onPointerCancel={handleMuteUp}
          onContextMenu={(e) => e.preventDefault()}
          aria-pressed={palmMuted}
        >
          <span className="palm-mute-dot" aria-hidden="true" />
          {palmMuted ? 'PALM MUTED — Release to Ring' : 'HOLD TO PALM MUTE'}
        </button>
      </footer>
    </main>
  );
}
