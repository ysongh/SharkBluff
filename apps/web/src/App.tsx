import { useEffect } from 'react';
import { gameStore, useGame } from './lib/stream.ts';
import { Join } from './pages/Join.tsx';
import { Play } from './pages/Play.tsx';
import { SharkProfile } from './pages/SharkProfile.tsx';
import { Verify } from './pages/Verify.tsx';

/** /verify/:roundId (or /verify for the latest round): the public Verify page (PRP §4.9). */
const VERIFY_PATH = /^\/verify(?:\/(\d{1,18}))?\/?$/;

/**
 * Routes by session: no player → Join (/), a player → Play (/play). The
 * session cookie restores the player after a reload; the SSE stream keeps
 * the page live. /verify works for anyone.
 */
export function App() {
  const { state, connection, skewMs } = useGame();
  const verify = VERIFY_PATH.exec(window.location.pathname);
  const onShark = /^\/shark\/?$/.test(window.location.pathname);
  const onVerify = verify != null || onShark;

  useEffect(() => {
    gameStore.connect();
  }, []);

  const me = state?.me ?? null;
  useEffect(() => {
    if (onVerify) return;
    const path = me ? '/play' : '/';
    if (window.location.pathname !== path) window.history.replaceState(null, '', path);
  }, [me, onVerify]);

  if (verify && (verify[1] || state)) return <Verify roundId={verify[1] ?? state?.round?.id ?? null} />;
  if (onShark && state) return <SharkProfile state={state} />;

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
