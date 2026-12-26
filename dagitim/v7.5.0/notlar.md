## Borsam 7.5.0 (build 13 · şema 2026-12-25.v5)

Ajan Sözleşmesi: güçlü ajanlar için kanıtlı sayı, tekrarsız iş, kör döngü koruması, dakikalık bütçe ve tam denetim izi; uygulamada Ajan Konsolu + görsel erişilebilirlik düzeltmeleri.

### Değişiklikler
- AGENT-C1: tools/list her araçta title + annotations {readOnlyHint, destructiveHint, idempotentHint, openWorldHint} + outputSchema döner (MCP 2025-06-18).
- AGENT-C2: tools/call sonucu structuredContent içinde metin zarfının AYNISI döner; meta.tool, meta.requestId, meta.tookMs, meta.contractVersion eklenir. İstemci metin ayrıştırmak zorunda kalmaz.
- AGENT-C3: Aynı araç+girdi 2 sn içinde tekrar çağrılırsa yeniden çalıştırılmaz; meta.deduplicated:true + dedupeReason + cacheAgeMs ile önceki sonuç döner. Canlı durum araçları (get_market_status, get_phone_status, get_session_digest, get_agent_contract) hiçbir zaman dedupe edilmez.
- AGENT-C4: Telefon komutları (draw_layer, draw_custom_sketch, clear/delete/undo, open_asset, alarms) 8 sn cooldown ile korunur; aynı komut telefona ikinci kez gönderilmez (mutation_cooldown).
- AGENT-C5: Aynı araç+girdi 3 kez üst üste hata verirse agent_loop_detected + stopRepeat:true döner ve komut telefona gitmez; guidance argümanın nasıl düzeltileceğini söyler.
- AGENT-C6: Dakikalık maliyet bütçesi (okuma 180, telefon 45, tarama 24 birim); aşılırsa budget_exceeded + errorInfo.retryAfterMs. Her yanıt meta.budget ile kalan bütçeyi gösterir.
- AGENT-C7: Yeni araç get_data_health: bar sayısı, sentetik/yer tutucu bar, hacim doluluğu, bar boşlukları, kaynak (yahoo/phone/cache), tazelik, reliability{score,level,caveats}, analyzable ve verdict. Veri yetersizse level low ve analyzable false.
- AGENT-C8: Yeni araç get_session_digest: araç bazında çağrı sayısı, hatalar, çizim/doğrulama, bütçe, guardrail olayları ve suggestions[] — ajanın ne yaptığının denetim izi.
- AGENT-C9: Yeni araç get_agent_contract + herkese açık GET /contract.json + borsam://contract resource: araç maliyetleri, bütçe, dedupe/döngü eşikleri, iş akışı, yasaklar ve hata kodları tablosu.
- AGENT-C10: /health agent bloğu (contractVersion, tools, bütçeler, contractUrl); /mcp yanıtları Mcp-Session-Id ve MCP-Protocol-Version başlıkları taşır; oturum anahtarı token hash değerinden üretilir (ham token saklanmaz).
- AGENT-C11: meta.transparency her yanıtta {numbersFrom:"tool_output", adviceGiven:false, disclaimer, delayed, dataQuality, scoringProfile, evidence{tool,symbol,timeframe,asOf,barsUsed}} taşır; araçlar yatırım yönlendirmesi ya da kazanç garantisi üretmez (test kapısı).
- GUI-01: Uygulamada Ajan Konsolu: bağlantı durumu, RTT/saat sapması, izin profili, araç çağrı günlüğü (süre + doğrulama), guardrail olayları ve oturum özeti. MCP Köprüsü ayarlarından açılır.
- GUI-02: Koyu temada --mute kontrastı WCAG AA üstüne çıkarıldı (#8a93a6), 9.5px rozet yazıları büyütüldü, uzun MCP günlük satırları taşmaz (ellipsis), odak halkası grafik ekranını da kapsar, safe-area yatay/dikey payları ve prefers-reduced-motion desteği eklendi.
- GUI-04 (güven kalibrasyonu): verified artık yalnızca "nesne ekrana çizildi" demektir; her yanıt meta.claim {kind, authority, canSay, cannotSay, verifiedMeans, scopeIsolated} taşır. Çizim/ekran görüntüsü yanıtlarına meta.evidence {authority:presentation_only, means, notMeans, scope, frameHash} eklenir.
- GUI-05 (yeni kanıt kuralı): aynı kare ikinci kez alınırsa meta.evidence.redundant:true + newEvidence:false + redundant_frame uyarısı; önbellekten gelen tekrar da aynı denetimden geçer.
- GUI-06 (S6 zaman dilimi izolasyonu): çizimler sembol + zaman dilimine özeldir; uygulama deposu sembol#TF anahtarıyla ayrılır (restoreScope), TF değişince önceki TF kaydedilip yenisi yüklenir; worker tarafında meta.evidence.scope, evidence.tfScope, get_session_digest.drawingsByTf, frameSeen/analysisSeen TF bazında tutulur.
- GUI-07 (analiz önkoşulu): analiz yapılmadan çizim yapılırsa analysis_before_draw uyarısı + suggestedNext (get_support_resistance) döner; çizim engellenmez, yönlendirilir.
- GUI-08 (analiz atıf kuralı): analiz yanıtları meta.claim.citation {symbol, timeframe, asOf} + mustCite taşır; cannotSay fiyatın geleceği/kazanç teminatı/kesinlik/alım-satım yönlendirmesi/çizimden türetilmiş sayı içerir. asOf yoksa uncited:true + missing_asof uyarısı (zamansız sayı aktarılamaz).
- SKILL-01: GET /skill.md tek istekte skill paketi verir (ne zaman kullanılır, güven protokolü S1–S6, 3 tarif, 29 araç grubu, limitler, çıktı sözleşmesi); sözleşmeyle aynı protokol sürümünü taşır. CONTRACT_VERSION 2026-12-25.a2.
- TEST: kök npm test 75 test (AGENT-C1…C11 dahil), uygulama npm test 111 test hedefi.

### Yayın paketleri (depo içinde)
- `dagitim/v7.5.0/borsam-v7.5.0-kaynak.zip`
- `dagitim/v7.5.0/borsam-worker-7.5.0.zip`
- `dagitim/v7.5.0/SHA256SUMS.txt`

### Google Drive (aynı sürüm)
- APK: https://drive.google.com/file/d/1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8/view
- Kaynak zip: https://drive.google.com/file/d/1cIazpxjrntxjWqJh44iHnkKdS9KS68kT/view
- Worker zip: https://drive.google.com/file/d/1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2/view
- Klasör: https://drive.google.com/drive/folders/1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR- `dagitim/v7.5.0/borsam-v13.apk`
