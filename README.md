# PocketAxe

Zero-backend, dual-phone Progressive Web App (PWA) guitar simulator targeting Android Chrome.

- **Body Phone:** 6-string swipe strum pad, velocity sensitivity, palm-mute hold button, and local Web Audio API synthesis (**Clean Acoustic** & **Overdriven Electric**).
- **Neck Phone (coming in Phase 2/3):** WebRTC DataChannel pairing via QR code, fretboard controller, min/max calibration wizard, and haptic ticks.

## Current Status
- **Phase 1 (Complete):** Vite + React + TypeScript + `vite-plugin-pwa` scaffold, role selector, and playable solo Body phone screen with chord selector (`Em`, `G`, `C`, `D`, `Am`, `E`, `Open`).
- See [docs/phase-notes.md](docs/phase-notes.md) for the handoff log and roadmap.

## Local Development
```bash
npm install
npm run dev
```

## Production Build
```bash
npm run build
npm run preview
```

## Deploying on Vercel
1. Push this repo to GitHub (`https://github.com/prefonixs/pocketaxe.git`).
2. In Vercel, click **Add New Project** → import `prefonixs/pocketaxe`.
3. Vercel automatically uses the `vercel.json` settings (`vite` framework, `npm run build`, output `dist`, and no-cache headers for `sw.js` and `manifest.webmanifest`).
4. Open the deployed `https://*.vercel.app` URL on Android Chrome to test touch audio and install the PWA.
