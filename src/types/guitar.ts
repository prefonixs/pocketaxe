export type Role = 'neck' | 'body';

export type TonePreset = 'acoustic' | 'electric';

export type ChordId = 'Em' | 'G' | 'C' | 'D' | 'Am' | 'E' | 'Open';

export type FretArray = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];

export interface ChordDefinition {
  id: ChordId;
  label: string;
  /** Index 0 = Low E (string 6), index 5 = High e (string 1). null = muted. */
  frets: FretArray;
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
  /** Exact per-string fretting from multi-touch Neck (0 = open, null = muted). */
  frets?: FretArray;
  chord: ChordId | null;
  bend: number;
  mute: boolean;
  ts: number;
}

export interface NeckCalibration {
  /** Yaw/pitch/roll angles at far-left reach (Nut / Frets 6–1). */
  leftAlpha: number;
  /** Yaw/pitch/roll angles when moved right toward Body (High Frets 15–10). */
  rightAlpha: number;
  rightBeta: number;
  rightGamma: number;
  /** Enable left-to-right phone motion to slide the 6-fret window. */
  motionSlideEnabled: boolean;
  neutralBeta: number;
  neutralGamma: number;
  /** 0..1 normalized horizontal position for playable touch span start. */
  minTouchNorm: number;
  /** 0..1 normalized horizontal position for playable touch span end. */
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

export interface PeerDiagnostics {
  iceState: string;
  candidateSummary: string;
}

export type DataChannelMessage =
  | { kind: 'hello'; deviceId: string; role: Role }
  | { kind: 'state'; payload: GuitarStatePacket }
  | { kind: 'ping'; id: number; sentAt: number }
  | { kind: 'pong'; id: number; sentAt: number };
