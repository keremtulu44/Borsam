// Çizim düzenleme mantığının saf (DOM'suz, Vela'sız) çekirdeği.
// Buradaki fonksiyonlar testlerin doğrudan çağırdığı karar noktalarıdır:
// hangi nesne seçilir, sürüklerken nereye oturur, ne kadar değişti, kopyası
// nereye düşer. Dokunmatik katman ve stil paneli aynı kuralları paylaşır.

export const SNAP_PX = 9;          // fare ile mıknatıs yarıçapı (ekran px)
export const SNAP_PX_TOUCH = 15;   // parmak ile daha cömert yarıçap
export const SNAP_BAR_WINDOW = 1;  // komşu bar sayısı (OHLC adayları)
export const NUDGE_BARS = 1;       // ok tuşu: 1 bar
export const NUDGE_TICKS = 4;      // ok tuşu: 4 tick (Shift ile x10)
export const UNDO_STACK_MAX = 20;

const asArray = (value) => Array.isArray(value) ? value : value == null ? [] : [value];
const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));

export const idOf = (drawing) => String(typeof drawing === 'string' ? drawing : drawing?.id ?? '');
export const zOf = (drawing) => num(drawing?.zIndex, 0);
const createdAtOf = (drawing) => num(drawing?.createdAt, 0);

/**
 * Seçim/sürükleme sırası: en üstteki nesne önce yakalanır.
 * Önceden `docs.reverse()` kullanılıyordu; "Öne" ile zIndex'i büyütülen nesne
 * hâlâ altta kalıyor ve yanlış çizim seçiliyordu.
 */
export function hitOrder(drawings = []) {
  return asArray(drawings)
    .map((drawing, index) => ({ drawing, index }))
    .filter((entry) => entry.drawing)
    .sort((a, b) => (
      zOf(b.drawing) - zOf(a.drawing)
      || createdAtOf(b.drawing) - createdAtOf(a.drawing)
      || b.index - a.index
    ))
    .map((entry) => entry.drawing);
}

/** Sırayla denenen ilk eşleşme (en üstteki nesne). */
export function pickTopmost(drawings, predicate) {
  for (const drawing of hitOrder(drawings)) {
    if (predicate(drawing)) return drawing;
  }
  return null;
}

/** En yakın bar indeksi; eşitlikte daha yeni bar kazanır. */
export function nearestBarIndex(bars = [], time = null) {
  const list = asArray(bars);
  if (!list.length) return -1;
  // null/undefined/boş zaman "son bar" demektir (Number(null) === 0 tuzağı).
  if (time == null || time === '') return list.length - 1;
  const target = num(time, NaN);
  if (!Number.isFinite(target)) return list.length - 1;
  let bestIndex = -1;
  let bestDistance = Infinity;
  for (let index = 0; index < list.length; index += 1) {
    const t = num(list[index]?.time, NaN);
    if (!Number.isFinite(t)) continue;
    const distance = Math.abs(t - target);
    if (distance <= bestDistance) { bestDistance = distance; bestIndex = index; }
  }
  return bestIndex;
}

const PRICE_KEYS = ['open', 'high', 'low', 'close'];

/** Bar civarındaki OHLC fiyatları + verilen seviyeler (çizgi hizalaması). */
export function priceCandidates(bars = [], barIndex = -1, { window = SNAP_BAR_WINDOW, levels = [] } = {}) {
  const list = asArray(bars);
  const candidates = [];
  if (barIndex >= 0) {
    for (let index = barIndex - window; index <= barIndex + window; index += 1) {
      const bar = list[index];
      if (!bar) continue;
      for (const key of PRICE_KEYS) {
        const value = num(bar[key], NaN);
        if (Number.isFinite(value)) candidates.push({ value, source: key });
      }
    }
  }
  for (const level of asArray(levels)) {
    const value = num(level?.price ?? level, NaN);
    if (Number.isFinite(value)) candidates.push({ value, source: 'level', id: level?.id ?? null });
  }
  return candidates;
}

/** Tolerans içindeki en yakın adaya otur; yoksa değeri aynen döndür. */
export function snapValue(value, candidates = [], tolerance = 0) {
  const target = num(value, NaN);
  if (!Number.isFinite(target) || !(tolerance > 0)) return { value, snapped: false, source: null, distance: Infinity };
  let best = null;
  for (const candidate of candidates) {
    const distance = Math.abs(candidate.value - target);
    if (distance > tolerance) continue;
    // Eşit mesafede borsa fiyatı (bar) seviyeye tercih edilir.
    if (!best || distance < best.distance - 1e-9
      || (Math.abs(distance - best.distance) <= 1e-9 && candidate.source !== 'level' && best.source === 'level')) {
      best = { ...candidate, distance };
    }
  }
  if (!best) return { value, snapped: false, source: null, distance: Infinity };
  return { value: best.value, snapped: true, source: best.source, distance: best.distance, id: best.id ?? null };
}

