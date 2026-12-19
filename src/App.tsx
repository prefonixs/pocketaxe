import { useState } from 'react';
import { BodyScreen } from './components/BodyScreen';
import { NeckPlaceholder } from './components/NeckPlaceholder';
import { RoleSelector } from './components/RoleSelector';
import type { Role } from './types/guitar';

type View = 'select' | Role;

export function App() {
  const [view, setView] = useState<View>('select');

  if (view === 'body') {
    return <BodyScreen onBack={() => setView('select')} />;
  }

  if (view === 'neck') {
    return <NeckPlaceholder onBack={() => setView('select')} />;
  }

  return <RoleSelector onSelectRole={setView} />;
}

export default App;
