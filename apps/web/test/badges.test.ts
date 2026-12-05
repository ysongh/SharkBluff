// Badges are formatting only: the values come from ENS records read live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENS_KEYS } from '@shark-bluff/core';
import { PLAYER_KEYS, SHARK_KEYS, playerBadges } from '../src/lib/badges.ts';

test('the web reads exactly the record keys the server writes', () => {
  const written = new Set<string>(Object.values(ENS_KEYS));
  for (const key of [...PLAYER_KEYS, ...SHARK_KEYS]) assert.ok(written.has(key), key);
});

test('badges follow the live record values; missing or malformed values give no badge', () => {
  assert.deepEqual(
    playerBadges({
      'com.sharkbluff.top3_finishes': '2',
      'com.sharkbluff.crashes_survived': '1',
      'com.sharkbluff.best_streak_seconds': '312',
      'com.sharkbluff.rounds_played': '5',
    }),
    [
      { icon: '🏆', label: 'Top 3 × 2' },
      { icon: '🌊', label: 'Survived 1 crash' },
      { icon: '💎', label: 'Best streak 5m 12s' },
      { icon: '🎮', label: '5 rounds' },
    ],
  );
  assert.deepEqual(playerBadges({}), []);
  assert.deepEqual(playerBadges({ 'com.sharkbluff.rounds_played': 'many', 'com.sharkbluff.best_streak_seconds': '59' }), []);
  assert.deepEqual(playerBadges({ 'com.sharkbluff.crashes_survived': '3' }), [{ icon: '🌊', label: 'Survived 3 crashes' }]);
});
