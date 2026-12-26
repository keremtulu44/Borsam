// Borsam MCP Worker & Android App sürüm / şema / derleme meta verisi (P3).
export const APP_VERSION = '7.5.0';
export const WORKER_VERSION = '7.5.0';
export const APP_BUILD = 13;
export const SCHEMA_VERSION = '2026-12-25.v5';
export const MIN_COMPAT_APP_VERSION = '7.0';

export const RELEASE_NOTES = {
  v75p0: 'Ajan Sözleşmesi: her araçta MCP annotations (readOnly/destructive/idempotent/openWorld), title ve outputSchema; her tools/call sonucu structuredContent ile aynı zarfı taşır.',
  v75p1: 'Gereksiz iş ve manipülasyon engeli: aynı araç+girdi dedupe (okuma 2 sn / telefon komutu 8 sn), aynı hatalı çağrıda agent_loop_detected + stopRepeat, dakikalık bütçe (okuma 180 / telefon 45 / tarama 24 birim) ve meta.budget.',
  v75p2: 'Şeffaflık: meta.transparency (sayı kaynağı, adviceGiven:false, disclaimer, evidence), get_data_health (reliability + caveats + analyzable), get_session_digest (denetim izi + suggestions), /contract.json ve borsam://contract.',
  v75p3: 'Hata taksonomisi: errorInfo{code, retryable, retryAfterMs, stopRepeat, guidance}; retryable:false olan çağrı kör tekrar edilmez. Uygulamada Ajan Konsolu (bağlantı, RTT, izin, çağrı günlüğü, doğrulama) ve koyu tema kontrast/dokunma erişilebilirlik düzeltmeleri.',
  p0: 'Ekran koordinatlı (bar→x, price→y) vektörel diyagonal çizim katmanı (line, arrow, channel, fib, scenario, path, note) ve aynı kare piksel/nesne doğrulaması (verified:true|false, phoneRenderConfirmed yalnız verified:true iken).',
  p1: 'draw_layer("plan") uzun/kısa örnek senaryo çizimi + görünür alan kırpması + no_pattern; B1 bulut-telefon birebir zoneSet (zoneId); kapalı BIST seansında sahte stale giderildi + ageMs eklendi.',
  p2: 'Aktif timeframe barsAvailable doğrulaması ve yanıt alanı; eksik channel için needs_from_to_through + hint + örnek payload.',
  p3: 'Ayrı version, workerVersion, appVersion, build, schemaVersion, changelog, releaseNotes alanları /health, initialize, get_market_status, get_phone_status ve /openapi.json uçlarında.',
  audit: 'Android gradle.properties + wrapper geri yüklendi, open_asset TF bar bekleme, MCP imleç animasyonu iptali, barSpanMs hafta sonu düzeltmesi, e.message koruması, PhoneRelay ping->pong RTT/saat sapması takibi.',
};

