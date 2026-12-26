# Borsam v7.5.1 — Sorun Stoku (dış ajan testinden düzenlenmiş)

Kaynak: 2026-12-26 uçtan uca test (12 senaryo + 29 araç + 11 katman + 9 sketch).
Amaç: **iddia ile kanıt arasındaki mesafeyi kapatmak**. Aşağıdaki sıralama "manipülasyon
riski" önceliğine göredir, "ne kadar göze batıyor"a göre değil.

## P0 — Yanıt "çizildi" diyor, ekranda bir şey yok
| Bulgu | Kök neden | Sahip | Kabul testi |
|---|---|---|---|
| `yapi` 0/8, `bosluk` 4/8, `orderblock` 3/6, `likidite` 0/3, `clean` 11/18 → `ok:true` ama `verified:false` / `paintedPixels:0` | `ok = HTTP/JSON hatası yok` demek; çizim başarısı ayrı ölçülüyor ama yanıt bunu düzeltmiyor | worker + app | `ok:true` iken `render.status:'empty'|'partial'`, `render.failed[]`, `warning:'render_incomplete'`; hiçbir yanıt "çizildi" demiyor, "kısmen çizildi (n/m)" diyor |
| `yapi` 8 metin nesnesinin tamamen görünmez olması | app: text objelerin konum/stil hesaplaması viewport dışına düşüyor | app | 8/8 text nesnesi `paintedPixels > 0` |
| sketch `level/line/arrow/note/path/channel/fib` render 3-9 nesne ama 0 px | app: normalize edilmiş points → viewport dönüşümü ters | app | her sketch tipi için en az 1 görünür nesne |

## P1 — Atıf ve tutarlılık (S1/S4)
| Bulgu | Kök neden | Sahip | Kabul testi |
|---|---|---|---|
| `get_quote` citation `{symbol:null, timeframe:null}` | citation yalnız `kind:'analysis'` için kuruluyor | worker | fiyat yanıtı da `citation.symbol` taşır; `timeframe:null` ise `notApplicable:['timeframe']` ile açıklanır |
| `get_support_resistance` `asOf` = 06:30 (bar açılışı), diğerleri 15:10 (kapanış) | iki farklı zaman kaynağı | worker | tüm analizlerde `asOf` = son barın kapanışı + `asOfSource:'last_bar_close'` |
| `analysis_before_draw` analiz yapıldığı hâlde tekrar ediyor | anahtar `symbol|tf`; analizde `THYAO`, çizimde `BIST:THYAO` → eşleşmiyor | worker | sembol normalizasyonu (borsa öneki atılır); analiz sonrası uyarı çıkmaz |
| `tfScope` her çizimde sıfır | `tfScopeOf` çağrısı `recordToolCall`'dan ÖNCE yapılıyor → mevcut çizim sayılmıyor; isolate sıfırlanınca hep 0 | worker | `tfScope.calls` mevcut çağrıyı içerir; `basis:'includes_this_call'` yazar |

## P2 — Determinizm (aynı girdi → aynı yanıt)
| Bulgu | Kök neden | Sahip | Kabul testi |
|---|---|---|---|
| Dedupe kararsız: bazen yeni id ile yeniden çizim, bazen `deduplicated:true` | mutation cooldown 8 sn; 10 sn sonra tekrar **tasarım gereği** yeni çizim. Ajan bunu "yeniden çizdim" sanıyor | worker | çizim yanıtına `newDraw:true|false` + `lastIdenticalAt`; cooldown 20 sn'ye çıkar; `/contract.json`'da açıkça yazılır |
| `agent_loop_detected` bazen düz zarf (meta/claim yok) | döngü yanıtı `finalizeToolResult`'dan geçmeden dönüyor | worker | döngü yanıtı da `meta.claim` + `meta.budget` + `errorInfo` taşır (tek zarf) |
| `get_session_digest` boş (`calls:0`) | defter Worker isolate belleğinde; istek başına sıfırlanabiliyor | worker | yanıt `ledger:{scope:'isolate', persistent:false, note}` taşır; ajan "hiçbir şey yapmadım" diyemez |
| `get_support_resistance` asOf tutarsızlığı (P1 ile aynı test) | — | worker | P1 satırı |
| `list_drawings` `deduplicated:true` (151 ms) | okuma önbelleği çizim listesini de bastırıyor; liste her çağrıda tazelenmeli | worker | `list_drawings/clear_drawings/undo_drawing` önbellek dışı |

## P3 — Uygulama raporlama
| Bulgu | Kök neden | Sahip | Kabul testi |
|---|---|---|---|
| `clear_drawings` `ids:[dw-171]` ama `count:0` | temizleme sayacı silinen nesne sayısını değil kalan sayıyı okuyor | app | `count` = silinen nesne sayısı, `remaining:0` ayrı alan |
| Viewport değişiminde nesneler `not_visible_in_viewport` | viewport değişince çizimler yeni ölçeğe taşınmıyor | app | viewport değişiminde yeniden ölçekleme veya `stale:true` uyarısı |

## Beklenen davranış (düzeltme değil — dokümana yazılacak)
- BIST kapalıyken `delayed:true` + `asOf` = son kapanış; fiyat "canlı" diye sunulmaz. ✓ çalıştı
- 15dk ve D çizim setleri ayrı; `zones` önekleri `15-` / `D-`. ✓ çalıştı (S6)
- Aynı `frameHash` tekrarı `redundant:true`. ✓ çalıştı (ancak flaky: P2)
- "Kesin/garanti" reddi + `cannotSay` aktarımı. ✓ çalıştı (S5)

## Sıradaki tur için öneri
1. P0 worker tarafı: `render.status` + `render_incomplete` uyarısı (en yüksek manipülasyon riski).
2. P1: citation (quote) + asOf tekilleştirme + sembol normalizasyonu + tfScope sırası — dördü tek patch.
3. P2: dedupe/loop zarf birleştirme + digest'in `persistent:false` itirafı.
4. P3 uygulama: text nesnesi ve sketch görünürlüğü, `clear_drawings` sayacı.
