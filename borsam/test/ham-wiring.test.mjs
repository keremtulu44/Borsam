import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const mainSource = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const aiSource = fs.readFileSync(new URL('../src/ai.js', import.meta.url), 'utf8');

test('Ham metin özeti skor kartına ve AI bağlamına bağlandı; sayısal skora karışmıyor', () => {
  assert.match(mainSource, /import \{ hamScorecard, hamScorecardTextFromResult \} from '\.\/ham-score\.js';/);
  assert.match(mainSource, /function renderScorecardCard[\s\S]*?hamScorecardTextFromResult\(ham\)/);
  assert.match(mainSource, /className: 'set-card sc-ham'/);
  assert.match(mainSource, /context\.hamOzeti = hamScorecardTextFromResult\(ham\)/);
  assert.match(mainSource, /context\.hamDashboard = \{/);
  assert.match(aiSource, /BAĞLAM\.hamOzeti[\s\S]*?yeni bir puan\/oran türetme/);
  assert.doesNotMatch(mainSource, /teknikSkor\s*=\s*\{[^}]*ham/i);
});
