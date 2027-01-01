// Çizim araçlarının etiket ve ikon tablosu.
// Bilinçli olarak Vela import etmez: stil/nesne paneli bu tabloyu kullanabilmeli,
// ama panel açılışı 4 MB'lık çizim motorunu yüklememeli (tembel Vela kuralı).

export const TOUCH_GROUP_LABELS = {
  lines: 'Çizgiler',
  shapes: 'Şekiller',
  annotations: 'Notlar',
  channels: 'Kanallar',
  pitchforks: 'Pitchfork',
  stamps: 'İşaretler',
  fibonacci: 'Fibonacci & Gann',
  geometry: 'Geometri',
  patterns: 'Formasyonlar',
  measure: 'Ölçüm & Pozisyon',
  priceaction: 'Fiyat hareketi',
  other: 'Diğer',
};

export const GROUP_ORDER = [
  'lines', 'shapes', 'channels', 'pitchforks', 'fibonacci', 'geometry',
  'patterns', 'annotations', 'stamps', 'priceaction', 'measure', 'other',
];

// Vela'nın İngilizce varsayılan etiketlerini, sık kullanılan araçlarda Türkçe
// tutarız. Bilinmeyen yeni araçlar için metadata etiketini korumak isteriz.
export const TYPE_LABELS = {
  trendline: 'Trend çizgisi', hline: 'Yatay çizgi', ray: 'Işın', extendedline: 'Uzayan çizgi',
  vline: 'Dikey çizgi', hray: 'Yatay ışın', crossline: 'Çapraz çizgi', infoline: 'Bilgi çizgisi',
  trendangle: 'Trend açısı', box: 'Dikdörtgen', text: 'Metin', callout: 'Balon not',
  note: 'Not', pricenote: 'Fiyat notu', comment: 'Yorum', pricelabel: 'Fiyat etiketi',
  signpost: 'Yön işareti', parallelchannel: 'Paralel kanal', disjointchannel: 'Ayrık kanal',
  flattopbottom: 'Yatay üst/alt', regressionchannel: 'Regresyon kanalı', pitchfork: 'Pitchfork',
  schiffpitchfork: 'Schiff pitchfork', modifiedschiffpitchfork: 'Değiştirilmiş Schiff',
  insidepitchfork: 'Inside pitchfork', arrow: 'Ok', ellipse: 'Elips', triangle: 'Üçgen',
  polyline: 'Çoklu çizgi', freehand: 'Serbest fırça', highlighter: 'Vurgulayıcı', circle: 'Daire',
  rotatedrect: 'Dönük dikdörtgen', path: 'Serbest yol', arc: 'Yay', curve: 'Eğri',
  arrowmarkup: 'Yukarı ok işareti', arrowmarkdown: 'Aşağı ok işareti', flagmark: 'Bayrak',
  iconstamp: 'İkon işareti', fibretracement: 'Fibonacci geri çekilme', fibextension: 'Fibonacci uzantı',
  fibextensiontrend: 'Trende göre Fib uzantı', fibfan: 'Fib fan', fibtimezones: 'Fib zaman bölgeleri',
  fibchannel: 'Fib kanalı', fibspeedfan: 'Fib hız direnci fanı', trendfibtime: 'Trende göre Fib zaman',
  fibcircles: 'Fib daireleri', fibarcs: 'Fib hız yayı', fibwedge: 'Fib kama', fibspiral: 'Fib spiral',
  gannfan: 'Gann fanı', gannbox: 'Gann kutusu', gannsquare: 'Gann karesi', dedekind: 'Dedekind',
  sonic: 'Sonic', supersonic: 'Supersonic', goldensonic: 'Altın Sonic', goldensupersonic: 'Altın Supersonic',
  xabcd: 'XABCD formasyonu', abcd: 'ABCD formasyonu', elliottimpulse: 'Elliott itki',
  elliottcorrection: 'Elliott düzeltme', headshoulders: 'Baş ve omuzlar', gartley: 'Gartley',
  bat: 'Yarasa', butterfly: 'Kelebek', crab: 'Yengeç', shark: 'Köpekbalığı', cypher: 'Cypher',
  datepricerange: 'Tarih ve fiyat aralığı', position: 'Uzun/kısa pozisyon', magnifier: 'Büyütme',
  anchoredvwap: 'Çapraz VWAP', fixedrangevp: 'Sabit aralık hacim profili',
  fairvaluegap: 'Adil değer boşluğu', orderblock: 'Order block', liquidity: 'Likidite',
  // Borsam'ın kendi katmanları (Vela dışı) için de okunur etiket.
  ozel: 'Hisseye özel çizim',
};