export const CHANGELOG = [
  {
    version: '7.5.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: 'Ajan Sözleşmesi: güçlü ajanlar için kanıtlı sayı, tekrarsız iş, kör döngü koruması, dakikalık bütçe ve tam denetim izi; uygulamada Ajan Konsolu + görsel erişilebilirlik düzeltmeleri.',
    changes: [
      'AGENT-C1: tools/list her araçta title + annotations {readOnlyHint, destructiveHint, idempotentHint, openWorldHint} + outputSchema döner (MCP 2025-06-18).',
      'AGENT-C2: tools/call sonucu structuredContent içinde metin zarfının AYNISI döner; meta.tool, meta.requestId, meta.tookMs, meta.contractVersion eklenir. İstemci metin ayrıştırmak zorunda kalmaz.',
      'AGENT-C3: Aynı araç+girdi 2 sn içinde tekrar çağrılırsa yeniden çalıştırılmaz; meta.deduplicated:true + dedupeReason + cacheAgeMs ile önceki sonuç döner. Canlı durum araçları (get_market_status, get_phone_status, get_session_digest, get_agent_contract) hiçbir zaman dedupe edilmez.',
      'AGENT-C4: Telefon komutları (draw_layer, draw_custom_sketch, clear/delete/undo, open_asset, alarms) 8 sn cooldown ile korunur; aynı komut telefona ikinci kez gönderilmez (mutation_cooldown).',
      'AGENT-C5: Aynı araç+girdi 3 kez üst üste hata verirse agent_loop_detected + stopRepeat:true döner ve komut telefona gitmez; guidance argümanın nasıl düzeltileceğini söyler.',
      'AGENT-C6: Dakikalık maliyet bütçesi (okuma 180, telefon 45, tarama 24 birim); aşılırsa budget_exceeded + errorInfo.retryAfterMs. Her yanıt meta.budget ile kalan bütçeyi gösterir.',
      'AGENT-C7: Yeni araç get_data_health: bar sayısı, sentetik/yer tutucu bar, hacim doluluğu, bar boşlukları, kaynak (yahoo/phone/cache), tazelik, reliability{score,level,caveats}, analyzable ve verdict. Veri yetersizse level low ve analyzable false.',
      'AGENT-C8: Yeni araç get_session_digest: araç bazında çağrı sayısı, hatalar, çizim/doğrulama, bütçe, guardrail olayları ve suggestions[] — ajanın ne yaptığının denetim izi.',
      'AGENT-C9: Yeni araç get_agent_contract + herkese açık GET /contract.json + borsam://contract resource: araç maliyetleri, bütçe, dedupe/döngü eşikleri, iş akışı, yasaklar ve hata kodları tablosu.',
      'AGENT-C10: /health agent bloğu (contractVersion, tools, bütçeler, contractUrl); /mcp yanıtları Mcp-Session-Id ve MCP-Protocol-Version başlıkları taşır; oturum anahtarı token hash değerinden üretilir (ham token saklanmaz).',
      'AGENT-C11: meta.transparency her yanıtta {numbersFrom:"tool_output", adviceGiven:false, disclaimer, delayed, dataQuality, scoringProfile, evidence{tool,symbol,timeframe,asOf,barsUsed}} taşır; araçlar yatırım yönlendirmesi ya da kazanç garantisi üretmez (test kapısı).',
      'GUI-01: Uygulamada Ajan Konsolu: bağlantı durumu, RTT/saat sapması, izin profili, araç çağrı günlüğü (süre + doğrulama), guardrail olayları ve oturum özeti. MCP Köprüsü ayarlarından açılır.',
      'GUI-02: Koyu temada --mute kontrastı WCAG AA üstüne çıkarıldı (#8a93a6), 9.5px rozet yazıları büyütüldü, uzun MCP günlük satırları taşmaz (ellipsis), odak halkası grafik ekranını da kapsar, safe-area yatay/dikey payları ve prefers-reduced-motion desteği eklendi.',
      'GUI-04 (güven kalibrasyonu): verified artık yalnızca "nesne ekrana çizildi" demektir; her yanıt meta.claim {kind, authority, canSay, cannotSay, verifiedMeans, scopeIsolated} taşır. Çizim/ekran görüntüsü yanıtlarına meta.evidence {authority:presentation_only, means, notMeans, scope, frameHash} eklenir.',
      'GUI-05 (yeni kanıt kuralı): aynı kare ikinci kez alınırsa meta.evidence.redundant:true + newEvidence:false + redundant_frame uyarısı; önbellekten gelen tekrar da aynı denetimden geçer.',
      'GUI-06 (S6 zaman dilimi izolasyonu): çizimler sembol + zaman dilimine özeldir; uygulama deposu sembol#TF anahtarıyla ayrılır (restoreScope), TF değişince önceki TF kaydedilip yenisi yüklenir; worker tarafında meta.evidence.scope, evidence.tfScope, get_session_digest.drawingsByTf, frameSeen/analysisSeen TF bazında tutulur.',
      'GUI-07 (analiz önkoşulu): analiz yapılmadan çizim yapılırsa analysis_before_draw uyarısı + suggestedNext (get_support_resistance) döner; çizim engellenmez, yönlendirilir.',
      'GUI-08 (analiz atıf kuralı): analiz yanıtları meta.claim.citation {symbol, timeframe, asOf} + mustCite taşır; cannotSay fiyatın geleceği/kazanç teminatı/kesinlik/alım-satım yönlendirmesi/çizimden türetilmiş sayı içerir. asOf yoksa uncited:true + missing_asof uyarısı (zamansız sayı aktarılamaz).',
      'SKILL-01: GET /skill.md tek istekte skill paketi verir (ne zaman kullanılır, güven protokolü S1–S6, 3 tarif, 29 araç grubu, limitler, çıktı sözleşmesi); sözleşmeyle aynı protokol sürümünü taşır. CONTRACT_VERSION 2026-12-25.a2.',
      'TEST: kök npm test 75 test (AGENT-C1…C11 dahil), uygulama npm test 111 test hedefi.',
    ],
  },
  {
    version: '7.4.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: 'Sertleştirme: sessiz varsayılana düşme bitti (timeframe/universe/preset), çizim doğrulaması piksel tabanlı, sayaçlar ve etiketler yeniden tanımlandı, tarama şeffaflaştı.',
    changes: [
      'P0 BOR-01: Geçersiz timeframe ok:false + reason:invalid_enum + code:invalid_timeframe + allowed listesi döner; 15m/1h/4h/1d/15dk/1sa kısa yazımları kanonik değere normalize edilir, yanıtta timeframe + timeframeRequested.',
      'P0 BOR-02: Geçersiz universe sessizce bist30a düşmez; allowed:["bist30","bist50"] ile açık hata döner.',
      'P0 BOR-03/BOR-31: preset ve filtreler sıkı doğrulanır; taşan değerler filter_out_of_range uyarısıyla kelepçelenir ve uygulanan değer filtersApplied içinde görünür.',
      'P1 BOR-05: lastBarClosedAt artık gelecekte değil; günlük BIST barı 18:10 TR seans kapanışıyla kapanır (time+24s yok). Kestirim barCloseEstimated, gelecek kapanış barCloseInFuture + live_bar_close_in_future uyarısıyla işaretlenir.',
      'P1 BOR-04/BOR-06/BOR-38: Çizim doğrulaması gerçek piksel üzerinden (ekran dışı Canvas2D) yapılır; level çizgisi tam genişlik + sağ eksende fiyat pilli, bölgeler %22 dolgu + üst/alt ince çizgi ile çizilir. Rozet zemini %92 opak, metin rengi WCAG AA kontrastına göre otomatik seçilir.',
      'P1 BOR-07: drawn ve drawnNow (bu çağrıda çizilen) ile canvasObjects (tuvalde duran toplam nesne) ayrı sayaçlardır; draw_layer ve draw_custom_sketch yanıtlarında birlikte döner.',
      'P1 BOR-08/BOR-41: span alanı viewport|visible|candles|bar sayısı olarak doğrulanır (geçersizse invalid_span); aynı bar ve fiyata düşen noktalar degenerate_geometry ile sessizce çizildi sayılmaz.',
      'P1 BOR-09: labelAnchor yalnız axis|inside|auto (geçersizse invalid_label_anchor + allowed); etiketler 40 karakterle sınırlıdır.',
      'P1 BOR-10/BOR-40: maxLines 1..3 aralığına kelepçelenir; note için label zorunludur ve boş etiket anlamsız Not yazısı üretmez.',
      'P1 BOR-24: çizim ve kare yanıtlarında barIndexBase:phone, barsAvailableMeaning, firstBarTime/lastBarTime döner; bulut serisi barIndexBase:cloud ile ayrılır.',
      'P1 BOR-26: capture_chart_image metası viewport {firstBarTime,lastBarTime,firstBarIndex,lastBarIndex,barsVisible,minPrice,maxPrice,barIndexBase} ve ageThresholdMs taşır; pan/zoom kayması ölçülebilir.',
      'P1 BOR-37: senaryo kutusunda hedef/giriş/stop etiketleri sol hizalı ve dikey kaydırmalı yerleştirilir; kâr/zarar bölgeleri TradingView tarzında doldurulur.',
      'P1 BOR-27/BOR-28/BOR-29/BOR-30/BOR-35: tarama presetleri gerçek filtre olarak çalışır (gainers/losers), presetConfig eşikleri yanıtta açıktır, skor modeli scoreBreakdown{baseline,parts,penalty,cap,raw}+capReason ile şeffaflaşır, eşit skorlar tieGroup ile döner, scan_bist timeframe alır.',
      'P1 BOR-32/BOR-33: islemSenaryosu yon + invalidation + riskOdulHedef alanlarını taşır; bölge genişliği ≤1,2×ATR ile sınırlanır, aşarsa lowConfidenceZone + originalLow/originalHigh döner.',
      'P2 BOR-13/BOR-14/BOR-15/BOR-16/BOR-18/BOR-19/BOR-20/BOR-22/BOR-25/BOR-34: barsAvailable anlamları (seriesLength/returned/loadedBars) ayrıldı, zoneId zaman dilimi öneki taşır, tek scoringProfile kimliği (full-v2 + legacyProfile), barTimestampConvention, price SAYI kalır + priceInfo{live,lastClosedBar}, trend bandı minimum eşiği, seans/dilim duyarlı staleReason, matched+returned sayıları.',
      'P2 BOR-12/BOR-23: llms.txt/llms-full.txt her çizim türü için çalışan örnek, tarama satır şeması, barsAvailable anlam sözlüğü, skor modeli + cap, preset eşikleri ve zaman tabanlı koordinat tavsiyesi ile güncellendi.',
      'P2 DRAW-01: çizim araçları @napi-rs/canvas ile GERÇEK tuvale çizilip piksel/kontrast ölçümüyle doğrulanır (her tür için PNG artefaktı üretilir).',
    ],
  },
  {
    version: '7.3.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: 'Çizim katmanı tek motora indirildi; yıkıcı olmayan çizim yaşam döngüsü, sıkı doğrulama ve tutarlı quote/candle sözleşmesi.',
    changes: [
      'P0: Çift renderer kaldırıldı (görünür #borsam-vector-canvas → ekran dışı doğrulama tuvali). 1 öğe = 1 Vela nesnesi + native etiket; drawn == items.length; pan/zoom kayması ve +230px etiket ofseti bitti.',
      'P0: time tabanlı zone artık verilen GERÇEK iki fiyatı kullanır (335,75–337,25 isteği 335,57–335,93 çizmiyordu); low/high alanları da desteklenir.',
      'P0: bar koordinatı canlandı — ham bar indeksi ve son bardan göreli barsBack/barsForward çalışır; out_of_range hatası barsAvailable + validRange döner.',
      'P0: get_quote artık get_candles ile aynı seriden okur (canlı günlük bar dahil), asOf = son bar zamanı, lastBarClosedAt ayrı alan.',
      'P1: ok = (rendered > 0); "hepsi doğrulandı" ayrı verified alanı. {ok:false, drawn:8} çelişkisi bitti.',
      'P1: Yıkıcı olmayan çizim: draw_custom_sketch varsayılan append:true, öğe id leri döner; yeni list_drawings / delete_drawings / undo_drawing; clear_drawings(ids) seçmeli.',
      'P1: destek katmanı örtüşen bölgeleri tek banda birleştirir (E2); anlamsız "Not" etiketleri kaldırıldı.',
      'P2: labelPosition yalnız start|mid|end, geçersiz değer allowed listesiyle reddedilir ve Vela place ile gerçek görsel etki yapar.',
      'P2: open_asset(15) sonrası get_phone_status canlı timeframe döner; geçiş hedefi requestedTimeframe, süre boyunca timeframeSwitching:true.',
      'P2: get_scorecard total + components alanlarını dolu döner; her MCP yanıtında workerVersion/appVersion/schemaVersion.',
    ],
  },
  {
    version: '7.2.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: '2. tur dış doğrulama P0–P3 ve tam kod tabanı denetimi düzeltmeleri.',
    changes: [
      'P0: Ekran koordinatlı (bar→x, price→y) vektörel diyagonal çizim katmanı (line, arrow, channel, fib, scenario, path, note) ve aynı kare piksel/nesne doğrulaması (verified:true|false, phoneRenderConfirmed yalnız verified:true iken).',
      'P0: note türü sessiz render_failed hatası giderildi; arrow için arrowRight:true ve zIndex mum üstü (10000) zorunlu kılındı.',
      'P1: draw_layer("plan") uzun/kısa örnek senaryo çizimi, görünür alan kırpması ve Türkçe no_pattern tespiti düzeltildi.',
      'P1: B1 draw_layer("destek") bulut get_full_analysis.supportResistance ile birebir aynı zoneSet verisini çizer ve zones:[{side,low,high,touches,zoneId}] döner; timeframe desteği eklendi.',
      'P1: Kapalı seans (BIST kapalı / hafta sonu) için stale yanlış pozitifi giderildi; ageMs eklendi; barSpanMs medyan aralığı kullanılır.',
      'P2: draw_custom_sketch için aktif timeframe barsAvailable şema/yanıt alanlarına eklendi; channel eksik nokta hatası needs_from_to_through + örnek payload döner.',
      'P3: Ayrı version, appVersion, schemaVersion, build, changelog alanları /health, initialize, get_phone_status ve /openapi.json uçlarına eklendi.',
    ],
  },
  {
    version: '7.1.0',
    build: 9,
    schemaVersion: '2026-12-24.v1',
    date: '2026-12-24',
    summary: '1. tur dış doğrulama A1–E4 tutarlılık ve regresyon kapısı.',
    changes: [
      'Tek zoneSet ve 220 mum serisi, skor clamp/penalty, yer tutucu bar temizliği, ortak meta zarfı, temiz görünüm (clean) katmanı.',
    ],
  },
];

export function versionInfo(extra = {}) {
  return {
    version: WORKER_VERSION,
    workerVersion: WORKER_VERSION,
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    build: APP_BUILD,
    minCompatAppVersion: MIN_COMPAT_APP_VERSION,
    changelog: CHANGELOG,
    releaseNotes: RELEASE_NOTES,
    ...extra,
  };
}
