# PocketAxe — Phase Notes (Handoff Log)

## Current Status
- **Active Phase:** Phase 3 — Landscape Neck Controller, Calibration & Haptics (**Complete**)
- **Completed:** BRD finalized, Phase 1 (Audio & Solo Body), Phase 2 (WebRTC DataChannel + QR generation/camera scanner + latency readout), Phase 3 (landscape-first orientation, Easy Chord & Free Fret Neck controller, 4-step calibration wizard, `localStorage` persistence with *Resync: Yes/No*, `navigator.vibrate(12)` haptic ticks, tilt pitch bend) built & verified (`npm run build` passes).

## Phase Checklist
- [x] **Phase 1:** Vite + React + TS + PWA scaffold, Body phone Web Audio engine + 6-string swipe pad (playable solo on one phone).
- [x] **Phase 2:** WebRTC DataChannel pairing via QR code over local Wi-Fi/Hotspot + ping/latency readout.
- [x] **Phase 3:** Landscape ergonomics, Neck controller UI (Easy Chords default + Free Frets), min/max calibration wizard, `localStorage` persistence (*Resync: Yes/No*), haptic fret ticks (`navigator.vibrate(12)`), and tilt pitch bend.
- [ ] **Phase 4:** Screen Wake Lock, Pentatonic Lock / extra playability assists, tone polish, PWA PNG icons (`192x192`, `512x512`).

## Phase 2 & 3 Summary
- **Landscape-First Ergonomics:**
  - Updated `vite.config.ts` manifest `orientation` to `'landscape'`.
  - Added responsive `@media (orientation: landscape)` layouts in `src/index.css` so both **Body** (resting on lap) and **Neck** (held in left hand) place the Hold-to-Mute control as an `86px` left-side rail while giving strings/frets full horizontal width and height.
- **WebRTC Transport (`src/webrtc/sdpCodec.ts`, `src/webrtc/PeerManager.ts`):**
  - Unordered `RTCDataChannel('pocketaxe', { ordered: false, maxRetransmits: 0 })` with deflate-compressed `PA1:` QR codes (fallback `PA0:`).
  - Rear-camera QR scanner (`src/components/QrScanner.tsx`) using `BarcodeDetector` with `jsQR` fallback + manual SDP paste fallback (`src/components/PairingPanel.tsx`).
  - Added `hello` handshake exchanging `deviceId` so both phones deterministically compute the same `pairId` on reconnect.
- **Persistence (`src/storage/calibrationStorage.ts`):**
  - Stores `{ pairId, role, neckCalibration, audioPreset, lastPairedAt }` in `localStorage` keyed by `pairId`.
  - On reconnect, prompts **"Saved calibration found. Resync? (Yes / No)"** on the Neck phone.
- **Neck Controller (`src/components/NeckScreen.tsx`) & Calibration (`src/components/CalibrationWizard.tsx`):**
  - **Easy Chords (default):** Full-width horizontal chord lanes (`Em`, `G`, `C`, `D`, `Am`, `E`, `Open`) supporting tap & slide-across with `navigator.vibrate(12)` ticks.
  - **Free Frets:** Calibrated 12-fret horizontal fretboard with inlay dots (`3, 5, 7, 9, 12`), visual `[minTouchNorm, maxTouchNorm]` bound markers, and `navigator.vibrate(12)` ticks on every fret boundary crossing.
  - **Guided 4-Step Calibration Wizard:** Neutral Rest tilt, Nut / Fret 1 touch bound, Fret 12 touch bound, and optional Max Tilt / Bend threshold.
  - **Tilt Pitch Bend:** `DeviceOrientationEvent` delta mapped linearly to `0..+2` semitones (throttled ~33ms), applied smoothly to active voices via `GuitarSynth.setBend(semitones)`.
- **Body Screen (`src/components/BodyScreen.tsx`) & Synth (`src/audio/GuitarSynth.ts`):**
  - Maps Free Fret positions `1..12` to consonant E-shape barre chords (`getFretsForFreeFret`).
  - Persists Body `audioPreset` per `pairId`.
- **Verification:** `npm run build` (`tsc --noEmit && vite build`) exited with code `0` (`7` precached entries, `444.62 KiB`).
- **Known notes:** PNG install icons (`192x192`, `512x512`) and Screen Wake Lock remain in Phase 4. `DUAL_PHONE_GUITAR_BRD.md` was left unmodified.

## Next Step
- **Phase 4 — Polish & Playability:** Add Screen Wake Lock API so neither phone dims during play, Pentatonic Lock toggle, expanded chord/tone polish, and `192x192` / `512x512` PNG PWA icons.
