export type Role = 'neck' | 'body';

export type TonePreset = 'acoustic' | 'electric';

export type NeckPlayMode = 'chords' | 'frets';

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
 * Compact state packet sent over the WebRTC DataChannel.
 */
export interface GuitarStatePacket {
  fret: number;
  chord: ChordId | null;
  bend: number;
  mute: boolean;
  ts: number;
}

export interface NeckCalibration {
  neutralBeta: number;
  neutralGamma: number;
  /** 0..1 normalized horizontal position for lowest playable fret (Nut / Fret 1). */
  minTouchNorm: number;
  /** 0..1 normalized horizontal position for highest playable fret (Bridge / Fret 12). */
  maxTouchNorm: number;
  /** Tilt angle delta (degrees) mapped to full +2 semitone bend. */
  maxTiltBendDeg: number;
  tiltEnabled: boolean;
  fretCount: number;
}

export interface SavedPairProfile {
  pairId: string;
  role: Role;
  neckCalibration: NeckCalibration;
  audioPreset: TonePreset;
  lastPairedAt: string;
}

export type ConnectionStatus =
  | 'idle'
  | 'creating-offer'
  | 'awaiting-answer'
  | 'creating-answer'
  | 'awaiting-connect'
  | 'connected'
  | 'disconnected'
  | 'error';

export interface LatencyStats {
  rttMs: number | null;
  oneWayMs: number | null;
  lastPongAt: number | null;
}

export type DataChannelMessage =
  | { kind: 'hello'; deviceId: string; role: Role }
  | { kind: 'state'; payload: GuitarStatePacket }
  | { kind: 'ping'; id: number; sentAt: number }
  | { kind: 'pong'; id: number; sentAt: number };
