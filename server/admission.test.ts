import test from 'node:test';
import assert from 'node:assert/strict';
import { AdmissionQueue } from './admission.ts';

test('admission preserves FIFO order, skips cancelled jobs and releases once', async () => {
  const q = new AdmissionQueue(1);
  const first = await q.acquire();
  const controller = new AbortController();
  const cancelled = q.acquire(controller.signal);
  const second = q.acquire();
  const third = q.acquire();
  controller.abort();
  assert.equal(await cancelled, null);
  first!();
  first!();
  const release = await second;
  assert.equal(await q.acquire(undefined, 5), null);
  release!();
  (await third)!();
});

test('overflow cannot displace an active request', async () => {
  const q = new AdmissionQueue(1);
  const release = await q.acquire();
  const backlog = Array.from({ length: 24 }, () => q.acquire());
  assert.equal(await q.acquire(), null);
  release!();
  for (const result of backlog) (await result)!();
});
