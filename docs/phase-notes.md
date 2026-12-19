# PocketAxe — Phase Notes (Handoff Log)

## Current Status
- **Active Phase:** Phase 1 — Audio & Solo Prototype (**Complete**)
- **Completed:** BRD finalized, workspace skill & ignore rules created, Phase 1 Vite + React + TS + PWA scaffold and Body solo prototype built & verified (`npm run build` passes).

## Phase Checklist
- [x] **Phase 1:** Vite + React + TS + PWA scaffold, Body phone Web Audio engine + 6-string swipe pad (playable solo on one phone).
- [ ] **Phase 2:** WebRTC DataChannel pairing via QR code over local Wi-Fi/Hotspot + ping/latency readout.
- [ ] **Phase 3:** Neck controller UI, min/max calibration wizard, `localStorage` persistence (*Resync: Yes/No*), haptic fret ticks (`navigator.vibrate`).
- [ ] **Phase 4:** Screen Wake Lock, Chord Assist / Pentatonic Lock, Clean Acoustic & Overdriven Electric presets, PWA manifest + PNG icons (`192x192`, `512x512`).

## Phase 1 Summary
- **Scaffold:** React 19 + TypeScript + Vite 6 + `vite-plugin-pwa` in `e:\pocketaxe` with `public/icon.svg`, mobile-first `index.html` (`viewport-fit=cover`), and Workbox service worker generation (`dist/sw.js`, `dist/manifest.webmanifest`).
- **Role Selector (`src/components/RoleSelector.tsx`):** Clean mobile-first screen choosing **Body** (playable now) or **Neck** (Phase 3 placeholder in `src/components/NeckPlaceholder.tsx`).
- **Body Screen (`src/components/BodyScreen.tsx`):**
  - Explicit **"Tap to Start Audio"** gate to unlock `AudioContext` on user tap.
  - 6 interactive string lanes (`E`, `A`, `D`, `G`, `B`, `e`) with multi-touch Pointer Events, directional swipe-across detection (handles fast multi-string swipes), swipe-speed velocity sensitivity, tap-to-pluck, and vibration animations.
  - Dedicated hold-to-palm-mute button using pointer capture (usable with one thumb while strumming with the other) that damps ringing strings and shortens/darkens subsequent plucks.
  - Solo chord selector strip: `Em`, `G`, `C`, `D`, `Am`, `E`, `Open` (with muted string badges `×` skipped on strum).
  - Live strum readout strip showing last stroke direction and velocity meter.
- **Audio Engine (`src/audio/GuitarSynth.ts`):** Pure Web Audio API synthesizer with `DynamicsCompressorNode`, per-string voice choking, pick-transient noise burst, and two presets: **Clean Acoustic** (triangle + sawtooth + pluck lowpass + body resonance) and **Overdriven Electric** (detuned sawtooth pair + tanh `WaveShaperNode` + mid boost + cabinet lowpass).
- **Phase 2 Contract:** Defined `GuitarStatePacket` (`{ fret, chord, bend, mute, ts }`) in `src/types/guitar.ts`.
- **Verification:** `npm run build` (`tsc --noEmit && vite build`) passed with exit code 0; `dist/` generated 7 precached entries (`244.86 KiB`).
- **How to test:** Run `npm run dev` (or `npm run preview`), open on desktop/Android Chrome, select **Body**, tap **Tap to Start Audio**, toggle Acoustic/Electric, pick a chord, swipe across strings up/down, and hold **HOLD TO PALM MUTE** while strumming.
- **Known notes:** PNG install icons (`192x192`, `512x512`) are intentionally deferred to Phase 4 (using `icon.svg` for now). `DUAL_PHONE_GUITAR_BRD.md` was left unmodified.

## Next Step
- **Phase 2 — Pairing & Transport:** Implement zero-backend WebRTC `RTCDataChannel` (`ordered: false`, `maxRetransmits: 0`) pairing via QR code / manual SDP copy-paste handshake over local Wi-Fi or Hotspot, plus a live ping/latency readout.