/**
 * Sürükleme/büyütme noktasını mum ızgarasına oturtur.
 * `toleranceTime`/`tolerancePrice` ekran px'inden veri uzayına çevrilmiş olarak
 * gelir (dokunmatik katman projector ile hesaplar). Dönüş, ekranda kılavuz
 * çizgisi çizmek için `guide` alanını da taşır.
 */
export function snapPoint(point, {
  bars = [], levels = [], barIndex = null, window = SNAP_BAR_WINDOW,
  toleranceTime = 0, tolerancePrice = 0,
} = {}) {
  const source = { time: num(point?.time, NaN), price: num(point?.price, NaN) };
  const index = Number.isInteger(barIndex) && barIndex >= 0 ? barIndex : nearestBarIndex(bars, source.time);
  if (index < 0) return { point: source, timeSnapped: false, priceSnapped: false, barIndex: -1, guide: null };
  const bar = asArray(bars)[index] ?? null;
  const timeSnap = bar
    ? snapValue(source.time, [{ value: num(bar.time, NaN), source: 'bar' }].filter((item) => Number.isFinite(item.value)), toleranceTime)
    : { value: source.time, snapped: false };
  const priceSnap = snapValue(source.price, priceCandidates(bars, index, { window, levels }), tolerancePrice);
  const next = {
    time: timeSnap.snapped ? timeSnap.value : source.time,
    price: priceSnap.snapped ? priceSnap.value : source.price,
  };
  const guide = (timeSnap.snapped || priceSnap.snapped)
    ? {
      time: timeSnap.snapped ? next.time : null,
      price: priceSnap.snapped ? next.price : null,
      barIndex: index,
      priceSource: priceSnap.snapped ? priceSnap.source : null,
      timeSource: timeSnap.snapped ? 'bar' : null,
    }
    : null;
  return { point: next, timeSnapped: Boolean(timeSnap.snapped), priceSnapped: Boolean(priceSnap.snapped), barIndex: index, guide };
}

/** Çizimlerin anchor'larından mıknatıs seviyeleri (yatay hizalama için). */
export function levelCandidates(drawings = [], { exclude = [] } = {}) {
  const skip = new Set(asArray(exclude).map(String));
  const levels = [];
  for (const drawing of asArray(drawings)) {
    if (!drawing || drawing.visible === false) continue;
    // Sürüklenen nesnenin kendi seviyesi aday olmamalı; yoksa çizim kendi
    // eski konumuna yapışıp 9 px içinde hareket etmeyi reddederdi.
    if (skip.size && skip.has(String(drawing.id))) continue;
    for (const anchor of asArray(drawing.anchors)) {
      const price = num(anchor?.price, NaN);
      if (Number.isFinite(price)) levels.push({ price, id: idOf(drawing) });
    }
  }
  return levels;
}

/** Ekran px toleransını veri uzayına çevirir (projector yoksa 0 = mıknatıs kapalı). */
export function toleranceFromPixels({ px = SNAP_PX, pxPerPrice = 0, pxPerTime = 0 } = {}) {
  const tolerance = Math.max(0, num(px, 0));
  return {
    tolerancePrice: pxPerPrice > 0 ? tolerance / pxPerPrice : 0,
    toleranceTime: pxPerTime > 0 ? tolerance / pxPerTime : 0,
  };
}

/** Klavye ile ince ayar: 1 bar / N tick (Shift ile on katı). */
export function nudgeDelta(direction, {
  axis = 'time', barSpan = 0, tickSize = 0, large = false,
} = {}) {
  const sign = direction === 'down' || direction === 'left' ? -1 : 1;
  const factor = large ? 10 : 1;
  if (axis === 'time') return { time: sign * Math.abs(barSpan || 1) * factor, price: 0 };
  return { time: 0, price: sign * Math.abs(tickSize || 0.0001) * factor };
}

/** Anchor'ları verilen delta kadar ötele (kopya döndürür). */
export function translatedAnchors(anchors = [], { time = 0, price = 0 } = {}) {
  return asArray(anchors).map((anchor) => ({
    ...clone(anchor),
    time: num(anchor?.time) + num(time),
    price: num(anchor?.price) + num(price),
  }));
}

