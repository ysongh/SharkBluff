import { useEffect, useState } from 'react';

type Health = { ok: boolean; db: string } | 'unreachable' | null;

/** Phase 0 shell. The join screen and game UI arrive in Phase 1. */
export function App() {
  const [health, setHealth] = useState<Health>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json() as Promise<{ ok: boolean; db: string }>)
      .then(setHealth)
      .catch(() => setHealth('unreachable'));
  }, []);

  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-slate-900">
      <h1 className="text-3xl font-bold">Shark Bluff</h1>
      <p className="mt-2 text-slate-600">The shark bluffs. Hold, and the sellers pay you.</p>
      <p className="mt-8 text-sm text-slate-500">
        Phase 0 scaffold. Server:{' '}
        {health === null ? 'checking...' : health === 'unreachable' ? 'not running' : `ok, database ${health.db}`}
      </p>
    </main>
  );
}
