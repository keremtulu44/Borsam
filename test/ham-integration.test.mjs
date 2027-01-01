import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTool } from '../src/mcp.js';
import { hamScorecardTextFromResult } from '../src/lib/ham-score.js';

function makeYahooJson(n = 240) {
  const now = Math.floor(Date.now() / 1000);
  const timestamp = [], open = [], high = [], low = [], close = [], volume = [];
  for (let i = 0; i < n; i++) {
    const value = +(200 + i * 0.45 + Math.sin(i / 4) * 3.5).toFixed(2);
    timestamp.push(now - (n - i) * 86400);
    open.push(+(value - 0.6).toFixed(2));
    high.push(+(value + 2.2).toFixed(2));
    low.push(+(value - 2).toFixed(2));
    close.push(value);
    volume.push(200_000 + (i % 6 === 0 ? 350_000 : 10_000));
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp, indicators: { quote: [{ open, high, low, close, volume }] } }], error: null } };
}

const fetchFn = async () => makeYahooJson();
const context = () => ({ role: 'readonly', fetchFn, phoneStatus: async () => ({}) });
const payload = (result) => JSON.parse(result.content[0].text);

test('MCP skor ve tam analiz yanıtları Ham native çıktısını ayrı hamDashboard alanında taşır', async () => {
  const score = payload(await runTool('get_scorecard', { symbol: 'THYAO', timeframe: 'D' }, context()));
  assert.ok(score.scorecard && Number.isFinite(score.scorecard.score));
  assert.equal(score.scorecard.scoringModel, 'signed-components-v2.1');
  assert.ok(score.hamDashboard, 'get_scorecard hamDashboard döndürmedi');
  assert.equal(typeof score.hamDashboard.familyDecisionScore, 'number');
  assert.equal(typeof score.hamDashboard.decisionQuality, 'number');
  assert.equal(typeof score.hamDashboard.text, 'string');
  assert.match(score.hamDashboard.text, /Ham Dashboard/);
  assert.match(score.hamDashboard.text, /sayısal skoruna karışmaz/);
  assert.equal(score.hamDashboard.text, hamScorecardTextFromResult(score.hamDashboard));
  for (const key of ['score', 'total', 'scoreBreakdown']) {
    assert.equal(Object.hasOwn(score.hamDashboard, key), false, `Ham alanında ${key} olmamalı`);
  }

  const full = payload(await runTool('get_full_analysis', { symbol: 'THYAO', timeframe: 'D' }, context()));
  assert.equal(full.scorecard.score, score.scorecard.score, 'mevcut sayısal skor iki API arasında değişmemeli');
  assert.equal(full.hamDashboard.familyDecisionScore, score.hamDashboard.familyDecisionScore);
  assert.equal(full.hamDashboard.text, score.hamDashboard.text);
});
