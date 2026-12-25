# Borsam v7.2.0 / APK 10.0 Hibrit MCP Sunucusu (Cloudflare Workers + SQLite Durable Object)

Bu klasör, **Borsam v7.2.0** için **7/24 çalışan ücretsiz bulut MCP sunucusu + telefon WebSocket köprüsüdür**.

## 25.12.2026 v7.2.0 Sürümü (2. Tur Dış AI Doğrulama P0–P3 + Tam Kod Denetimi)
- **P0 (Ekran Projeksiyonlu Vektörel Çizim + Aynı Kare Doğrulama):** Telefonda `AutoDraw.sketch` / `AutoDraw.run` her noktayı `pointToScreen` (`bar→x`, `price→y`) ve `computeScreenGeometry` ile gerçek ekran piksellerine çevirir; `arrow` (`zIndex: 10000`, `arrowRight: true`), `line`, `channel`, `fib`, `scenario` (`SON`), `path` (2 nokta), `note` görünür tuvale çizilir ve aynı karede piksel/nesne doğrulamasıyla `verified: true|false` döner. `phoneRenderConfirmed` YALNIZCA `verified: true` iken `true` olur.
- **P1 (Plan + B1 Bölge Tutarlılığı + Kapalı Seans):** `draw_layer("plan")` yönlü uzun/kısa örnek plan çizer, görünür alan kırpması ve `<60` mumda temiz `no_pattern` döner. Bulut ve telefon `zoneId` ile birebir aynı `zoneSet` kullanır. Kapalı BIST seansında sahte `stale: false` + `ageMs` alanı.
- **P2 (Aktif TF Bar Doğrulama + Kanal İpucu):** `barsAvailable` aktif timeframe'e göre doğrulanır; eksik `channel` için `needs_from_to_through` + `hint` + örnek payload.
- **P3 (Sürüm & Gözlemlenebilirlik):** `/health`, `initialize`, `get_market_status`, `get_phone_status`, `/openapi.json` uçlarında ayrı `version`, `workerVersion`, `appVersion`, `build`, `schemaVersion`, `changelog`, `releaseNotes`.
- **Tam Denetim:** Android `gradle.properties` + wrapper geri yüklendi, `open_asset` TF bar bekleme, MCP imleç animasyon iptali, `barSpanMs` hafta sonu düzeltmesi, `e.message` koruması, `PhoneRelay` `ping→pong` RTT/saat sapması takibi.

## 24.12.2026 Tespit Listesi (A1–E4) — Tamamlandı
- **A1–A3 Çizim:** `line`/`level` artık `points[]` ile sessizce atlanmıyor; yeni `arrow` türü (`points`, `color`/`semantic`, `dashed`, `labelPosition`, `probability:0.25` → `"%25"`) eklendi. `render_failed` yanıtı `failedIndex`, `reason` (`unsupported_kind|bad_bar|out_of_range`), `field`, `processed`, `skipped` içerir. `open_asset` zaman dilimi uygulanamadığında `ok:true`, `timeframeApplied:false`, `warnings` döner.
- **B1–B4 Tutarlılık:** `draw_layer("destek")` ve `get_full_analysis` tek `zoneSet`/`supportResistance` motorunu kullanır (`zonesFrom`, `barsUsed`, `asOf`). `degisim.mum1 == sonMum.degisimYuzde == performans.gunluk` (`base:"prevClose"`, `barClosedAt`). Skor bileşenleri `[0,max]` clamp, negatif trend ayrı `penalty`. Bollinger 5 bantlı `durum` etiketi.
- **C1–C3 Veri Kalitesi:** `volume=0, O=H=L=C` yer tutucu barlar gösterge/hacim/skordan çıkarılır (`syntheticBarsExcluded`, `cleanTailApplied`); `asOf` son **kapalı** bar kapanışıdır (`sessionOpen`, `sessionClose`, `lastBarClosedAt`); endeks hacmi yoksa bileşen `null`, `dataQuality:"volume_missing"`, skor yeniden normalize, etiket `"(hacim verisi yok)"`.
- **D1–D7 Protokol:** Ortak `ok/data/meta/warnings/error` zarfı (`get_quote` dahil); `capture_chart_image` metası `content[1]` + `_meta`, gerçek `deviceClock`/`chartClock`, `stale` kuralı; `/health` yapılandırma yoksa `503 {ok:false,configured:false,reason:"MCP_TOKEN missing"}`; 401 → JSON-RPC `-32001` + `WWW-Authenticate: Bearer realm="borsam"`; Cloudflare 1010 için `/mcp` ve `/api/*` WAF istisna kuralı dokümante edildi; tüm telefon çizim araçları `{ok,symbol,timeframe,drawn,rendered,warnings}`; boş desen `ok:true, reason:"no_pattern"` ile hatadan ayrılır.
- **E1–E4 Kullanılabilirlik:** `draw_layer` `minTouches`, `exclude`, `maxDistancePct`; ≥%70 örtüşen bölgeler birleşir (`"FVG+OB 11.735–11.962"`), trend/kanal sınırı çift çizilmez; `color` hex veya `semantic:"bull|bear|neutral"` + otomatik renk kuralı; `bar` mutlak indeks, `barsBack`/`barsForward` göreli, aralık dışı `render_failed`.
- **F Regresyon Kapısı:** `npm test` içindeki 12 kontrol (`test/regression.test.mjs`) her deploy öncesi çalışır: 23 araç, `/health`, skor eşitliği, SR eşitliği, `yapi` + piksel teyidi, 4 çizim türü, kare metası, kapalı bar hacmi, `degisim`, Bollinger, negatif bileşen yok, tüm araçlarda `meta`.

