# Phase 1 Starter Prompt (Paste into Antigravity Orchestrator)

Read `DUAL_PHONE_GUITAR_BRD.md` and `.agents/skills/pocketaxe-pwa/SKILL.md`.

Let's execute **Phase 1 — Audio & Solo Prototype** only (do not build WebRTC pairing or the Neck phone calibration wizard yet).

## Deliverables for Phase 1
1. Scaffold a React + TypeScript + Vite project with `vite-plugin-pwa` in the root folder.
2. Add a clean mobile-first role selector screen (**Neck** / **Body** — Neck can show a placeholder for Phase 3).
3. Build the **Body** phone screen with:
   - An explicit **"Tap to Start Audio"** button to unlock `AudioContext`.
   - 6 interactive visual string lanes supporting touch swipe up/down (downstroke/upstroke) with swipe-speed velocity sensitivity.
   - A basic Web Audio API synthesizer (Clean Acoustic & Overdriven Electric toggle) so I can immediately hear and strum chords on one phone.
   - A dedicated palm-mute hold button.
   - A simple chord selector strip on-screen (e.g., E minor, G, C, D) just for solo testing until the Neck phone is connected in Phase 2/3.
4. Run `npm run build` to verify there are no TypeScript or bundler errors.
5. Update `docs/phase-notes.md` with a brief summary of what was built.