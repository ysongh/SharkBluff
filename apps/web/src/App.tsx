import { useEffect } from 'react';
import { gameStore, useGame } from './lib/stream.ts';
import { Join } from './pages/Join.tsx';
import { Play } from './pages/Play.tsx';

/**
 * Routes by session: no player → Join (/), a player → Play (/play). The
 * session cookie restores the player after a reload; the SSE stream keeps
 * the page live.
 */
export function App() {
  const { state, connection, skewMs } = useGame();

  useEffect(() => {
    gameStore.connect();
  }, []);

  const me = state?.me ?? null;
  useEffect(() => {
    const path = me ? '/play' : '/';
    if (window.location.pathname !== path) window.history.replaceState(null, '', path);
  }, [me]);

  if (!state) {
    return (
      <main className="flex min-h-screen items-center justify-center text-slate-300">
        {connection === 'reconnecting' ? 'Cannot reach the game server. Retrying…' : 'Loading…'}
      </main>
    );
  }

  return (
    <>
      {connection === 'reconnecting' && (
        <p className="bg-amber-500/20 py-1 text-center text-xs text-amber-200">Connection lost. Reconnecting…</p>
      )}
      {me ? (
        <Play state={state} me={me} skewMs={skewMs} />
      ) : (
        <Join chainConfigured={state.chain.configured} onJoined={() => gameStore.reconnect()} />
      )}
    </>
  );
}
