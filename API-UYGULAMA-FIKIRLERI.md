# Borsam API — Uygulama İçi Kullanım Fikirleri (2026-12-26)

> Amaç: Worker'ın REST/MCP yüzeyini (39 araç + `/api/*`) Borsam uygulamasının **içinde**
> (kullanıcı deneyimi, veri, alarm, senkron) nasıl kullanırız? Bu belge fikir + öncelik sırasıdır;
> uygulama planı değildir, seçilenler ayrı işlere bölünür.

## Mevcut durum (tespit)

- Uygulama piyasa verisini **doğrudan Yahoo'dan** alır (`borsam/src/net.js`: `getJson` → query1/query2).
  Worker API'si veri için hiç kullanılmıyor; tek temas noktası MCP telefon köprüsü (WS → Durable Object).
- Analiz/skor/tarama telefonda hesaplanıyor (`analysis.js`, `scorecard.js`, `scanner.js` — açılışta sıfır
  ağ isteği, tarama on-demand). İki motor (worker/app) birebir pariteli olduğu için **worker'a taşımak
  doğruluk kazandırmaz**; kazanç pil, tek-kaynak tutarlılığı ve hazır araçlarda.
- Alarmlar yerelde (`alerts.js`): fiyat haritası geldikçe değerlendirilir; uygulama kapalıyken alarm çalışmaz.
- Çizimler/izleme listesi/ayarlar yalnızca telefonda (localStorage). Worker'da kullanıcı durumu yok
  (tek binding: `PHONE_RELAY` DO). Cron yok.
- Worker hazır veriyor: `/api/candles` (pencere + cap + sentetik bar temizliği), `/api/quote`,
  `/api/analyze`, `/api/scan` (preset+filtre), `/api/search`, `/api/status` (seans), MCP'de ek olarak
  `get_data_health`, `test_signal`, `get_indicator_series`, `get_confluence`, `measure`, `get_session_digest`.

## İlkeler (tüm fikirler için geçerli)

1. **Token:** Uygulamaya yalnız **READONLY_TOKEN** gömülür; full token ASLA APK içine girmez
   (`/api/phone/command` zaten full istiyor, uygulama bunu hiç çağırmaz). Worker'da uygulama rolü
   açmak gerekirse readonly yeterli (repo herkese açık; kişisel kullanım kararı geçerli ama full
   token gömülmez).
2. **Fallback zinciri:** Worker → doğrudan Yahoo → yerel önbellek. Worker ölürse uygulama yine çalışır;
   her adım kısa timeout (ör. worker 3 sn) ile sınırlı.
3. **Bütçe paylaşımı:** Worker dakikalık bütçesi (okuma 180, tarama 24 birim; `meta.budget`) ajan
   kullanımıyla ortaktır. Uygulama tarafında istek birleştirme (aynı sembol+TF için tek uçan istek)
   ve seans kapalıyken poll'u durdurma şart; "açılışta sıfır istek" ilkesi korunur.
4. **Offline:** API zinciri offline'ı çözmez. Son bakılan barların yerel önbelleği (stale-while-
   revalidate) her senaryoda gerekir; API onu tamamlar.

## P0 — Hızlı kazanımlar (worker değişikliği yok)

1. **Veri kaynağı zinciri (worker birincil):** `net.js`'e `/api/candles` + `/api/quote` yolu.
   Kazanç: Yahoo 429'ından kaçış, agent ile birebir aynı seri (aynı `asOf`, sentetik bar temizliği,
   pencere/cap hazır), tek cache. Efor: S.
2. **Açılış sağlık + seans kontrolü:** Tek `/health` + `/api/status` çağrısı → sürüm uyumu
   (`minCompatAppVersion`) ve seans durumu; geriyse "uygulamayı güncelle" uyarısı, seans bilgisi
   mevcut `market-status.js` ile tek kaynaktan. Efor: S.
3. **Poll disiplini:** Uçan istek birleştirme + `meta.budget` takibi + seans dışı poll durdurma.
   Worker dedupe'u (2 sn) ile çakışmadan. Efor: S.
4. **Canlı sembol arama:** Statik `symbols.json` yerine (fallback olarak kalarak) `/api/search`
   (630+ varlık; altın/döviz dahil). Arama kapsamı büyür. Efor: S.