// ---------- Değişiklik özeti ----------
const STYLE_LABELS = {
  lineColor: 'çizgi rengi', fillColor: 'dolgu rengi', lineWidth: 'kalınlık',
  fillOpacity: 'dolgu opaklığı', lineStyle: 'çizgi tipi',
};
const TEXT_LABELS = {
  value: 'etiket', color: 'etiket rengi', size: 'yazı boyutu', bold: 'kalın',
  italic: 'italik', hAlign: 'yatay hizalama', vAlign: 'dikey hizalama',
  place: 'etiket konumu', side: 'etiket tarafı',
};
const TOP_LABELS = { visible: 'görünürlük', locked: 'kilit', showOn: 'görünüm' };

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** İki çizim tanımı arasındaki anlaşılır değişiklik etiketleri (tekrarsız). */
export function describeEdits(before, after) {
  if (!before || !after) return [];
  const labels = new Set();
  if (!same(before.anchors, after.anchors)) labels.add('konum');
  const styleBefore = before.style ?? {};
  const styleAfter = after.style ?? {};
  for (const [key, label] of Object.entries(STYLE_LABELS)) {
    if (!same(styleBefore[key], styleAfter[key])) labels.add(label);
  }
  const textBefore = before.text ?? {};
  const textAfter = after.text ?? {};
  for (const [key, label] of Object.entries(TEXT_LABELS)) {
    if (!same(textBefore[key], textAfter[key])) labels.add(label);
  }
  for (const [key, label] of Object.entries(TOP_LABELS)) {
    if (!same(before[key], after[key])) labels.add(label);
  }
  if (num(before.zIndex) !== num(after.zIndex)) labels.add('katman');
  return [...labels];
}

/** Seçimdeki toplam değişiklik sayısı + örnek etiketler. */
export function summarizeEdits(pairs = []) {
  const labels = new Set();
  let changed = 0;
  for (const { before, after } of asArray(pairs)) {
    const edits = describeEdits(before, after);
    if (!edits.length) continue;
    changed += 1;
    for (const label of edits) labels.add(label);
  }
  return { count: changed, labels: [...labels] };
}

// ---------- Katman & kopya ----------
export function nextZIndex(drawings = [], mode = 'front') {
  const values = asArray(drawings).map(zOf).filter((value) => Number.isFinite(value));
  if (!values.length) return mode === 'front' ? 1 : -1;
  return mode === 'front' ? Math.max(...values) + 1 : Math.min(...values) - 1;
}

/** Kopya tanımı: geometri birkaç tick sağa, katman olarak en öne. */
export function duplicateSpec(drawing, {
  idFactory = null, timeStep = 0, priceStep = 0, drawings = [], text = null,
} = {}) {
  if (!drawing) return null;
  const copy = clone(drawing);
  const generated = typeof idFactory === 'function' ? idFactory() : null;
  if (generated != null) copy.id = String(generated);
  copy.anchors = translatedAnchors(drawing.anchors, { time: timeStep, price: priceStep });
  copy.zIndex = nextZIndex([...asArray(drawings), drawing], 'front');
  delete copy.locked;
  if (text != null) copy.text = { ...(copy.text ?? {}), value: String(text) };
  return copy;
}

// ---------- Grup düzenleme ----------
export function groupOf(groups = [], id = null) {
  const key = String(id ?? '');
  return asArray(groups).find((group) => asArray(group?.ids).map(String).includes(key)) ?? null;
}

export function groupMembers(groups = [], groupId = null) {
  const group = asArray(groups).find((item) => String(item?.id) === String(groupId));
  return group ? asArray(group.ids).map(String) : [];
}

export function renameGroup(groups = [], groupId = null, name = '') {
  const clean = String(name ?? '').trim().slice(0, 80);
  return asArray(groups).map((group) => (
    String(group?.id) === String(groupId) && clean ? { ...clone(group), name: clean } : clone(group)
  ));
}

export function removeGroups(groups = [], groupIds = []) {
  const drop = new Set(asArray(groupIds).map(String));
  return asArray(groups).filter((group) => !drop.has(String(group?.id))).map(clone);
}

/** Gruptaki nesnelerin hepsi gizli mi? (grup başlığındaki göz düğmesi için) */
export function groupHidden(groupId, groups = [], drawings = []) {
  const members = new Set(groupMembers(groups, groupId));
  const list = asArray(drawings).filter((drawing) => members.has(idOf(drawing)));
  return list.length > 0 && list.every((drawing) => drawing.visible === false);
}

/** Seçim etiketi: tek nesnede adı, çoklu seçimde sayı. */
export function selectionLabel(drawings = []) {
  const list = asArray(drawings).filter(Boolean);
  if (!list.length) return 'Seçim yok';
  if (list.length === 1) {
    const value = String(list[0]?.text?.value ?? '').trim();
    return value ? value.slice(0, 40) : String(list[0]?.type ?? 'Çizim');
  }
  return `${list.length} nesne seçili`;
}
