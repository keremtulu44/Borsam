import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hamScorecard, hamScorecardText, HAM_SYSTEM_STATE } from '../src/ham-score.js';

const DAY = 86_400_000;
const T0 = 1_735_689_600_000;

function makeBars({ direction = 1, count = 180, volume = 'variable' } = {}) {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + direction * i * 0.5 + Math.sin(i / 7) * 2;
    const open = close - Math.sin(i * 1.3) * 0.8;
    const currentVolume = volume === 'missing' ? null : volume === 'zero' ? 0 : 100_000 + ((i * 37) % 11) * 25_000;
    return {
      time: T0 + i * DAY,
      open,
      high: Math.max(open, close) + 2,
      low: Math.min(open, close) - 2,
      close,
      volume: currentVolume,
    };
  });
}

function assertFiniteNumbers(value, path = 'result') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} sonlu sayı değil: ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteNumbers(item, `${path}[${index}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) assertFiniteNumbers(item, `${path}.${key}`);
  }
}

test('Ham: kısa/bozuk girdide null döner, temizlenmiş seride geçersiz snapshot oluşmaz', () => {
  assert.equal(hamScorecard(null), null);
  assert.equal(hamScorecard([]), null);
  assert.equal(hamScorecard(makeBars({ count: 4 })), null);
  const placeholders = Array.from({ length: 5 }, (_, i) => ({
    time: T0 + i * DAY, open: 10, high: 10, low: 10, close: 10, volume: 0,
  }));
  assert.equal(hamScorecard(placeholders), null);
});

test('Ham: saf motor deterministik çalışır ve giri mumlarını değiştirmez', () => {
  const bars = makeBars();
  const before = JSON.stringify(bars);
  const first = hamScorecard(bars);
  const second = hamScorecard(bars);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(bars), before);
  assert.equal(first.evidence.length, 10);
  assert.deepEqual(Object.keys(first.families), ['price', 'momentum', 'timing', 'flow']);
  assert.equal(first.model, 'ham-dashboard-v2.3.7-js');
  assert.equal('score' in first, false, 'belirsiz 0–100 dönüşümü ana çıktıya girmemeli');
  assert.equal('scoreBreakdown' in first, false);
  assert.ok(first.signedScore === null || (first.signedScore >= -100 && first.signedScore <= 100));
  assertFiniteNumbers(first);
});

test('Ham: yükselen ve düşen seriler imzalı aile skorunda ters yönü korur', () => {
  const up = hamScorecard(makeBars({ direction: 1 }));
  const down = hamScorecard(makeBars({ direction: -1 }));
  assert.ok(up.signedScore > down.signedScore, `${up.signedScore} > ${down.signedScore}`);
  assert.ok(up.families.price.balance > down.families.price.balance);
});

test('Ham: native aile skoru ve karar kalitesini metin özetinde korur, yeni puan üretmez', () => {
  const bars = makeBars();
  const result = hamScorecard(bars);
  const text = hamScorecardText(bars);
  assert.match(text, /Ham Dashboard — metin özeti/);
  assert.match(text, /Aile karar skoru:/);
  assert.match(text, /Karar kalitesi:/);
  assert.match(text, /mevcut sayısal skoruna karışmaz/);
  assert.equal(result.score, undefined);
  assert.equal(hamScorecardText(makeBars({ count: 4 })), 'Ham Dashboard için yeterli veri yok.');
});

test('Ham: liveBar seçeneği bir önceki kapanmış mum snapshot’ını seçer', () => {
  const bars = makeBars();
  const previous = hamScorecard(bars, { liveBar: true });
  const shortened = hamScorecard(bars.slice(0, -1));
  assert.equal(previous.calculationMode, 'previous_closed_bar');
  assert.equal(previous.snapshotIndex, bars.length - 2);
  for (const key of ['signedScore', 'state', 'decisionQuality', 'indicators', 'evidence', 'families', 'volume']) {
    assert.deepEqual(previous[key], shortened[key], key);
  }
});

test('Ham: eksik/sıfır hacimde para akışı ailesi dışlanır ve uyarı verilir', () => {
  for (const volume of ['missing', 'zero']) {
    const result = hamScorecard(makeBars({ volume }));
    assert.equal(result.volume.status, 'missing');
    assert.equal(result.volume.calculable, false);
    assert.equal(result.families.flow.ready, false);
    assert.equal(result.volumeMissing, true);
    assert.ok(result.warnings.some((warning) => warning.includes('Hacim verisi eksik')));
    assertFiniteNumbers(result);
  }
});

test('Ham: sentetik grafikte varsayılan karar kilidi çalışır', () => {
  const result = hamScorecard(makeBars(), { chartType: 'heikinashi' });
  assert.equal(result.state, HAM_SYSTEM_STATE.SYNTHETIC_BLOCK);
  assert.equal(result.ready, false);
  assert.equal(result.score, undefined);
  assert.equal(result.risk.syntheticChartBlocked, true);
});

test('Ham: bozuk seçenek ve zaman damgası motoru çökertmez', () => {
  const bars = makeBars({ count: 60 });
  assert.doesNotThrow(() => hamScorecard(bars, null));
  const invalidDate = bars.map((bar, index) => index === bars.length - 1 ? { ...bar, time: 'gecersiz' } : bar);
  const result = hamScorecard(invalidDate);
  assert.equal(result.asOf, null);
  assertFiniteNumbers(result);
});