export const PLACEMENT_HINTS = {
  click: 'Grafiğe dokunarak noktaları yerleştir',
  drag: 'Grafiğe basıp sürükleyerek bırak',
  freehand: 'Parmağını grafikte sürükleyerek çiz',
};

// Araca özel kısa ipuçları: palet aynı genel açıklamayı tekrarlamaz; her araç
// ne işe yaradığını tek satırda söyler (yerleştirme modu yedeği korur).
export const TOOL_HINTS = {
  trendline: 'İki noktadan eğim çizgisi', hline: 'Yatay seviye çizgisi', vline: 'Dikey zaman çizgisi',
  ray: 'Noktadan sonsuza ışın', extendedline: 'İki yönden uzayan çizgi', hray: 'Seviyeden sağa ışın',
  crossline: 'İki çapraz kesişim', infoline: 'Eğim + bilgi etiketi', trendangle: 'Eğim açısı ölçümü',
  box: 'Alan vurgula', ellipse: 'Elips alan', circle: 'Daire vurgu', triangle: 'Üçgen alan',
  rotatedrect: 'Dönük dikdörtgen', polyline: 'Serbest çoklu çizgi', path: 'Serbest yol',
  freehand: 'Serbest fırça çizimi', highlighter: 'Serbest vurgulama', arrow: 'Ok ile işaretle',
  arc: 'Yay çizimi', curve: 'Eğri çizimi', text: 'Grafikte metin', callout: 'Balon açıklama',
  note: 'Kenara iliştirilmiş not', pricenote: 'Fiyata iliştirilmiş not', comment: 'Yorum balonu',
  pricelabel: 'Fiyat etiketi', signpost: 'Yön işareti', flagmark: 'Bayrak işareti',
  parallelchannel: 'Paralel kanal', disjointchannel: 'Ayrık kanal', regressionchannel: 'Regresyon kanalı',
  pitchfork: 'Pitchfork medianı', schiffpitchfork: 'Schiff pitchfork', modifiedschiffpitchfork: 'Değiştirilmiş Schiff',
  insidepitchfork: 'Inside pitchfork', flattopbottom: 'Yatay üst/alt kanallar',
  fibretracement: 'Fib seviyelerini çek', fibextension: 'Hedef uzantı seviyeleri',
  fibextensiontrend: 'Trende göre Fib uzantı', fibfan: 'Fib fan ışınları', fibtimezones: 'Fib zaman dilimleri',
  fibchannel: 'Fib kanalı', fibspeedfan: 'Fib hız fanı', trendfibtime: 'Trende göre Fib zaman',
  fibcircles: 'Fib daireleri', fibarcs: 'Fib hız yayı', fibwedge: 'Fib kama', fibspiral: 'Fib spiral',
  gannfan: 'Gann fanı', gannbox: 'Gann kutusu', gannsquare: 'Gann karesi',
  xabcd: 'XABCD formasyonu', abcd: 'ABCD formasyonu', elliottimpulse: 'Elliott itki dalgası',
  elliottcorrection: 'Elliott düzeltme dalgası', headshoulders: 'Omuz baş omuz', gartley: 'Gartley formasyonu',
  bat: 'Yarasa formasyonu', butterfly: 'Kelebek formasyonu', crab: 'Yengeç formasyonu',
  shark: 'Köpekbalığı formasyonu', cypher: 'Cypher formasyonu',
  datepricerange: 'Tarih/fiyat aralığı ölç', position: 'Giriş · stop · hedef', magnifier: 'Bölgeyi büyüt',
  anchoredvwap: 'Çapalanmış VWAP', fixedrangevp: 'Sabit aralık hacim profili',
  fairvaluegap: 'Adil değer boşluğu', orderblock: 'Order block', liquidity: 'Likidite bölgesi',
  arrowmarkup: 'Yukarı ok işareti', arrowmarkdown: 'Aşağı ok işareti', iconstamp: 'İkon işareti',
};

