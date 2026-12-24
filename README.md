# Borsam v7 Hibrit MCP Sunucusu (Cloudflare Workers + SQLite Durable Object)

Bu klasör, **Borsam v7** için **7/24 çalışan ücretsiz bulut MCP sunucusu + telefon WebSocket köprüsüdür**.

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
