---
name: pocketaxe-pwa
description: Rules and architecture constraints for building PocketAxe, a zero-backend dual-phone PWA guitar simulator using WebRTC DataChannels, Web Audio API, and local calibration persistence.
---

# PocketAxe Engineering Rules

## Architecture Constraints
- **Zero backend:** No Spring Boot, no database, no logins, no cloud APIs. Pure client-side React + TypeScript + Vite + `vite-plugin-pwa`.
- **Single PWA, Two Roles:** One installable app where the user chooses **Neck** or **Body** on launch.
- **Transport:** WebRTC `RTCDataChannel` (unordered, `maxRetransmits: 0` for lowest latency) over local Wi-Fi / Hotspot.
  - Pair via QR code / SDP copy-paste handshake.
  - Send **tiny state packets** (`{ fret, chord, bend, mute, ts }`), **never** stream audio.
- **Audio Engine (Body Phone):** Web Audio API only (Karplus-Strong plucked string or filtered sawtooth + overdrive chain). Always unlock `AudioContext` on an explicit user tap.
- **Persistence:** Store calibration and pairing profiles in `localStorage` keyed by `pairId` (`{ pairId, role, neckCalibration, audioPreset, lastPairedAt }`). Prompt **"Saved calibration found. Resync? (Yes / No)"** on reconnect.
- **Haptics & UX:** Use `navigator.vibrate(12)` on fret-boundary crossings on the Neck phone. Use the Screen Wake Lock API while playing.

## Token & Build Efficiency
- Target Android Chrome PWA first; do not add iOS Safari workarounds unless asked.
- Verify with `npm run build` after each phase.
- Keep `docs/phase-notes.md` updated at the end of each phase with what works, known bugs, and next step.
- Do not modify `DUAL_PHONE_GUITAR_BRD.md` unless explicitly asked.