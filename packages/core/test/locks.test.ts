import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCK_TIERS, lockDurationMs, planLock } from '../src/locks.ts';

test('lock durations: 5% / 15% / 30% of the round in fast mode, 1 h / 6 h / 24 h live', () => {
  assert.equal(lockDurationMs('S', 600, 'fast'), 30_000);
  assert.equal(lockDurationMs('M', 600, 'fast'), 90_000);
  assert.equal(lockDurationMs('L', 600, 'fast'), 180_000);
  assert.equal(lockDurationMs('S', 86_400, 'live'), 3_600_000);
  assert.equal(lockDurationMs('M', 86_400, 'live'), 21_600_000);
  assert.equal(lockDurationMs('L', 86_400, 'live'), 86_400_000);
  assert.deepEqual(
    Object.values(LOCK_TIERS).map((t) => t.multiplier),
    [150, 200, 300],
  );
});

test('a lock must end at least CASHOUT_BUFFER seconds before round end', () => {
  const base = { roundEndMs: 600_000, roundSeconds: 600, mode: 'fast' as const, cashoutBufferSeconds: 60 };
  assert.deepEqual(planLock({ ...base, tier: 'L', nowMs: 300_000 }), { ok: true, untilMs: 480_000, multiplier: 300 });
  assert.deepEqual(planLock({ ...base, tier: 'L', nowMs: 360_000 }), { ok: true, untilMs: 540_000, multiplier: 300 });
  const late = planLock({ ...base, tier: 'L', nowMs: 360_001 });
  assert.equal(late.ok, false);
  assert.equal(planLock({ ...base, tier: 'S', nowMs: 510_000 }).ok, true);
  assert.equal(planLock({ ...base, tier: 'S', nowMs: 510_001 }).ok, false);
});
