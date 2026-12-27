import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlertHistorical, normalizeAlertRule, alertExecutionMode } from '../src/alert-preview.js';

const bars = [
  { time: Date.parse('2026-12-20T00:00:00Z'), close: 100 },
  { time: Date.parse('2026-12-21T00:00:00Z'), close: 110 },
  { time: Date.parse('2026-12-22T00:00:00Z'), close: 120 },
];

test('historical preview evaluates only closed bars at or before asOf', () => {
  const result = evaluateAlertHistorical({ assetId: 'BIST:THYAO', condition: 'above', price: 105, timeframe: 'D', asOf: '2026-12-22T12:00:00Z' }, bars, { now: Date.parse('2026-12-27T00:00:00Z') });
  assert.equal(result.barsEvaluated, 2);
  assert.equal(result.triggered, true);
  assert.equal(result.firstTrigger.close, 110);
  assert.equal(result.status, 'triggered_historically');
  assert.equal(result.backend, 'local_only');
  assert.match(result.warning, /garanti/i);
});

test('open forming bar is excluded by closed-bar rule and invalid rules fail closed', () => {
  const result = evaluateAlertHistorical({ condition: 'below', price: 90, timeframe: 'D', closedBar: true, asOf: Date.parse('2026-12-20T12:00:00Z') }, bars);
  assert.equal(result.barsEvaluated, 0);
  assert.equal(result.status, 'no_closed_bars');
  assert.throws(() => normalizeAlertRule({ condition: 'sideways', price: 100 }), /koşul/i);
  assert.throws(() => normalizeAlertRule({ condition: 'above', price: -1 }), /fiyat/i);
  assert.equal(alertExecutionMode().background, false);
});
