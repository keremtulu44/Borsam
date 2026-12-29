// Çizim düzenleme çekirdeğinin (saf) davranış testleri.
// Buradaki kurallar dokunmatik katman ile stil panelinin ortak kararlarıdır:
// hangi nesne yakalanır, nerede mıknatıslanır, ne kadar değişti, kopya nereye düşer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeEdits, duplicateSpec, groupHidden, groupMembers, groupOf, hitOrder, idOf,
  levelCandidates, nearestBarIndex, nextZIndex, nudgeDelta, pickTopmost, priceCandidates,
  removeGroups, renameGroup, selectionLabel, snapPoint, snapValue, summarizeEdits,
  toleranceFromPixels, translatedAnchors,
} from '../src/drawing-edit.js';

const bars = [
  { time: 100, open: 10, high: 11, low: 9.5, close: 10.5 },
  { time: 200, open: 10.5, high: 12, low: 10, close: 11 },
  { time: 300, open: 11, high: 13, low: 10.5, close: 12 },
  { time: 400, open: 12, high: 12.5, low: 11.5, close: 12.2 },
];

const docs = [
  { id: 'a', type: 'trendline', zIndex: 2, createdAt: 10, anchors: [{ time: 100, price: 10 }], style: { lineColor: '#22c55e' } },
  { id: 'b', type: 'box', zIndex: 9, createdAt: 5, anchors: [{ time: 200, price: 12 }] },
  { id: 'c', type: 'text', zIndex: 2, createdAt: 30, anchors: [{ time: 300, price: 13 }] },
];

test('hitOrder: en üstteki (zIndex, sonra createdAt) nesne önce gelir', () => {
  assert.deepEqual(hitOrder(docs).map(idOf), ['b', 'c', 'a']);
  assert.equal(pickTopmost(docs, (doc) => doc.zIndex === 2)?.id, 'c');
  assert.equal(pickTopmost(docs, () => false), null);
  assert.deepEqual(hitOrder([]), []);
});

test('nearestBarIndex: zaman ekseninde en yakın bar (eşitlikte yeni bar)', () => {
  assert.equal(nearestBarIndex(bars, 120), 0);
  assert.equal(nearestBarIndex(bars, 299), 2);
  assert.equal(nearestBarIndex(bars, 150), 1); // 100 ve 200 eşit uzakta → yeni bar
  assert.equal(nearestBarIndex(bars, null), bars.length - 1);
  assert.equal(nearestBarIndex([], 100), -1);
});

test('snapValue: tolerans dışına taşmaz, eşitlikte borsa fiyatı seviyeyi yener', () => {
  const candidates = [{ value: 12, source: 'high' }, { value: 12.05, source: 'level' }];
  // Tam eşleşen seviye kazanır; eşit mesafede ise OHLC tercih edilir.
  assert.deepEqual(snapValue(12.05, candidates, 0.1), { value: 12.05, snapped: true, source: 'level', distance: 0, id: null });
  const tie = [{ value: 12, source: 'high' }, { value: 12, source: 'level' }];
  assert.deepEqual(snapValue(12, tie, 0.1), { value: 12, snapped: true, source: 'high', distance: 0, id: null });
  assert.equal(snapValue(12.02, candidates, 0.001).snapped, false);
  assert.equal(snapValue(12, [], 1).snapped, false);
  assert.equal(snapValue(12, candidates, 0).snapped, false);
});

test('priceCandidates: bar penceresi OHLC + çizim seviyeleri', () => {
  const values = priceCandidates(bars, 2, { window: 0, levels: [{ price: 12.5 }] }).map((item) => item.value);
  assert.deepEqual(values.slice(0, 4), [11, 13, 10.5, 12]);
  assert.equal(values.at(-1), 12.5);
  assert.deepEqual(levelCandidates([{ id: 'z', anchors: [{ price: 5 }, { price: 6 }] }, { id: 'h', visible: false, anchors: [{ price: 7 }] }]),
    [{ price: 5, id: 'z' }, { price: 6, id: 'z' }]);
  // Sürüklenen nesnenin kendi seviyesi mıknatıs adayı olmaz.
  assert.deepEqual(levelCandidates([{ id: 'z', anchors: [{ price: 5 }] }, { id: 'y', anchors: [{ price: 9 }] }], { exclude: ['z'] }),
    [{ price: 9, id: 'y' }]);
});

test('toleranceFromPixels: ekran px toleransı veri uzayına çevrilir', () => {
  assert.deepEqual(toleranceFromPixels({ px: 10, pxPerPrice: 2, pxPerTime: 5 }), { tolerancePrice: 5, toleranceTime: 2 });
  assert.deepEqual(toleranceFromPixels({ px: 10 }), { tolerancePrice: 0, toleranceTime: 0 });
});

test('snapPoint: fiyat mumun tepesine, zaman bar başlangıcına oturur', () => {
  const result = snapPoint({ time: 205, price: 12.1 }, {
    bars, toleranceTime: 20, tolerancePrice: 0.3,
    levels: [{ price: 99 }],
  });
  assert.equal(result.priceSnapped, true);
  assert.equal(result.point.price, 12);
  assert.equal(result.timeSnapped, true);
  assert.equal(result.point.time, 200);
  assert.equal(result.barIndex, 1);
  assert.equal(result.guide.priceSource, 'high');
  assert.equal(result.guide.time, 200);

  const far = snapPoint({ time: 260, price: 12.9 }, { bars, toleranceTime: 10, tolerancePrice: 0.01 });
  assert.equal(far.priceSnapped, false);
  assert.equal(far.timeSnapped, false);
  assert.equal(far.guide, null);
  assert.deepEqual(far.point, { time: 260, price: 12.9 });
  assert.equal(snapPoint({ time: 0, price: 0 }, { bars: [] }).barIndex, -1);
});