// Çapa noktaları: glifin uçlarına pirinç noktalar eklenir; araç, grafikte
// tutulacağı yerlerden tanınır (mini çizim hissi).
export const TOOL_ANCHORS = {
  trendline: [[4, 19], [20, 5]], hline: [[3, 12], [21, 12]], vline: [[12, 3], [12, 21]],
  ray: [[4, 19]], extendedline: [[3, 20], [21, 4]], hray: [[3, 12]],
  crossline: [[4, 20], [20, 4], [4, 4], [20, 20]], infoline: [[4, 20], [20, 4]],
  trendangle: [[4, 20], [18, 6]], box: [[5, 5], [19, 5], [19, 19], [5, 19]],
  ellipse: [[12, 6], [19, 12], [12, 18], [5, 12]], circle: [[12, 4], [20, 12], [12, 20], [4, 12]],
  triangle: [[12, 5], [21, 19], [3, 19]], arrow: [[4, 20], [20, 4]],
  arrowmarkup: [[12, 20], [12, 6]], arrowmarkdown: [[12, 4], [12, 18]],
  polyline: [[3, 18], [21, 7]], parallelchannel: [[3, 17], [9, 5], [13, 19], [19, 7]],
  disjointchannel: [[3, 14], [8, 6], [12, 18], [17, 10]],
  fibretracement: [[4, 5], [4, 19]], fibextension: [[4, 19], [4, 5], [20, 5]],
  fibfan: [[4, 20], [20, 4]], fibtimezones: [[4, 4], [21, 4]],
  gannfan: [[4, 20], [20, 4]], gannbox: [[5, 5], [19, 19]],
  datepricerange: [[4, 5], [20, 19]], position: [[8, 12], [16, 12]],
  xabcd: [[3, 17], [21, 20]], abcd: [[4, 17], [20, 20]], headshoulders: [[4, 16], [20, 18]],
  elliottimpulse: [[4, 18], [19, 11]], arc: [[4, 19], [20, 19]], curve: [[4, 19], [20, 19]],
};

// ---------- Araç ikonları ----------
// Palet uzun süre bütün araçlarda tek bir "çizgi" ikonu gösteriyordu; 47 satır
// görsel olarak birbirinin aynıydı. Aşağıdaki tablo, aracın kendi simgesini,
// yoksa grubunun simgesini verir (24x24, tek path, stroke ile çizilir).
export const GROUP_ICON_PATHS = {
  lines: 'M4 19 20 5M16 5h4v4',
  shapes: 'M5 5h14v14H5z',
  channels: 'M3 17 9 5M13 19 19 7',
  pitchforks: 'M6 20 12 4l6 16M9 13h6',
  fibonacci: 'M4 5h16M4 5v14M4 10h10M4 15h6',
  geometry: 'M4 19h16L12 5z',
  patterns: 'M4 16 9 8l5 8 6-8',
  annotations: 'M6 6h12M12 6v12M9 18h6',
  stamps: 'M6 20V5h11l-2.5 3.5L17 12H6',
  priceaction: 'M6 8h3M7.5 5v9M15 15h3M16.5 11v9M4 12h16',
  measure: 'M4 12h16M8 8v8M16 8v8M4 12l3-2M4 12l3 2',
  other: 'M4 15c3-6 5 2 8-3s5 1 8-4',
};

