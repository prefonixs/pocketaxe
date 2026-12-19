# Business Requirements Document (BRD)
**Project Name:** Dual-Phone Guitar Simulator (Working Title: *PocketAxe*)  
**Platform:** Progressive Web App (PWA) — Android Chrome Target  
**Architecture:** Zero-Backend / Local-First Client-Side App  
**Version:** 1.0 (Draft)

---

## 1. Executive Summary
*PocketAxe* turns two standard Android smartphones into a single, wireless two-handed electric/acoustic guitar simulator using only a browser-based PWA—no native APK installs, no logins, and no cloud backend required for gameplay.
- **Phone A (Neck):** Handles fret selection, chord/note state, pitch bends, and haptic fret feedback.
- **Phone B (Body):** Handles strumming, velocity detection, palm-muting, and local audio synthesis.

---

## 2. Goals & Non-Goals
### Goals
- **Low-Latency Feel:** Stream tiny state packets (not audio) over local Wi-Fi / Hotspot via WebRTC DataChannels, synthesizing sound directly on the Body phone.
- **Zero Install Friction:** Ship as a standard React + TypeScript + Vite PWA installable directly from Chrome on Android.
- **Guided Calibration & Persistence:** Let users calibrate min/max neck positions and save profiles locally per paired device using `localStorage` / `IndexedDB` (with a *Resync: Yes/No* prompt on reconnect).
- **Tactile Feedback:** Use the Vibration API on the Neck phone for subtle haptic ticks when sliding across fret boundaries.

### Non-Goals (v1)
- No Web Bluetooth phone-to-phone transport (unsupported for peripheral mode in browsers).
- No user accounts, cloud database, or Spring Boot backend.
- No iOS Safari optimization in v1 (Android Chrome priority).

---

## 3. Core Architecture & Tech Stack
- **Frontend Framework:** React + TypeScript + Vite + `vite-plugin-pwa`
- **Transport Layer:** WebRTC `RTCDataChannel` (unordered, low-latency mode) over same Wi-Fi or Phone Hotspot.
  - *Pairing:* QR Code / manual copy-paste SDP handshake for pure zero-backend LAN pairing (optional lightweight static signaling fallback as a v2 nice-to-have).
- **Audio Engine (Body Phone):** Web Audio API (Karplus-Strong plucked-string model and/or filtered sawtooth + distortion/reverb chain for acoustic vs. electric tones).
- **Sensors & Haptics:**
  - `PointerEvent` / Touch zones (fret selection, string swipe detection).
  - `DeviceOrientationEvent` & `DeviceMotionEvent` (neck tilt for whammy/vibrato, flick velocity).
  - `navigator.vibrate()` (light 10–15ms pulse on fret change).
- **Local Persistence:** `localStorage` storing `{ pairId, role, neckCalibration, audioPreset, lastPairedAt }`.

---

## 4. Functional Requirements

### 4.1 Pairing & Role Assignment
- On launch, the user chooses a role: **Neck** or **Body**.
- Phones pair via QR code / short code on the same Wi-Fi or Hotspot.
- If a saved profile exists in `localStorage` for that `pairId`, prompt the user: **"Saved calibration found. Resync? (Yes / No)"**.

### 4.2 Calibration Flow (Neck Phone)
1. **Neutral Rest:** Establish baseline tilt/orientation.
2. **Lowest Position (Nut / Fret 1):** User touches/holds the lowest playable bound.
3. **Highest Position (Bridge / Fret 12+):** User touches/holds the highest playable bound.
4. **Max Tilt / Bend (Optional):** Establish threshold for pitch bend / whammy effect.
- Save min/max bounds locally and map touch/tilt positions smoothly into discrete frets.

### 4.3 Playing Mechanics
- **Neck Phone (Controller):**
  - Displays visual fret zones (or chord mode lanes).
  - Triggers a subtle haptic pulse (`navigator.vibrate(12)`) each time the finger crosses a fret boundary.
  - Sends compact state packet to Body phone on change: `{ fret, chord, bend, mute, ts }`.
- **Body Phone (Synthesizer & Strum Pad):**
  - Displays 6 visual string lanes.
  - Detects swipe direction (downstroke/upstroke) and swipe speed (velocity).
  - Immediately triggers Web Audio API synthesis using the latest fret/chord state received from the Neck phone.
  - Provides a dedicated palm-mute touch area / button.

### 4.4 Audio & Playability Assists
- **Play Modes:**
  - *Free Fret Mode:* Manual single-string / power-chord fretting.
  - *Chord Assist Mode:* Simplified one-tap chord buttons on the Neck so it is immediately fun to strum.
  - *Pentatonic Lock:* Optional toggle to constrain notes to a musical scale (prevents sour notes).
- **Tone Presets:** Clean Acoustic, Overdriven Electric.

---

## 5. Non-Functional Requirements
- **Latency Target:** End-to-end event-to-audio latency ≤ 25–40 ms on local Wi-Fi/Hotspot (excluding any external Bluetooth speaker latency).
- **Offline Support:** App shell cached via Service Worker so it loads without internet once visited.
- **Screen Wake Lock:** Use the Screen Wake Lock API so neither phone dims/locks while playing.
- **Audio Context Unlock:** Require a clear "Tap to Start Audio" gesture on the Body phone to satisfy Chrome autoplay policies.

---

## 6. Phased Delivery Plan (v1 Roadmap)
- **Phase 1 — Audio & Solo Prototype:** Build the Body phone Web Audio engine + 6-string swipe pad so you can strum chords on one phone right away.
- **Phase 2 — Pairing & Transport:** Implement WebRTC DataChannel pairing via QR code over local Wi-Fi/Hotspot with a ping/latency readout.
- **Phase 3 — Neck Controller, Calibration & Haptics:** Build the Neck UI, min/max calibration wizard, `localStorage` profile saving (*Resync Yes/No*), and fret-slide haptic ticks.
- **Phase 4 — Polish & Playability:** Add Wake Lock, Chord Assist / Pentatonic Lock, tone presets, and PWA install icons/manifest.

---

## 7. v2 Backlog (Future Enhancements)
- Recording & simple 4-bar looper on the Body phone.
- Backing drum/metronome loop synced to the audio context.
- Visual tab/chord progression overlay on the Neck phone.