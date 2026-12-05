import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENS_KEYS,
  playerStatRecords,
  profileRecords,
  sharkAgentRecords,
  sharkStatRecords,
  subname,
} from '../src/ens.ts';

test('PRP §7 keys, exactly', () => {
  assert.deepEqual(Object.values(ENS_KEYS), [
    'description',
    'url',
    'com.sharkbluff.role',
    'com.sharkbluff.hedera',
    'com.sharkbluff.best_streak_seconds',
    'com.sharkbluff.crashes_survived',
    'com.sharkbluff.rounds_played',
    'com.sharkbluff.top3_finishes',
    'com.sharkbluff.pnl_hbar_total',
    'com.sharkbluff.rounds_beat_crowd',
    'com.sharkbluff.rounds_lost',
    'agent-context',
    'agent-endpoint[web]',
  ]);
  assert.equal(subname('shark', 'sharkbluff.eth'), 'shark.sharkbluff.eth');
});

test('profile records: role and Hedera account for everyone; url only when known', () => {
  assert.deepEqual(profileRecords({ role: 'player', hederaAccount: '0.0.1234', url: 'https://example.test' }), {
    description: 'A Shark Bluff player (Hedera testnet, play money).',
    url: 'https://example.test',
    'com.sharkbluff.role': 'player',
    'com.sharkbluff.hedera': '0.0.1234',
  });
  const bot = profileRecords({ role: 'bot', hederaAccount: '0.0.9', url: null });
  assert.equal(bot['com.sharkbluff.role'], 'bot');
  assert.equal('url' in bot, false);
});

test('stat records are plain decimal strings; the Shark PnL keeps its sign', () => {
  assert.deepEqual(playerStatRecords({ bestStreakSeconds: 312.9, crashesSurvived: 2, roundsPlayed: 5, top3Finishes: 1 }), {
    'com.sharkbluff.best_streak_seconds': '312',
    'com.sharkbluff.crashes_survived': '2',
    'com.sharkbluff.rounds_played': '5',
    'com.sharkbluff.top3_finishes': '1',
  });
  assert.equal(sharkStatRecords({ pnlTinybars: -150_000_000n, roundsBeatCrowd: 1, roundsLost: 2 })['com.sharkbluff.pnl_hbar_total'], '-1.5');
  assert.equal(sharkStatRecords({ pnlTinybars: 1n, roundsBeatCrowd: 0, roundsLost: 0 })['com.sharkbluff.pnl_hbar_total'], '0.00000001');
  assert.equal(sharkStatRecords({ pnlTinybars: 0n, roundsBeatCrowd: 0, roundsLost: 0 })['com.sharkbluff.pnl_hbar_total'], '0');
});

test('ENSIP-26 agent records for the Shark', () => {
  const records = sharkAgentRecords({ hederaAccount: '0.0.42', topicId: '0.0.77', url: 'https://example.test/shark' });
  assert.match(records['agent-context']!, /Hedera account 0\.0\.42/);
  assert.match(records['agent-context']!, /HCS topic 0\.0\.77/);
  assert.equal(records['agent-endpoint[web]'], 'https://example.test/shark');
});
