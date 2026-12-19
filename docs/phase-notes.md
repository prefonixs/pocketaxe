# PocketAxe — Phase Notes (Handoff Log)

## Current Status
- **Active Phase:** Realistic Guitar Redesign (**Complete**) — built on top of Phases 1–3.
- **Completed:** BRD finalized, Phase 1 (Audio & Solo Body), Phase 2 (WebRTC DataChannel + QR generation/scanner + latency readout), Phase 3 (Calibration, Persistence & Haptics), `CompressionStream` backpressure fix (`1bd13ad`), and Realistic Guitar Neck & Body Redesign built & verified (`npm run build` passes).

## Phase Checklist
- [x] **Phase 1:** Vite + React + TS + PWA scaffold, Body phone Web Audio engine + 6-string swipe pad (playable solo on one phone).
- [x] **Phase 2:** WebRTC DataChannel pairing via QR code over local Wi-Fi/Hotspot + ping/latency readout.
- [x] **Phase 3:** Landscape ergonomics, Neck controller UI, calibration wizard, `localStorage` persistence (*Resync: Yes/No*), haptic ticks (`navigator.vibrate(12)`), and tilt pitch bend.
- [x] **UI Redesign:** Realistic rosewood sliding 6-fret multi-touch guitar Neck + photorealistic Acoustic/Electric guitar Body with right-side Bridge palm mute.
- [ ] **Phase 4:** Screen Wake Lock, extra playability assists, tone polish, PWA PNG icons (`192x192`, `512x512`).

## Realistic Guitar Redesign Summary
- **Types & Storage (`src/types/guitar.ts`, `src/storage/calibrationStorage.ts`):**
  - Added `FretArray` and optional `frets` field on `GuitarStatePacket` for exact 6-string multi-touch fretting.
  - Added `leftAlpha`, `rightAlpha`, `motionSlideEnabled`, and `fretCount: 15` to `NeckCalibration`.
- **Left-to-Right Calibration Wizard (`src/components/CalibrationWizard.tsx`):**
  - Captures far-left reach (`Frets 1–6`), right reach toward Body (`Frets 10–15`, shortest signed yaw arc with default 45° fallback), optional horizontal touch span, and optional tilt bend threshold.
- **Realistic Sliding Multi-Touch Neck (`src/components/NeckScreen.tsx`):**
  - Full-bleed rosewood fretboard with wood-grain texture, cream neck binding with fret numbers, ivory bone Nut (when at Fret 1), 3D metallic silver fret wires, pearloid single/double inlay dots (`3, 5, 7, 9, 12, 15`), and 6 lengthwise bronze/nickel/steel strings.
  - Displays a **6-fret sliding window** (`baseFret` `1..10`, showing `F1–6` through `F10–15`) driven by left-to-right yaw motion (`DeviceOrientationEvent`) with hysteresis + `navigator.vibrate(12)` tick on each fret shift (plus `◀` / `▶` nudge buttons and `Slide ON / Locked` toggle).
  - Real **multi-touch 6-string × 6-fret fretting** by default, sending exact `FretArray` over WebRTC with glowing fingertip press markers and haptic ticks when crossing frets or strings.
  - Optional beginner **Guide** chord overlay (`Em`, `G`, `C`, `D`, `Am`, `E`) drawing dashed target rings that turn green when matched, plus a **Hold Chord** toggle.
- **Photorealistic Guitar Body (`src/components/BodyScreen.tsx`):**
  - **Acoustic:** Warm spruce wood top, dark walnut binding, circular soundhole with ornate rosette, tortoiseshell pickguard, bronze-wound-to-plain strings.
  - **Electric:** Cherry-amber sunburst finish, dark pickguard, twin chrome humbucker pickups with pole screws, nickel-steel strings.
  - **Right-Side Interactive Bridge = Palm Mute Zone:** Saddle + 6 bridge pins positioned on the right where a right-handed guitarist rests the heel of their palm.
  - Plays exact 6-string `packet.frets` from Neck, with live per-string fret tags near the left edge and an ultra-slim floating top HUD.
- **Verification:** `npm run build` (`tsc --noEmit && vite build`) exited with code `0` in `1.69s` (`7` precached entries, `457.17 KiB`).
- **Known notes:** `DUAL_PHONE_GUITAR_BRD.md` was left unmodified.

## Next Step
- **Phase 4 — Polish & Playability:** Screen Wake Lock API so neither phone dims during play, tone polish, and `192x192` / `512x512` PNG PWA install icons.