## v7.1 Doğrulanmış İyileştirmeler
- **Tek veri serisi:** `get_full_analysis`, `get_scorecard`, `get_support_resistance` ve `scan_bist` artık aynı 220 mumluk temizlenmiş seri ve `full-v1` skor profilini kullanır (aynı hisse için farklı skor/EMA/temas sayısı kalktı).
- **Skor kalibrasyonu:** Hacim teyidi yokken tavan skor 85 ile sınırlanır; `confidence`, `volumeConfirmed`, `capped` eklenir.
- **Çizim doğrulaması:** `draw_layer` / `draw_custom_sketch` yanıtında `drawn` + `rendered` nesne sayısı döner; 0 ise `isError: true`, `render_failed`. APK tarafında `pxToPoint(..., 'price')` düzeltmesiyle `yapi` (YT/YD/AT/AD) etiketleri görünür olur.
- **Kare metası:** `capture_chart_image` artık `capturedAt`, `deviceClock`, `timezone`, `frameHash`, `stale` döndürür.
- **Kullanım kolaylığı:** `draw_layer({"layer":"clean"})` ön ayarı, `clipToViewport` (varsayılan true), zayıf trend kesikli çizim, `draw_custom_sketch` için bar indeksi/kimliksiz nokta normalizasyonu.
- **İstemci uyumu:** Cloudflare 1010 için `/llms.txt` ve `/guide` içinde açık `User-Agent` notu (ör. `curl/8.5.0`); tüm araçlarda `ok` + `meta` alanları.

> **Not:** `borsam-v7.apk` değiştirilmedi; telefon tarafı düzeltmeleri yeni APK derlenip yüklendiğinde etkinleşir. Temiz kaynak paketi Google Drive'da (`borsam-v7-kaynak.zip`) güncellendi.

## Özellikler
- **7/24 Bulut Araçları:** `search_assets`, `get_market_status`, `get_quote`, `get_candles`, `get_full_analysis`, `get_scorecard`, `get_support_resistance`, `get_structure`, `get_fvg`, `get_order_blocks`, `get_patterns`, `get_fibonacci`, `get_trendlines`, `scan_bist` (`BIST 30` / `BIST 50`).
- **Telefon Canlı Kontrol Araçları (`wss://.../ws/phone`):** `open_asset`, `draw_layer`, `draw_custom_sketch`, `clear_drawings`, `capture_chart_image`, `get_watchlist`, `toggle_watchlist`, `manage_alerts`.
- **Otomatik Yahoo Yedeği:** Cloudflare IP'si Yahoo'da kısıtlanırsa istek otomatik olarak bağlı telefon üzerinden geçirilir.
- **Kendinden Açıklamalı Kılavuzlar:** `/llms.txt`, `/llms-full.txt`, `/guide`, `/openapi.json`, `/health`.
- **Güvenlik:** `MCP_TOKEN` (tam yetki + telefon köprüsü) ve isteğe bağlı `READONLY_TOKEN` (yalnızca okuma/analiz).

## Kurulum (2 Yöntem)

### Yöntem 1 — Tarayıcıdan (GitHub + Cloudflare Dashboard)
1. Bu klasörü **yeni bir GitHub reposuna** yükle.
2. `https://dash.cloudflare.com/` → **Workers & Pages → Create → Import a repository** ile repoyu seç.
3. Proje ayarlarını varsayılan bırak (**Deploy command:** `npx wrangler deploy`, `wrangler.toml` otomatik okunur).
4. Deploy bittikten sonra Worker → **Settings → Variables and Secrets → Add** bölümünden:
   - Tip: **Secret**, Ad: **`MCP_TOKEN`**, Değer: güçlü bir şifre (ör. 32+ karakter rastgele metin)
   - *(Opsiyonel)* Tip: **Secret**, Ad: **`READONLY_TOKEN`**, Değer: ayrı okuma şifresi
5. Sağ üstteki sabit URL'yi kopyala (ör. `https://borsam-mcp.SENINADIN.workers.dev`).

### Yöntem 2 — Bilgisayardan (Wrangler CLI, 3 Komut)
```bash
npm install
npx wrangler login
npx wrangler secret put MCP_TOKEN
npx wrangler deploy
```

## Borsam APK'yı Bağlama
1. Borsam v7 → **Ayarlar → MCP Köprüsü**
2. **Sunucu URL:** `https://borsam-mcp.SENINADIN.workers.dev`
3. **MCP Token:** `MCP_TOKEN` değerin
4. **İzin Profili:** `Grafik & Alarm` (önerilen)
5. **Bağlan**'a dokun — bildirim çubuğunda **"Borsam MCP · Bağlı · Durdur"** görünür.

## Test
```bash
curl https://borsam-mcp.SENINADIN.workers.dev/health
curl https://borsam-mcp.SENINADIN.workers.dev/llms.txt
```
