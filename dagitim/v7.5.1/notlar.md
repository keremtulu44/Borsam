## Borsam 7.5.1 (build 14 · şema 2026-12-25.v6)

Dış ajan testinin (12 senaryo + 29 araç) bulguları kapatıldı: "çizildi" iddiası ölçülen nesne sayısına bağlandı, atıf (citation) tüm sayı araçlarına yayıldı, asOf tekilleştirildi, defterin isolate olduğu itiraf edildi.

### Değişiklikler
- P0 RENDER: Çizim yanıtlarına render {status, drawn, rendered, failed, verifiedAll, means} eklendi. status = complete (hepsi göründü) | rendered (ekranda ama tek tek doğrulanmadı) | partial (bir kısmı) | empty (hiçbiri) | cached (yeni çizim yok). partial/empty/cached yanıtları "tamamı çizildi" diyemez; render_partial / render_empty / render_unverified / render_failed uyarısı üretilir.
- P0 NEWDRAW: meta.newDraw:true yalnız gerçekten yeni çizimde; önbellekten gelen çizimde false + render.status:"cached". Çizim cooldown u 8 sn den 20 sn ye çıkarıldı (drawCooldownMs).
- P1 CITATION: get_quote/get_candles artık kind:"quote" iddiası ve citation {symbol, asOf} taşır; timeframe uygulanamıyorsa notApplicable:["timeframe"] yazar (eskiden symbol/timeframe null idi). get_quote "id" alanı atıf için okunur.
- P1 ASOF: get_support_resistance ve get_full_analysis asOf = son barın kapanışı (bist_session_close) — diğer analiz araçlarıyla aynı kaynak; asOfConvention alanı eklendi. Önceki 06:30 (bar açılışı) tutarsızlığı giderildi.
- P1 TF SCOPE: evidence.tfScope artık mevcut çağrıyı da sayar (basis:"includes_this_call", thisCall{verified,rendered}); her çizimde 0 dönmesi bitti.
- P1 SESSION: get_session_digest ledger {scope:"worker_isolate", persistent:false, note} döndürir; boş digest "hiç çağrı yapılmadı" diye okunamaz. analysis_before_draw yalnız TF deki ilk çizimde ve advisory olarak üretilir (asılsız tekrar bitti).
- P2 KEYS: Sembol/zaman dilimi defter anahtarları normalize edildi (BIST:THYAO ≡ THYAO, 15dk ≡ 15); analysisSeen/frameSeen/drawsByTf aynı anahtarı kullanır.
- P2 ENVELOPE: agent_loop_detected ve budget_exceeded zarfları da meta.claim + meta.trustProtocol + meta.budget taşır (tek zarf kuralı). list_drawings/undo/delete/clear önbelleğe alınmaz.
- P3 CLEAR: clear_drawings artık silinen nesne sayısını (count/cleared) ve kalan sayıyı (remaining) ayrı raporlar; "count:0" hatası bitti.
- SÖZLEŞME: CONTRACT_VERSION 2026-12-25.a3, TRUST_PROTOCOL 2026-12-25.t2 (S7: render.status okuma kuralı), rules.renderStatus / rules.newDraw / rules.ledgerScope.
- TEST: kök npm test 88 test (AGENT-C17…C24 dahil), uygulama 115 test (113 geçti, 2 atlandı).

### Yayın paketleri (depo içinde)
- `dagitim/v7.5.1/borsam-v7.5.1-kaynak.zip`
- `dagitim/v7.5.1/borsam-worker-7.5.1.zip`
- `dagitim/v7.5.1/SHA256SUMS.txt`

### Google Drive (aynı sürüm)
- APK: https://drive.google.com/file/d/1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8/view
- Kaynak zip: https://drive.google.com/file/d/1cIazpxjrntxjWqJh44iHnkKdS9KS68kT/view
- Worker zip: https://drive.google.com/file/d/1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2/view
- Klasör: https://drive.google.com/drive/folders/1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR- `dagitim/v7.5.1/borsam-v14.apk`
