import { useCallback, useEffect, useState } from 'react';
import { BodyScreen } from './components/BodyScreen';
import { NeckScreen } from './components/NeckScreen';
import { RoleSelector } from './components/RoleSelector';
import type { Role } from './types/guitar';

type View = 'select' | Role;

interface LockableOrientation {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

export function App() {
  const [view, setView] = useState<View>('select');
  const [landscapeOverride, setLandscapeOverride] = useState(false);
  const [isPortraitViewport, setIsPortraitViewport] = useState(
    () => window.innerHeight > window.innerWidth,
  );

  useEffect(() => {
    const update = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  const handleToggleLandscape = useCallback(async () => {
    const orientation = screen.orientation as LockableOrientation | undefined;

    if (!landscapeOverride) {
      setLandscapeOverride(true);
      try {
        await document.documentElement.requestFullscreen?.();
      } catch {
        // Fullscreen may be unavailable or denied; CSS rotation handles fallback
      }
      try {
        await orientation?.lock?.('landscape');
      } catch {
        // Orientation lock unsupported; CSS rotation handles fallback
      }
    } else {
      setLandscapeOverride(false);
      try {
        orientation?.unlock?.();
      } catch {
        // Ignore
      }
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen?.();
        }
      } catch {
        // Ignore
      }
    }
  }, [landscapeOverride]);

  const cssRotated = landscapeOverride && isPortraitViewport;
  const landscapeActive = landscapeOverride || !isPortraitViewport;

  return (
    <div className={cssRotated ? 'app-shell is-css-rotated' : 'app-shell'}>
      {view === 'body' ? (
        <BodyScreen onBack={() => setView('select')} cssRotated={cssRotated} />
      ) : view === 'neck' ? (
        <NeckScreen onBack={() => setView('select')} cssRotated={cssRotated} />
      ) : (
        <RoleSelector
          onSelectRole={setView}
          landscapeActive={landscapeActive}
          onToggleLandscape={handleToggleLandscape}
        />
      )}
    </div>
  );
}

export default App;
