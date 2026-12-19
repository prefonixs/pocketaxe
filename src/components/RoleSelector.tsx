import type { Role } from '../types/guitar';

interface RoleSelectorProps {
  onSelectRole: (role: Role) => void;
}

export function RoleSelector({ onSelectRole }: RoleSelectorProps) {
  return (
    <main className="role-screen">
      <header className="brand-header">
        <img src="/icon.svg" alt="PocketAxe logo" className="brand-logo" />
        <div>
          <h1 className="brand-title">PocketAxe</h1>
          <p className="brand-subtitle">Landscape dual-phone guitar PWA</p>
        </div>
      </header>

      <section className="role-prompt">
        <h2>Choose this phone&apos;s role</h2>
        <p className="muted-text">
          Hold both phones in <strong>landscape</strong> mode — Body on your lap, Neck in your left
          hand.
        </p>

        <div className="role-cards">
          <button
            type="button"
            className="role-card role-card--primary"
            onClick={() => onSelectRole('body')}
          >
            <span className="role-badge">Strum &amp; Synth</span>
            <span className="role-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                <circle cx="12" cy="12" r="9" opacity="0.35" />
              </svg>
            </span>
            <span className="role-name">Body</span>
            <span className="role-desc">
              6-string strum pad, left-rail palm mute, Web Audio synth &amp; QR pairing host.
            </span>
          </button>

          <button
            type="button"
            className="role-card role-card--secondary"
            onClick={() => onSelectRole('neck')}
          >
            <span className="role-badge">Calibrated</span>
            <span className="role-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <rect x="3" y="7" width="18" height="10" rx="2" />
                <path d="M8 7v10M13 7v10M18 7v10" />
              </svg>
            </span>
            <span className="role-name">Neck</span>
            <span className="role-desc">
              Easy Chords, calibrated Free Frets, tilt pitch bend &amp; haptic ticks.
            </span>
          </button>
        </div>
      </section>

      <footer className="role-footer">
        <span>Phase 3 &mdash; Landscape Neck, Calibration &amp; Haptics</span>
      </footer>
    </main>
  );
}
