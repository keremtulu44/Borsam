import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animateValue, animateAnchors, createMotionPolicy, motionDuration, abortError } from '../src/drawing-motion.js';

function fakePolicy({ reduced = false, start = 0 } = {}) {
  let time = start;
  const callbacks = new Map();
  let seq = 0;
  return {
    prefersReduced: () => reduced,
    now: () => time,
    schedule: (callback) => { const id = ++seq; callbacks.set(id, callback); return { kind: 'timer', id }; },
    cancel: (handle) => callbacks.delete(handle.id),
    advance(ms) { time += ms; const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach((cb) => cb()); },
    get pending() { return callbacks.size; },
  };
}

test('reduced motion writes only final value and duration policy is bounded', async () => {
  const policy = fakePolicy({ reduced: true });
  const frames = [];
  assert.equal(await animateValue({ from: 0, to: 1, duration: 300, policy, onFrame: (v) => frames.push(v) }), 1);
  assert.deepEqual(frames, [1]);
  assert.equal(motionDuration(300, { reducedMotion: true }), 0);
  assert.equal(motionDuration(300, { scale: 100 }), 1200);
});

test('fake rAF clock reaches exact final anchors and supports abort', async () => {
  const policy = fakePolicy();
  const frames = [];
  const promise = animateValue({ from: 0, to: 1, duration: 100, policy, onFrame: (v) => frames.push(v) });
  policy.advance(50);
  await Promise.resolve();
  policy.advance(50);
  await promise;
  assert.equal(frames.at(-1), 1);
  assert.ok(frames.every((v) => v >= 0 && v <= 1));

  const controller = new AbortController();
  const aborted = animateValue({ from: 0, to: 1, duration: 100, signal: controller.signal, policy: fakePolicy(), onFrame: () => {} });
  controller.abort();
  await assert.rejects(() => aborted, (error) => error.name === 'AbortError' || error.code === 'aborted');
  assert.equal(abortError().code, 'aborted');
});

test('animateAnchors always writes exact target anchors', async () => {
  const policy = fakePolicy({ reduced: true });
  const target = [{ time: 10, price: 100 }, { time: 20, price: 120 }];
  let last = null;
  await animateAnchors({ from: [{ time: 0, price: 90 }], to: target, policy, onFrame: (anchors) => { last = anchors; } });
  assert.deepEqual(last, target);
});