test('nudgeDelta: ok tuşu bary/ticks öteler, Shift on katına çıkarır', () => {
  assert.deepEqual(nudgeDelta('right', { axis: 'time', barSpan: 60 }), { time: 60, price: 0 });
  assert.deepEqual(nudgeDelta('left', { axis: 'time', barSpan: 60, large: true }), { time: -600, price: 0 });
  assert.deepEqual(nudgeDelta('up', { axis: 'price', tickSize: 0.25 }), { time: 0, price: 0.25 });
  assert.deepEqual(nudgeDelta('down', { axis: 'price', tickSize: 0.25, large: true }), { time: 0, price: -2.5 });
});

test('translatedAnchors: kopya üretir, kaynağı bozmaz', () => {
  const source = [{ time: 1, price: 2 }, { time: 3, price: 4 }];
  const moved = translatedAnchors(source, { time: 10, price: 0.5 });
  assert.deepEqual(moved, [{ time: 11, price: 2.5 }, { time: 13, price: 4.5 }]);
  assert.deepEqual(source, [{ time: 1, price: 2 }, { time: 3, price: 4 }]);
});

test('describeEdits / summarizeEdits: değişiklik alanları okunur etiketlenir', () => {
  const before = { anchors: [{ time: 1, price: 2 }], style: { lineColor: '#22c55e', lineWidth: 2 }, text: { value: 'A' }, visible: true, zIndex: 1 };
  const after = { anchors: [{ time: 1, price: 2 }], style: { lineColor: '#f43f5e', lineWidth: 2 }, text: { value: 'B' }, visible: true, zIndex: 1 };
  assert.deepEqual(describeEdits(before, after), ['çizgi rengi', 'etiket']);
  assert.deepEqual(describeEdits(before, before), []);
  assert.deepEqual(describeEdits(null, after), []);
  const summary = summarizeEdits([
    { before, after }, { before, after: { ...after, zIndex: 5 } }, { before, after: before },
  ]);
  assert.equal(summary.count, 2);
  assert.deepEqual(summary.labels.sort(), ['etiket', 'katman', 'çizgi rengi'].sort());
});

test('nextZIndex / duplicateSpec: kopya en öne ve sağa düşer, kilidi taşımaz', () => {
  assert.equal(nextZIndex(docs, 'front'), 10);
  assert.equal(nextZIndex(docs, 'back'), 1);
  assert.equal(nextZIndex([], 'front'), 1);
  const copy = duplicateSpec(
    { id: 'a', type: 'trendline', zIndex: 2, locked: true, anchors: [{ time: 100, price: 10 }], style: { lineColor: '#22c55e' }, meta: { owner: 'user' } },
    { timeStep: 60, priceStep: 0.25, drawings: docs },
  );
  assert.deepEqual(copy.anchors, [{ time: 160, price: 10.25 }]);
  assert.equal(copy.zIndex, 10);
  assert.equal(copy.locked, undefined);
  assert.deepEqual(copy.style, { lineColor: '#22c55e' });
  const renamed = duplicateSpec({ id: 'a', type: 'text', anchors: [], text: { value: 'Eski' } }, { text: 'Yeni' });
  assert.equal(renamed.text.value, 'Yeni');
});

test('grup yardımcıları: üyelik, yeniden adlandırma, çözme, gizlilik', () => {
  const groups = [{ id: 'g1', name: 'Kanal', ids: ['a', 'b'] }, { id: 'g2', name: 'Not', ids: ['c'] }];
  assert.deepEqual(groupMembers(groups, 'g1'), ['a', 'b']);
  assert.equal(groupOf(groups, 'b')?.id, 'g1');
  assert.deepEqual(renameGroup(groups, 'g1', '  Yeni  ').find((group) => group.id === 'g1')?.name, 'Yeni');
  assert.equal(renameGroup(groups, 'g1', '   ').find((group) => group.id === 'g1')?.name, 'Kanal');
  assert.deepEqual(removeGroups(groups, ['g2']).map((group) => group.id), ['g1']);
  assert.deepEqual(groups.map((group) => group.name), ['Kanal', 'Not']); // kaynak bozulmaz
  const drawings = [{ id: 'a', visible: false }, { id: 'b', visible: false }, { id: 'c', visible: true }];
  assert.equal(groupHidden('g1', groups, drawings), true);
  assert.equal(groupHidden('g2', groups, drawings), false);
  assert.equal(groupHidden('yok', groups, drawings), false);
});

test('selectionLabel: tek nesnede etiket, çokluda sayı', () => {
  assert.equal(selectionLabel([{ type: 'trendline' }]), 'trendline');
  assert.equal(selectionLabel([{ type: 'text', text: { value: 'Destek bölgesi' } }]), 'Destek bölgesi');
  assert.equal(selectionLabel([{ type: 'box' }, { type: 'text' }]), '2 nesne seçili');
  assert.equal(selectionLabel([]), 'Seçim yok');
});
