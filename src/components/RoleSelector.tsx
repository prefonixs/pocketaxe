import type { Role } from '../types/guitar';

interface RoleSelectorProps {
  onSelectRole: (role: Role) => void;
  landscapeActive: boolean;
  onToggleLandscape: () => void;
}

export function RoleSelector({
  onSelectRole,
  landscapeActive,
  onToggleLandscape,
}: RoleSelectorProps) {
  return (
    <main className="role-screen">
      <header className="brand-header">
        <div className="brand-identity">
          <img src="/icon.svg" alt="PocketAxe logo" className="brand-logo" />
          <div>
            <h1 className="brand-title">PocketAxe</h1>
            <p className="brand-subtitle">Landscape dual-phone guitar PWA</p>
          </div>
        </div>

        <button
          type="button"
          className={`rotate-btn ${landscapeActive ? 'is-active' : ''}`}
          onClick={onToggleLandscape}
          aria-pressed={landscapeActive}
        >
          <span aria-hidden="true">↻</span>{' '}
          {landscapeActive ? 'Landscape ON' : 'Rotate Landscape'}
        </button>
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
              Acoustic &amp; Electric guitar body with right-side bridge palm mute &amp; QR host.
            </span>
          </button>

          <button
            type="button"
            className="role-card role-card--secondary"
            onClick={() => onSelectRole('neck')}
          >
            <span className="role-badge">Multi-Touch</span>
            <span className="role-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <rect x="3" y="7" width="18" height="10" rx="2" />
                <path d="M8 7v10M13 7v10M18 7v10" />
              </svg>
            </span>
            <span className="role-name">Neck</span>
            <span className="role-desc">
              Sliding 6-fret rosewood neck, chord guide, motion shift &amp; haptic ticks.
            </span>
          </button>
        </div>
      </section>

      <footer className="role-footer">
        <span>PocketAxe &mdash; Realistic Dual-Phone Guitar PWA</span>
      </footer>
    </main>
  );
}
