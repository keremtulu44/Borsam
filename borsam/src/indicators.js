// İndikatör kataloğu: Vela yerli indikatör kimlikleriyle bire bir.
// Gruplar arayüzde kategori başlığı olarak kullanılır; kimlikler commands.js ile aynı kaynaktan gelir.
import { INDICATORS } from './commands.js';

const nameOf = (id) => (id === 'moving-average' ? 'Hareketli Ortalama' : INDICATORS.find((x) => x[0] === id)?.[1] ?? id);
const has = (id) => INDICATORS.some((x) => x[0] === id);

export const INDICATOR_GROUPS = [
  {
    title: 'Trend',
    items: [
      { id: 'moving-average', hint: 'EMA/SMA 20 · 50 · 200 hızlı seçimleriyle' },
      { id: 'supertrend', hint: 'Yön değiştiren bant' },
      { id: 'ichimoku-cloud', hint: 'Bulut, tenkan ve kijun' },
      { id: 'parabolic-sar', hint: 'Noktalı destek/direnç takibi' },
      { id: 'average-directional-index', hint: 'Trend gücü (ADX)' },
    ],
  },
  {
    title: 'Osilatörler',
    items: [
      { id: 'rsi', hint: 'Göreli güç endeksi' },
      { id: 'macd', hint: 'Trend + momentum kesişimi' },
      { id: 'stochastic', hint: 'Hızlı osilatör' },
      { id: 'commodity-channel-index', hint: 'CCI sapma ölçer' },
      { id: 'money-flow-index', hint: 'Fiyat + hacim osilatörü' },
    ],
  },
  {
    title: 'Hacim',
    items: [
      { id: 'vwap', hint: 'Hacim ağırlıklı ortalama fiyat' },
      { id: 'on-balance-volume', hint: 'Kümülatif hacim dengesi' },
      { id: 'vpvr', hint: 'Görünür aralık hacim profili' },
    ],
  },
  {
    title: 'Volatilite',
    items: [
      { id: 'bollinger-bands', hint: 'Oynaklık bandı' },
      { id: 'average-true-range', hint: 'ATR: ortalama gerçek aralık' },
    ],
  },
].map((g) => ({ ...g, items: g.items.filter((i) => i.id === 'moving-average' || has(i.id)).map((i) => ({ ...i, name: nameOf(i.id) })) }));

/** Hızlı MA seçimleri (20/50/200, EMA varsayılan). */
export const MA_PRESETS = [
  { maType: 'EMA', length: 20, label: 'EMA 20' },
  { maType: 'SMA', length: 50, label: 'SMA 50' },
  { maType: 'EMA', length: 200, label: 'EMA 200' },
];
