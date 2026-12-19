export type Role = 'neck' | 'body';

export type TonePreset = 'acoustic' | 'electric';

export type ChordId = 'Em' | 'G' | 'C' | 'D' | 'Am' | 'E' | 'Open';

export interface ChordDefinition {
  id: ChordId;
  label: string;
  /** Index 0 = Low E (string 6), index 5 = High e (string 1). null = muted. */
  frets: [
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
  ];
}

export interface GuitarStringInfo {
  index: number;
  name: string;
  baseFreq: number;
  gaugePx: number;
}

/**
 * Compact state packet contract prepared for Phase 2/3 WebRTC DataChannel transport.
 */
export interface GuitarStatePacket {
  fret: number;
  chord: ChordId | null;
  bend: number;
  mute: boolean;
  ts: number;
}