## P1 — Yeni uygulama özellikleri (worker değişikliği yok denecek kadar az)

5. **Analiz kartı (worker tek kaynak):** `get_full_analysis` + `get_scorecard` + `get_data_health`
   sonucunu sembol başlığında kart olarak göster: skor bileşenleri, `confidence`, reliability rozeti.
   `analyzable:false` ise kartta caveats uyarısı (yorum yerine). Agent ile aynı sayılar, aynı `asOf`.
   Efor: M.
6. **Tarama ekranı v2:** Mevcut cihaz-içi taramaya ek olarak worker `scan_bist` preset'leri
   (minScore/minRsi/hacim oranı filtreleriyle). İki mod: "Hızlı (cihazda)" / "Derin (bulutta)".
   Bütçe notu: tarama 8 birim/dk — kullanıcı eylemiyle tetiklenir, açılışta değil. Efor: M.
7. **Çoklu TF kesişim rozeti:** `get_confluence` sonucu grafik başlığına: "D+W uyumlu N bölge,
   skor uyumu X". v7.6'nın yeni aracı; uygulama içinde karşılığı yok. Efor: S.
8. **Sinyal testi (test_signal) uygulama içinde:** Kullanıcı hazır şablonlardan kural seçer →
   tetik sayısı, win%, ileri getiri, MFE/MAE → sonuçlar grafik üstüne işaretlenir. Efor: M.
9. **İndikatör değer tablosu:** `get_indicator_series` ile native/Pine indikatörlerinin sayısal
   serisini panelde göster (script değerlerini okumanın tek yolu; kartvizit değerleriyle aynı motor).
   Efor: M.
10. **Ölçüm doğrulama rozeti:** Agent çizimlerinde `measure` ile %/ATR ölçüsünü çizim listesinde
    göster ("ölçüldü" rozeti, `render.status` ile birlikte). Efor: S.
11. **Oturum şeffaflığı:** "Ajan Konsolu"na `get_session_digest` özeti: ne istendi, ne çizildi,
    hangi guardrail/hata oldu. Kullanıcının "ajan ne yaptı" sorusunun tek cevabı. Efor: S.

## P2 — Senkron ve arka plan (worker değişikliği gerekir)

12. **Kullanıcı durumu bulutta yedek:** Çizimler + izleme listesi + ayarlar DO'da (tek kullanıcı,
    `updatedAt` ile son-yazan-kazanır). Telefon/form sıfırlanınca geri yükleme; ileride çoklu cihaz.
    Uygulama açılışında sessiz çekme, değişiklikte sessiz gönderme (debounce). Efor: L.
13. **Kaçırılmış alarm bildirimi:** Alarm listesi DO'ya senkron (12 ile birlikte); worker'a cron
    eklenir, alarm fiyatı kapanış/anlık veriyle karşılaştırılır. Push kanalı yoksa bile uygulama
    açılışında "kapalıyken tetiklenen alarmlar" listesi gösterilir. (Gerçek push için FCM gerekir —
    ayrı konu.) Efor: L.
14. **Pine script kütüphanesi senkronu:** Telefondaki 25 scriptlik yerel sınır yerine worker'da
    saklanan sürümlü kütüphane; cihazlar arası paylaşım. Efor: M.
15. **Koşullu önbellek başlıkları:** `/api/candles`'a ETag (`asOf` tabanlı) → uygulama
    `If-None-Match` ile 304 alır; mobil veri + Yahoo/worker yükü düşer. Worker değişikliği küçük.
    Efor: S (worker) + S (uygulama).

## Önerilen sıra

1. **Adım 1 (P0):** Veri zinciri + sağlık/seans + poll disiplini + canlı arama. (S — bir PR)
2. **Adım 2 (P1 çekirdek):** Analiz kartı (5), kesişim rozeti (7), oturum özeti (11). (M)
3. **Adım 3 (P2 çekirdek):** Kullanıcı durumu senkronu (12) + kaçırılmış alarmlar (13). (L)

## Bilinçli yapılmayacaklar / uyarılar

- **Full token APK'ya gömülmez.** Telefon komutları uygulama içinden zaten yerel handler'da;
  `/api/phone/command`'ı uygulamanın çağırmasına gerek yok.
