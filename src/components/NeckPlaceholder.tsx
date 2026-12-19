interface NeckPlaceholderProps {
  onBack: () => void;
}

export function NeckPlaceholder({ onBack }: NeckPlaceholderProps) {
  return (
    <main className="placeholder-screen">
      <header className="top-bar">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Back to roles">
          &larr; Roles
        </button>
        <span className="top-bar-title">Neck Controller</span>
        <span className="status-pill">Phase 3</span>
      </header>

      <section className="placeholder-card">
        <div className="placeholder-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <rect x="2" y="6" width="20" height="12" rx="2" />
            <path d="M7 6v12M12 6v12M17 6v12M2 10h20M2 14h20" />
          </svg>
        </div>
        <h2>Coming in Phase 2 &amp; 3</h2>
        <p className="muted-text">
          The Neck phone will pair with the Body phone over WebRTC DataChannel (QR code handshake
          in Phase 2), then add the fret controller, min/max calibration wizard with{' '}
          <code>localStorage</code> persistence, and haptic fret-boundary ticks in Phase 3.
        </p>
        <button type="button" className="primary-btn" onClick={onBack}>
          Back to Role Selector
        </button>
      </section>
    </main>
  );
}
