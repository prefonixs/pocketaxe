import type { ChordDefinition, ChordId, GuitarStringInfo } from '../types/guitar';

export const STRINGS: readonly GuitarStringInfo[] = [
  { index: 0, name: 'E', baseFreq: 82.4069, gaugePx: 4.5 },
  { index: 1, name: 'A', baseFreq: 110.0, gaugePx: 3.8 },
  { index: 2, name: 'D', baseFreq: 146.8324, gaugePx: 3.2 },
  { index: 3, name: 'G', baseFreq: 195.9977, gaugePx: 2.5 },
  { index: 4, name: 'B', baseFreq: 246.9417, gaugePx: 2.0 },
  { index: 5, name: 'e', baseFreq: 329.6276, gaugePx: 1.5 },
] as const;

export const CHORDS: readonly ChordDefinition[] = [
  { id: 'Em', label: 'Em', frets: [0, 2, 2, 0, 0, 0] },
  { id: 'G', label: 'G', frets: [3, 2, 0, 0, 0, 3] },
  { id: 'C', label: 'C', frets: [null, 3, 2, 0, 1, 0] },
  { id: 'D', label: 'D', frets: [null, null, 0, 2, 3, 2] },
  { id: 'Am', label: 'Am', frets: [null, 0, 2, 2, 1, 0] },
  { id: 'E', label: 'E', frets: [0, 2, 2, 1, 0, 0] },
  { id: 'Open', label: 'Open', frets: [0, 0, 0, 0, 0, 0] },
] as const;

export const CHORD_MAP: Record<ChordId, ChordDefinition> = {
  Em: CHORDS[0],
  G: CHORDS[1],
  C: CHORDS[2],
  D: CHORDS[3],
  Am: CHORDS[4],
  E: CHORDS[5],
  Open: CHORDS[6],
};

/**
 * Maps a single Free Fret position (0..12) to a consonant full E-shape barre chord
 * so strumming all 6 strings on the Body phone sounds musical anywhere on the neck.
 */
export function getFretsForFreeFret(
  fret: number,
): [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
] {
  const f = Math.max(0, Math.round(fret));
  if (f <= 0) {
    return [0, 0, 0, 0, 0, 0];
  }
  return [f, f + 2, f + 2, f + 1, f, f];
}

export function getStringFrequency(stringIndex: number, fret: number): number {
  const stringInfo = STRINGS[stringIndex];
  if (!stringInfo) {
    return 0;
  }
  return stringInfo.baseFreq * Math.pow(2, fret / 12);
}