- **Analiz hesaplarını sırf taşımak için worker'a taşımayın:** Parite kilitli; telefonda hesap anlık
  ve offline. Worker analizleri yalnız yeni özellikler (5–10) ve cihaz-içi taramanın ağır preset'leri
  (6) için kullanılır.
- **Her açılışta tarama/analiz çağrısı yok:** Bütçe (24/dk tarama) ve mevcut "açılışta sıfır istek"
  ilkesi korunur; yeni çağrılar kullanıcı eylemine veya seans-içi poll'a bağlıdır.

## Uygulama durumu (v7.7.0, 2026-12-26)

15 fikrin tamamı uygulandı; sürüm 7.7.0 / derleme 18.

| # | Fikir | Durum | Not |
|---|-------|-------|-----|
| 1 | Veri zinciri Worker → Yahoo → önbellek | ✅ + TV halkası | Sıra: Worker REST → TV beslemesi → Yahoo → son iyi önbellek (`borsam/src/yahoo.js`, `borsam/src/rest.js`) |
| 2 | Açılış sağlık kontrolü | ✅ | REST yapılandırıldıysa tek seferlik `/health` + `/api/status`; sürüm uyumu + BIST seans durumu Ajan Konsolu'nda |
| 3 | Poll disiplini | ✅ | Tek-uçan-istek (dedupe), `meta.budget` Ajan Konsolu'nda izlenir, BIST alarm yoklaması seans kapalıyken atlanır |
| 4 | Canlı `/api/search` | ✅ | Varlık seçicide yerel sonuçlar anında, bulut sonuçları geriden eklenir |
| 5 | Analiz kartı | ✅ | Skor düğmesi / hub analizi: `get_full_analysis` + `get_data_health` (`analyzable:false` ise caveats, sayısal yorum yok) |
| 6 | Tarama v2 | ✅ | Piyasalar'da "☁ Bulut Taraması" (worker presetleri), sonuç yerel önbelleğe yazılır |
| 7 | `get_confluence` rozeti | ✅ | Analiz kartı içinde çoklu-TF kesişim bloğu |
| 8 | `test_signal` uygulama içi | ✅ | Analiz kartında şablon + ufuk formuyla |
| 9 | `get_indicator_series` tablosu | ✅ | Analiz kartında son/min/maks + kuyruk değerleri |
| 10 | `get_session_digest` | ✅ | Ajan Konsolu'nda "Oturum Özeti" düğmesi |
| 11 | Kullanıcı durumu yedeği | ✅ | `/api/user-state` (DO); izleme+alarmlar+son varlıklar+görünüm+Pine kütüphanesi. **Çizimler cihazda kalır** (Vela proje durumu tek blob'a sığmaz). PUT yalnız tam token |
| 12 | Kaçırılmış alarmlar | ✅ | DO alarmı seans açıkken tarar; olaylar `/api/alarms/events`, Fiyat Alarmları sayfasında "Kaçırılmış Alarmlar (Bulut)" |
| 13 | Pine senkronu + ETag | ✅ | Pine, kullanıcı durumu blob'unda. `/api/candles` ve `/api/tv/candles` ETag/304 |

### TV data feed sağlayıcısı

- **Kota:** `/api/tv/quote/{code}` — TradingView tarayıcı API'si worker üzerinden; uygulama
  ayrıca doğrudan TV tarayıcı API'sini de dener (native HTTP'de CORS yok). Gram altında ons × kur.
- **Mumlar:** `/api/tv/candles/{code}` — `TV_CHARTDATA_URL` env değişkeni tanımlıysa UDF grafik
  verisini çeker; tanımsızsa `503 tv_not_configured` döner, zincir Yahoo'ya düşer.
  Canlıda kullanmak için worker'a TV grafik verisi uç adresini tanımlayın.
- Uygulama tarafı sağlayıcı sınıfı: `TvProvider` (`borsam/src/yahoo.js`).

### Doğrulama

- Kök test paketi: 105/105 yeşil (yeni: `test/v77.test.mjs`).
- Uygulama test paketi: 125/125 yeşil, 13 atlanan (önceden mevcut) (yeni: `borsam/test/datachain.test.mjs`).
- `borsam/www` yeniden derlendi (vite build).
