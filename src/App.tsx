import { useState } from 'react';
import { BodyScreen } from './components/BodyScreen';
import { NeckScreen } from './components/NeckScreen';
import { RoleSelector } from './components/RoleSelector';
import type { Role } from './types/guitar';

type View = 'select' | Role;

export function App() {
  const [view, setView] = useState<View>('select');

  if (view === 'body') {
    return <BodyScreen onBack={() => setView('select')} />;
  }

  if (view === 'neck') {
    return <NeckScreen onBack={() => setView('select')} />;
  }

  return <RoleSelector onSelectRole={setView} />;
}

export default App;