export const TOOL_ICON_PATHS = {
  trendline: 'M4 19 20 5M16 5h4v4',
  hline: 'M3 12h18M6 12l2-2M6 12l2 2',
  vline: 'M12 3v18',
  ray: 'M4 19 21 4M16 4h5v5',
  extendedline: 'M3 20 21 4M3 4h4M17 20h4',
  hray: 'M3 12h18M18 9l3 3-3 3',
  crossline: 'M4 20 20 4M4 4l16 16',
  infoline: 'M4 20 20 4M9 9l6 6',
  trendangle: 'M4 20h16M4 20 18 6M14 6h4v4',
  box: 'M5 5h14v14H5z',
  rotatedrect: 'M6 16 10 6h8l-4 10z',
  ellipse: 'M12 6c4 0 7 2.7 7 6s-3 6-7 6-7-2.7-7-6 3-6 7-6',
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16',
  triangle: 'M12 5 21 19H3z',
  text: 'M5 5h14M12 5v14M9 19h6',
  callout: 'M5 4h14v9l-4 4H9l-4 3z',
  note: 'M6 4h9l3 3v13H6zM15 4v3h3',
  pricenote: 'M5 12h9l5-4v8l-5-4M5 8v8',
  comment: 'M4 5h16v10H9l-5 4z',
  pricelabel: 'M4 9h8v6H4zM12 12h8',
  signpost: 'M12 4v16M12 7h7l-2 3 2 3h-7M12 13H7l-2 2h7',
  parallelchannel: 'M3 17 9 5M13 19 19 7',
  disjointchannel: 'M3 14 8 6M12 18 17 10',
  flattopbottom: 'M4 7h16M4 17h16M7 7v10M17 7v10',
  regressionchannel: 'M4 18 20 6M4 14 20 2M4 22 20 10',
  arrow: 'M4 20 20 4M12 4h8v8',
  polyline: 'M3 18l5-7 4 4 9-11',
  path: 'M3 17c4-8 8 3 12-4 2-3 4-2 6-5',
  freehand: 'M4 16c3-7 5 3 8-2s5-1 8-6',
  highlighter: 'M6 15l7-9 4 3-7 9zM6 15l-2 4 4-1',
  arc: 'M4 19C6 8 18 8 20 19',
  curve: 'M4 19c4-12 12-12 16 0',
  arrowmarkup: 'M12 20V6M7 11l5-5 5 5',
  arrowmarkdown: 'M12 4v14M7 13l5 5 5-5',
  flagmark: 'M6 20V5h11l-2.5 3.5L17 12H6',
  iconstamp: 'M12 4l2.2 4.8 5.3.7-3.9 3.6 1 5.2L12 15.8l-4.7 2.6 1-5.2-3.9-3.6 5.3-.7z',
  fibretracement: 'M4 5h16M4 5v14M4 10h12M4 15h8',
  fibextension: 'M4 19h16M4 19V5M8 5h12M12 9h8',
  fibfan: 'M4 20 20 4M4 20h16M4 20l16-1M4 20l14-8',
  fibtimezones: 'M4 4v16M9 4v16M15 4v16M21 4v16',
  fibchannel: 'M3 17 9 5M9 17 15 5M15 17 21 5',
  gannfan: 'M4 20h16M4 20 20 4M4 20 18 8M4 20l10-10',
  gannbox: 'M5 5h14v14H5zM5 5l14 14M5 19 19 5',
  gannsquare: 'M5 5h14v14H5zM5 12h14M12 5v14',
  dedekind: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3v18',
  sonic: 'M4 18c4 0 6-6 8-6s4 6 8 6',
  supersonic: 'M4 20c3-4 4-10 8-10s5 6 8 6',
  xabcd: 'M3 17 8 7l5 8 5-8 3 10',
  abcd: 'M4 17 9 8l4 7 4-7 3 9',
  elliottimpulse: 'M4 18 8 8l3 6 4-9 4 6',
  elliottcorrection: 'M4 8l4 9 4-7 4 9 4-6',
  headshoulders: 'M4 16c2-6 4-2 5-6s3-4 4 0 2 6 4 4 3-2 3 2',
  gartley: 'M4 16 9 7l4 6 4-5 3 9',
  bat: 'M4 17 9 6l4 7 4-4 3 8',
  butterfly: 'M4 15 9 6l4 8 4-8 3 9',
  crab: 'M4 18 9 6l4 9 4-7 3 10',
  shark: 'M4 14 9 9l4 5 4-6 3 8',
  cypher: 'M4 16 9 8l4 5 4-7 3 10',
  datepricerange: 'M4 5h16M4 19h16M4 5v14M20 5v14M8 5v14',
  position: 'M4 12h16M8 7v10M16 7v10M8 9l-3 3 3 3',
  magnifier: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5',
  anchoredvwap: 'M4 18V6M4 18h16M8 18c0-6 4-6 4-10M12 18c0-4 6-4 6-8',
  fixedrangevp: 'M4 5v14M9 8v8M14 6v12M19 9v6M4 19h16',
  fairvaluegap: 'M4 9h16M4 15h16M6 9v6M18 9v6',
  orderblock: 'M4 7h16v4H4zM4 14h16v3H4z',
  liquidity: 'M4 17h4M10 17h4M16 17h4M6 9v5M12 6v8M18 10v4',
};

/** Aracın kendi simgesi; yoksa grubunun simgesi (her zaman geçerli bir path). */
export function toolIconPath(type, group = 'other') {
  return TOOL_ICON_PATHS[String(type)] ?? GROUP_ICON_PATHS[String(group)] ?? GROUP_ICON_PATHS.other;
}

/** Okunur araç adı: Türkçe tablo → Vela metadata etiketi → ham tip. */
export function toolLabel(type, fallback = null) {
  const key = String(type ?? '');
  if (TYPE_LABELS[key]) return TYPE_LABELS[key];
  if (typeof fallback === 'string' && fallback.trim()) return fallback;
  return key || 'Çizim';
}

/** Okunur grup adı. */
export function groupLabel(group) {
  return TOUCH_GROUP_LABELS[String(group)] ?? TOUCH_GROUP_LABELS.other;
}
