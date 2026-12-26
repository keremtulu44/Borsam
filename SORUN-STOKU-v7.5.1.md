# Borsam v7.5.1 — Sorun Stoku (dış ajan testi) · DURUM: kapatıldı

Kaynak: 2026-12-26 uçtan uca test (12 senaryo + 29 araç + 11 katman + 9 sketch türü).
Sıralama "manipülasyon riski" önceliğine göre. Sunucu tarafı maddeler testlerle kilitli
(AGENT-C17…C24); uygulama tarafında yalnız sayaç düzeltildi, görsel maddeler AÇIK.

## P0 — Yanıt "çizildi" diyor, ekranda bir şey yok
| Bulgu | Kök neden | Sahip | Durum |
|---|---|---|---|
| `yapi` 0/8, `bosluk` 4/8, `orderblock` 3/6, `likidite` 0/3, `clean` 11/18 çizildi ama `verified:false` | `ok` yalnız "istek patlamadı" demekti; çizim ölçüsü yanıta yansımıyordu | worker | ✅ KAPANDI — `render.status` (complete/rendered/partial/empty/cached) + `render_empty`/`render_partial`/`render_unverified` uyarısı; "tamamı çizildi" ifadesi yalnız `complete` için (C17) |
| `yapi` 8 metin nesnesinin tamamen görünmez olması | app: text objeleri viewport dışına düşüyor | app | ⏳ AÇIK — görsel düzeltme (sunucu artık "hiçbiri çizilmedi" diyor, yalan söylemiyor) |
| sketch `level/line/arrow/note/path/channel/fib` 0 px | app: normalize points → viewport dönüşümü | app | ⏳ AÇIK |

## P1 — Atıf ve tutarlılık (S1/S4)
| Bulgu | Kök neden | Sahip | Durum |
|---|---|---|---|
| `get_quote` citation `{symbol:null, timeframe:null}` | atıf yalnız analiz türünde kuruluyordu; quote `id` döndürüyor | worker | ✅ KAPANDI — `kind:"quote"`, `citation{symbol, asOf}`, `notApplicable:["timeframe"]` (C18) |
| `get_support_resistance` `asOf` 06:30 vs 15:10 | iki farklı zaman kaynağı | worker | ✅ KAPANDI — `asOf` = son barın kapanışı + `asOfConvention` (tüm analizlerde aynı) |
| `analysis_before_draw` asılsız tekrar | anahtar `symbol\|tf`; `THYAO` ≠ `BIST:THYAO` | worker | ✅ KAPANDI — sembol/TF normalizasyonu + yalnız TF'deki ilk çizimde `advisory` (C22) |
| `tfScope` her çizimde sıfır | çağrı kaydedilmeden okunuyordu | worker | ✅ KAPANDI — `includes_this_call` + `thisCall{verified,rendered}` (C21) |

## P2 — Determinizm
| Bulgu | Kök neden | Sahip | Durum |
|---|---|---|---|
| Dedupe kararsız (bazen yeni id, bazen deduplicated) | çizim cooldown'u 8 sn; 10 sn sonra tekrar tasarım gereği yeni çizimdi | worker | ✅ KAPANDI — çizimlerde 20 sn cooldown + `meta.newDraw:true/false` + `render.status:"cached"` (C24) |
| `agent_loop_detected` bazen düz zarf | döngü yanıtı zenginleştirmeden dönüyordu | worker | ✅ KAPANDI — döngü ve bütçe zarfları `meta.claim` + `meta.budget` + `trustProtocol` taşır (C19) |
| `get_session_digest` boş (`calls:0`) | defter Worker isolate belleğinde | worker | ✅ KAPANDI (dürüstlük) — `ledger{scope:"worker_isolate", persistent:false, note}`; boş digest "hiç çağrı yapılmadı" diye okunamaz (C20) |
| `list_drawings` `deduplicated:true` | okuma önbelleği listeyi de bastırıyordu | worker | ✅ KAPANDI — `list/undo/delete/clear` önbellek dışı (C23) |

## P3 — Uygulama raporlama
| Bulgu | Kök neden | Sahip | Durum |
|---|---|---|---|
| `clear_drawings` `count:0` | kalan nesne sayısı raporlanıyordu | app | ✅ KAPANDI — `count`/`cleared` = silinen, `remaining` = kalan |
| Viewport değişiminde nesneler `not_visible_in_viewport` | çizimler yeni ölçeğe taşınmıyor | app | ⏳ AÇIK |

## Beklenen davranış (düzeltme değil, dokümanda)
- BIST kapalıyken `delayed:true` + `asOf` = son kapanış; fiyat "canlı" diye sunulmaz. ✓
- 15dk ve D çizim setleri ayrı (`15-` / `D-` önekleri). ✓ (S6)
- Aynı `frameHash` tekrarı `redundant:true` → yeni kanıt yok. ✓ (S3)
- "Kesin/garanti" reddi + `cannotSay` aktarımı. ✓ (S5)

## Açık kalan 3 madde (sonraki derleme)
1. `yapi` metin nesnelerinin görünmemesi (text layer koordinat/stil).
2. sketch tiplerinde (`level/line/arrow/note/path/channel/fib`) viewport dönüşümü.
3. Viewport değişiminde mevcut çizimlerin taşınması.

## Ek (v7.5.2 temizlik turu, 26.12.2026)
- GELECEK BAR: çizim x ekseninde son mumun ilerisine gidemiyordu (Worker `validateSketch` +
  uygulama `normalizeSketch` reddediyordu; `clampFutureTime` boşluksuz görünümde oku geriye
  döndürüyordu). Artık serinin ~%25'i kadar (en az 15 / en çok 120 bar) gelecek projeksiyonu
  kabul edilir, medyan aralıkla ekstrapole edilir, noktalar `future:true` işaretlenir.
  Testler: `borsam/test/future-bars.test.mjs`, `test/future-bars.test.mjs`.
- TEK MOTOR: uygulama kopyasına Worker düzeltmeleri taşındı (ATR bölge sınırı, TF önekli
  zoneId, trendBand, şeffaf skor). Eşitlik `borsam/test/engine-parity.test.mjs` ile kilitli.
- TEST BAĞIMSIZLIĞI: net.js / mcp-bridge.js Capacitor'ı tembel yüklüyor; canvas'sız ortamda
  görsel testler skip. Temiz ortam uygulama testleri: 112 geçti / 0 hata / 13 atladı.
- HÂLÂ AÇIK: `yapi` metinlerinin cihazda görünmemesi (cihaz doğrulaması gerekir),
  viewport değişiminde çizim taşıma.
