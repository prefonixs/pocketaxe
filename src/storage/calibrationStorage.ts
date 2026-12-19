import type { NeckCalibration, SavedPairProfile } from '../types/guitar';

const DEVICE_ID_KEY = 'pocketaxe:deviceId';
const PROFILE_PREFIX = 'pocketaxe:profile:';

export const DEFAULT_NECK_CALIBRATION: NeckCalibration = {
  leftAlpha: 0,
  rightAlpha: -45,
  rightBeta: 0,
  rightGamma: 0,
  motionSlideEnabled: true,
  neutralBeta: 0,
  neutralGamma: 0,
  minTouchNorm: 0.02,
  maxTouchNorm: 0.98,
  maxTiltBendDeg: 25,
  tiltEnabled: true,
  fretCount: 15,
};

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 6) {
      return existing;
    }
    const next = generateId();
    window.localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return generateId();
  }
}

export function computePairId(localDeviceId: string, remoteDeviceId: string): string {
  return [localDeviceId, remoteDeviceId].sort().join('__');
}

export function loadProfile(pairId: string): SavedPairProfile | null {
  try {
    const raw = window.localStorage.getItem(`${PROFILE_PREFIX}${pairId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPairProfile>;
    if (!parsed || typeof parsed !== 'object' || !parsed.neckCalibration) {
      return null;
    }
    return {
      pairId: parsed.pairId ?? pairId,
      role: parsed.role === 'neck' || parsed.role === 'body' ? parsed.role : 'neck',
      neckCalibration: {
        ...DEFAULT_NECK_CALIBRATION,
        ...parsed.neckCalibration,
      },
      audioPreset: parsed.audioPreset === 'electric' ? 'electric' : 'acoustic',
      lastPairedAt:
        typeof parsed.lastPairedAt === 'string'
          ? parsed.lastPairedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveProfile(profile: SavedPairProfile): void {
  try {
    window.localStorage.setItem(
      `${PROFILE_PREFIX}${profile.pairId}`,
      JSON.stringify(profile),
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
