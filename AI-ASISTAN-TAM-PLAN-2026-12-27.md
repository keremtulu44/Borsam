# Borsam AI Asistan — Tam Uygulama ve UX Planı

**Tarih:** 27 Aralık 2026  
**Durum:** Plan, görsel wireframe ve Revizyon 3 dosya/bağımlılık uygulama sırası. Bu belgede uygulama kodu değiştirilmedi.  
**İlgili araştırma:** `VELA-LUXALGO-ARASTIRMASI-2026-12-27.md`

## 1. Planın hedefi

Borsam’daki mevcut sohbet panelini ve Vela grafik altyapısını koruyarak AI API’yi şu özelliklere sahip bir asistana dönüştürmek:

- Hisse/varlık seçme ve tarama,
- İzleme listesi yönetme,
- Alarm önerme ve geçmiş koşulu gösterme,
- İndikatör/Pine önerme ve çalıştırma,
- Grafik çizimi ve stil düzenleme,
- Tüm AI kaynaklı kalıcı değişikliklerde **önizleme + kullanıcı onayı**,
- MCP ve uygulama içi AI için aynı onay, animasyon ve doğrulama dili.

### Değişmeyecekler / bilinçli sınırlar

- Mevcut sohbet paneli kaldırılmaz.
- Vela kaldırılmaz veya sıfırdan renderer yazılmaz.
- Manuel kullanıcı çizimi, kullanıcı kendi başlattığı sürece doğrudan kullanılabilir; onay zorunluluğu özellikle **AI/MCP kaynaklı** kalıcı değişiklikler içindir.
- Veri kaynağı bu planda tek bir servise zorlanmaz; mevcut Worker → TV → Yahoo → cache zinciri korunur.
- Arka planda çalışan push/alarm olduğu iddia edilmez; gerçek backend durumu gösterilir.
- Yatırım tavsiyesi veya kesin al/sat vaadi verilmez; kapalı mum, gecikme ve veri kaynağı notları gösterilir.

## 2. Görsel wireframe

### 2.1 AI ana ekranı

Mevcut üç sekme (`Ana`, ortadaki `AI`, `Piyasalar`) korunur. AI ekranına ikinci bir araç alt menüsü eklenir; mevcut sohbet log’u ve komut dock’u yerinde kalır.

```text
┌──────────────────────────────────────────────┐
│ Borsam  ● BIST                 ☾  🔔  ⚙     │
├──────────────────────────────────────────────┤
│ [THYAO ▾]  Yerel mod          [Grafik] [⋯]  │
│                                                  │
│ [Analiz] [Tarama] [İzleme] [Alarm] [Çizim] [Tema] │  ← yeni alt menü
│                                                  │
│  Sohbet / AI kartları                            │
│  ┌────────────────────────────────────────┐    │
│  │ ✦ AI önerisi · THYAO · 1G             │    │
│  │ 3 nesne • kapalı mumlar • ~15 dk veri  │    │
│  │ [önizleme thumbnail]                   │    │
│  │ Destek + Trend + Senaryo               │    │
│  │ [Vazgeç]       [Animasyonla uygula]    │    │
│  └────────────────────────────────────────┘    │
│                                                  │
│  [Çiz] [İndikatör] [Görsel]  Sor veya çizdir…  [→] │
├──────────────────────────────────────────────┤
│       Ana       ( AI orb )       Piyasalar     │  ← mevcut bnav
└──────────────────────────────────────────────┘
```

Küçük ekranda alt menü yatay kaydırılabilir veya **“Daha fazla”** bottom sheet’ine girer; ana gezinme çubuğu ezilmez.

### 2.2 Grafik + asistan ekranı

```text
┌──────────────────────────────────────────────┐
│ ←  THYAO  132,40  +1,2%       ☆  🔔  ⚙      │
│ 5d  15d  1S  4S  1G  1H       ✎  ↶          │  ← mbar
├──────────────────────────────────────────────┤
│                                              │
│                 VELA GRAFIĞI                  │
│   mumlar + kullanıcı/AI nesneleri             │
│   [hayalet önizleme]                          │
│                                              │
│  ┌──────── AI önerisi ────────────────┐      │
│  │ Taslak · onay bekleniyor           │      │
│  │ [Vazgeç] [Animasyonla uygula]      │      │
│  └────────────────────────────────────┘      │
│  ┌──────── Asistan / sohbet paneli ────────┐ │  ← korunuyor
│  │ AI: “3 nesneyi önizledim; onaylar mısın?”│ │
│  └─────────────────────────────────────────┘ │
├──────────────────────────────────────────────┤
│ [Çiz] [İndikatör] [Görsel]  Sor veya çizdir… [→] │
└──────────────────────────────────────────────┘
```

Grafik açıldığında sohbet bir drawer olarak açılabilir; AI ekranındaki sohbetle aynı history ve aynı aksiyon kartlarını kullanır.

### 2.3 AI aksiyon kartı

```text
┌──────────────────────────────────────────────┐
│ ✦ ÖNERİ  #pr_1842          THYAO · 1G       │
│ Durum: TASLAK / ONAY BEKLİYOR               │
│                                              │
│ Amaç: Mevcut yapıyı 3 nesneyle göster        │
│ Kanıt: kapalı mumlar · asOf · veri gecikmesi │
│                                              │
│ ✓ Destek bölgesi       +1 nesne              │
│ ✓ Düşen trend          +1 nesne              │
│ ✓ Olası senaryo        +1 nesne              │
│ ! Kullanıcı nesneleri değiştirilmeyecek      │
│                                              │
│ [Önizlemeyi göster]  [Vazgeç]  [Uygula →]   │
└──────────────────────────────────────────────┘
```

Uygulama sırasında kartın durumu değişir:

```text
TASLAK → ONAY BEKLİYOR → UYGULANIYOR → TAMAMLANDI
             │                 │
             └─ Vazgeç → REDDEDİLDİ (değişiklik yok)
             └─ Hata/iptal → GERİ ALINDI
```

### 2.4 Çizim araçları bottom sheet’i

```text
┌─ Çizim Araçları ──────────────────×─┐
│ [Ara araçlarda…]  ★ Favoriler       │
│                                      │
│ Klasik Teknik                        │
│ [Destek] [Trend] [Kanal] [Fibonacci] │
│                                      │
│ Akıllı Para (ICT)                    │
│ [Yapı] [Boşluk] [Order Block] [Likidite] │
│                                      │
│ Risk Yönetimi                        │
│ [Senaryo] [Risk/Ödül]                │
│                                      │
│ ✎ Elle çiz   ◉ Magnet   ⌫ Silgi   ↕ Ölç │
│ [Tümünü temizle — yalnızca onayla]   │
└──────────────────────────────────────┘
```

Manuel araçlar kullanıcı dokununca çalışır. AI’nın “şu sahneyi çiz” komutu ise ayrı bir **Öneri Kartı** açar.

### 2.5 Seçili nesne stil paneli

```text
┌─ Seçili nesne ─────────────────────×─┐
│ [Renk] [Kalınlık] [Çizgi] [Dolgu]   │
│ [Yazı] [Noktalar] [Zaman dilimleri]  │
│                                      │
│ Hazır stiller:                       │
│ [Destek] [Direnç] [Trend] [Senaryo]  │
│                                      │
│ [Kilit] [Kopyala] [Öne getir] [Sil]  │
└──────────────────────────────────────┘
```

### 2.6 Object tree

```text
┌─ Nesne Ağacı ─────────────────────×─┐
│ Nesne                 Sahip  Gör  Kilit │
│ Destek bölgesi        Kullanıcı  ●   ○  │
│ Düşen trend           AI        ●   ●  │
│ Senaryo               AI        ●   ○  │
│                                      │
│ [Gizle] [Grupla] [Ön/arka] [Sil]     │
└──────────────────────────────────────┘
```

Renk tek başına anlam taşımaz; sahiplik metin/rozet ve erişilebilir etiketle de gösterilir.

### 2.7 Ortak aksiyon akışı

```text
AI/MCP isteği
   │
   ├─ Salt okunur araç mı? ──→ doğrudan çalıştır
   │
   └─ Kalıcı değişiklik mi?
          │
          ├─ Doğrula: symbol/TF, kapalı bar, izin, limit
          ├─ Önizleme üret (kart + gerekirse hayalet grafik)
          ├─ Kullanıcı onayı bekle
          │       ├─ Red → hiçbir kalıcı değişiklik yok
          │       └─ Onay → tek atomik apply → doğrula → kalıcı kaydet
          └─ Hata/iptal/symbol-TF değişimi → rollback
```

## 3. Mevcut kodla kritik eşleşme

| Mevcut davranış | Planın yapacağı değişiklik |
|---|---|
| `submit()` içinde parse edilen AI aksiyonları doğrudan `perform()` çağırıyor | AI kaynaklı aksiyonları `ActionProposal` üzerinden preview/onay katmanına yönlendir. |
| `askAi()` içinde `executeActions` doğrudan `perform()` ile önce çiziyor | “Önce çiz, sonra özet” yerine **önizleme → onay → çizim → özet** sırasını kullan. |
| `showDraw()` manuel araçları doğrudan `perform()` çağırıyor | Manuel kullanıcı eylemini koru; AI’dan gelen aynı araçları ayrı proposal akışına bağla. |
| MCP mutating handler’ları doğrudan çalışıyor; `onCommand` değişiklikten sonra toast gösteriyor | MCP izin kontrolünden ayrı olarak **Uygulama onay kapısı** ekle; onay öncesi handler çalışmasın. |
| Uygulama arka plandayken MCP komutu `onCommand` atlanıyor | Mutating istekleri kuyruğa al; foreground’da preview/onay kartı göster. |
| `AutoDraw.runAnimated()` / `sketch()` kalıcı nesne üretiyor | Mevcut animasyon motorunu commit tarafında reuse et; preview için kalıcı state’e yazmayan geçici nesne/layer ve rollback ekle. |
| `auto.owned` tool bazlı AI nesnesi takibi yapıyor | Mevcut takibi koru; drawing ID → `{owner, proposalId}` app-side index ekle. |
| `bnav` üç sekme; grafik `mbar` + `dock` kullanıyor | Mevcut gezinmeyi koru; AI alt menüsü ve “Daha fazla” sheet ekle. |
| Yerel alarmlar uygulama açıkken değerlendiriliyor | AI alarm önerisini koşul + historical preview + onay kartıyla sun; backend/push durumunu doğru etiketle. |

**Önemli mimari karar:** MCP `readonly`, `chart_alert` veya `full` permission’ı kullanıcı onayı yerine geçmez. Permission kimlik/izin kontrolüdür; UI onayı ayrı bir katmandır.

## 4. Hedef mimari

```text
                 ┌──────────────────────┐
                 │ Mevcut sohbet paneli │
                 │ AI sekmesi / dock    │
                 └──────────┬───────────┘
                            │
                 ┌──────────▼───────────┐
                 │ AssistantActionService│
                 │ - intent → operations│
                 │ - schema/limit validation
                 │ - proposal state machine
                 └──────────┬───────────┘
                            │
              ┌─────────────┼──────────────┐
              │             │              │
     ┌────────▼──────┐ ┌────▼─────┐ ┌─────▼────────┐
     │ ActionCard UI │ │ Preview/ │ │ MCP approval │
     │ + chart card  │ │ commit/  │ │ gate + queue │
     │               │ │ rollback │ │              │
     └────────┬──────┘ └────┬─────┘ └─────┬────────┘
              └─────────────┴──────────────┘
                            │
                 ┌──────────▼───────────┐
                 │ Existing app backend │
                 │ perform / AutoDraw / │
                 │ alerts / watchlist / │
                 │ Pine / Vela drawings │
                 └──────────────────────┘
```

### Önerilen yeni modüller

| Önerilen dosya | Sorumluluk |
|---|---|
| `borsam/src/action-proposals.js` | Saf proposal state machine, schema, validation, status transitions; DOM yok. |
| `borsam/src/assistant-actions.js` | AI/MCP intent’lerini operation’lara çevirir; read-only/mutating ayrımı. |
| `borsam/src/drawing-preview.js` | Geçici preview, commit, cancel/rollback, symbol/TF invalidation. |
| `borsam/src/action-card.js` | Sohbet ve grafik için erişilebilir onay kartı. |
| `borsam/src/drawing-style.js` | Hızlı stil, named presets, object tree ve mobil bottom sheet. |
| `borsam/test/action-proposals.test.mjs` | State machine ve validation regresyonları. |
| `borsam/test/assistant-approval.test.mjs` | AI + MCP onay kapısı, rollback ve scope testleri. |
| `borsam/test/drawing-preview.test.mjs` | Preview/commit/cancel/animasyon ve kullanıcı nesnesi koruma testleri. |

Mevcut `main.js`, `draw.js`, `ai.js`, `orchestrator.js`, `alerts.js`, `scanner.js` ve Vela entegrasyonu korunur; yeni karmaşıklık mümkün olduğunca bu modüllere taşınır.

### Proposal asgari şeması

```js
{
  id: 'pr_...',
  kind: 'drawing' | 'scene' | 'watchlist' | 'alert' | 'indicator' | 'pine' | 'chart',
  source: 'chat' | 'mcp',
  symbol: 'BIST:THYAO',
  timeframe: '1D',
  status: 'draft',
  operations: [ /* doğrulanmış sınırlı işlemler */ ],
  evidence: {
    asOf: '...',
    bars: 'closed',
    source: '...',
    warnings: []
  },
  preview: { summary: '...', objects: [], thumbnail: null },
  owner: 'assistant',
  createdAt: 0,
  approvedAt: null,
  appliedAt: null,
  rollbackToken: null
}
```

### İzin matrisi

| Eylem | Kullanıcı onayı |
|---|---|
| Quote, candles, chart state, salt okunur scan | Gerekmez |
| Manuel kullanıcı çizimi/stil değişikliği | Kullanıcı kendi dokunduğu için doğrudan |
| AI çizim, sahne, clear/delete | Önizleme + onay |
| AI watchlist ekle/çıkar | Önizleme + onay |
| AI alarm oluştur/düzenle/sil | Koşul + historical preview + onay |
| AI indikatör ekle/kaldır | Önizleme + onay |
| AI Pine kodu çalıştırma | Kod + validation sonuçları + onay |
| AI symbol/timeframe/viewport değişikliği | Hedef ve uyarılarla onay |
| MCP mutating komut | Aynı uygulama onay kapısı; permission bypass yok |

## 5. Detaylı kullanıcı akışları

### 5.1 Sohbette çizim isteği

1. Kullanıcı “THYAO 1G için destek ve trend çiz” yazar.
2. AI/veriler kapalı bar ve symbol/TF kapsamını doğrular.
3. Sistem kalıcı değişiklik yapmadan 2–3 nesnelik proposal üretir.
4. Grafik hayalet önizleme, sohbet kartı özet gösterir.
5. Kullanıcı “Animasyonla uygula” der.
6. Aynı `AutoDraw`/Vela commit yolu çalışır; nesne ID’leri ve owner metadata kaydedilir.
7. Sonuçta `rendered` ve `verified` ayrı gösterilir; kısmi başarı sessizce “tamam” denmez.

### 5.2 MCP mutating komutu

1. MCP `draw_layer`, `clear_drawings`, `run_pine`, `manage_alerts` vb. isteği alır.
2. Uygulama read-only mi, mutating mi diye ayırır.
3. Mutating istekte handler hemen çalıştırılmaz; proposal kuyruğa alınır.
4. Uygulama foreground’da preview/onay gösterir; arka plandaysa foreground beklenir.
5. Onay sonrası aynı uygulama backend’i ve animasyonu kullanılır.
6. Reddedilirse MCP’ye “reddedildi” döndürülür; hiçbir handler çağrılmaz.

### 5.3 Manuel çizim

Kullanıcı `Çiz` → araç seçer → grafiğe kendi çizimini yapar. Bu kullanıcı eylemi AI proposal’u değildir. Manuel araç menüsünde “AI ile çiz” seçilirse 5.1 akışı devreye girer.

### 5.4 Tarama ve alarm

- Tarama sonucu kartında: `Grafikte aç`, `İzlemeye ekle`, `Alarm öner`, `Sahne çiz`.
- Alarm kartında: koşul, symbol/TF, kapalı-bar kuralı, historical preview, delivery/backend durumu.
- Geçmiş preview gelecekteki tetiklenmeyi garanti etmez; bu not kartta görünür.

### 5.5 Stil ve nesne yönetimi

- Seçili nesnede hızlı stil çubuğu; gear ile tam panel.
- Named styles ve tool defaults Vela API’siyle uyumlu kullanılır.
- Object tree’de gizle/kilit/grup/z-order; AI yalnızca onaylanmış ve owner’ına ait nesnelere müdahale eder.
- Bilinmeyen/legacy nesneler güvenli varsayılan olarak kullanıcı nesnesi sayılır.

## 6. Animasyon ve doğrulama standardı

| Aşama | Davranış |
|---|---|
| Preview | Kalıcı `draw.*` / `auto.*` state’ine yazılmaz; geçici IDs veya preview layer. |
| Cancel / Escape | Geçici nesneler kaldırılır; önceki grafik JSON ve state değişmez. |
| Approve | Tek commit; mevcut `AutoDraw` animasyonu ve Vela nesneleri kullanılır. |
| Duration | Mevcut kısa cursor/drag animasyonları korunur; toplam scene uzunluğu kontrol edilir. |
| Reduced motion | `prefers-reduced-motion` varsa animasyon atlanır veya kısaltılır. |
| Symbol/TF change | Preview iptal edilir; eski kapsamın nesneleri yeni grafiğe taşınmaz. |
| Abort/error | Rollback; yarım scene bırakılmaz. |
| Verification | Nesne sayısı, görünürlük ve piksel/nesne kontrolü ayrı raporlanır. |

## 7. Uygulama aşamaları

### Aşama 0 — Temel ve güvenlik envanteri

- AI/MCP direct mutation yollarını ve mevcut testleri inventarize et.
- Vela attribution/NOTICE ve `renderer.attribution` runtime kontrolünü yap.
- Pine AGPL/ticari lisans kararını ürün sahibi ile netleştir.
- Vela 0.11.7 yükseltmesini ayrı test/build işi olarak planla; MVP için zorunlu yapma.

**Çıktı:** Direct mutation listesi, lisans notu, sürüm kararı, test baseline’ı.

### Aşama 1 — Saf proposal motoru

- `action-proposals.js` ve validation/schema testlerini ekle.
- Status transitions, scope mismatch, duplicate proposal, cancel/rollback kurallarını sabitle.
- Mevcut backend’i değiştirmeden pure modül ile çalıştır.

**Çıktı:** Proposal üretilebilen ve test edilen bağımsız motor.

### Aşama 2 — AI onay kartı ve preview

- `assistant-actions.js`, `drawing-preview.js`, `action-card.js` entegrasyonu.
- `submit()` ve `askAi()` AI mutationlarını proposal akışına taşı.
- Offline/local AI yolunu da aynı kurala bağla.
- Preview cancel, approve, rollback ve scope değişimini test et.

**Çıktı:** AI kaynaklı kalıcı değişikliklerin onaysız yapılamaması.

### Aşama 3 — MCP onay kapısı

- Mutating MCP handler’larını proposal kuyruğuna al.
- Permission ile user consent’i ayır; hidden app queue ekle.
- MCP regression ve security testlerini genişlet.

**Çıktı:** MCP ve sohbet için aynı onay/animasyon deneyimi.

### Aşama 4 — Profesyonel çizim UX

- Hızlı stil, named presets, object tree, owner badges ve mobil bottom sheet.
- Ortak animasyon pipeline’ını MCP + sohbet için standartlaştır.
- Vela `drawings.groups`, `setToolDefaults`/`setToolTemplates` ve mevcut native araçları öncelikle kullan.

**Çıktı:** Manuel ve AI çiziminde daha profesyonel, tutarlı UX.

### Aşama 5 — Tarama, izleme ve alarm merkezi

- Tarama sonucu action cards ve alarm historical preview.
- Backend/push durumunu doğru göster; gerçek arka plan servisi olmadan garanti verme.
- İzleme/alarm state’ini mevcut user-state ile uyumlu tut.

**Çıktı:** AI’nın tarama → izleme → alarm → grafik akışı.

### Aşama 6 — Tema ve opsiyonel servisler

- `createTheme` ile hazır Borsam temaları.
- Hosted Quant/MCP veya farklı veri sağlayıcısı yalnızca kullanıcı/lisans/gizlilik kararı sonrası.
- Custom drawing tool gerekiyorsa sabit sürümde prototype; built-in tools + templates ilk tercih.

## 8. Test ve kabul kriterleri

### Birim testleri

- Proposal status geçişleri ve invalid operation reddi.
- Symbol/timeframe mismatch, stale preview, duplicate request.
- Cancel ve rollback’in önceki state’i birebir geri getirmesi.
- Read-only/mutating classification ve permission ayrımı.

### Entegrasyon testleri

- AI’nın `draft` durumunda drawing/watchlist/alert state’inde değişiklik olmamalı.
- MCP mutating handler onay olmadan çağrılmamalı; `full` permission da bypass sağlamamalı.
- Onay sonrası tam olarak planlanan işlem uygulanmalı.
- Kullanıcı çizimleri AI tarafından silinmemeli/değiştirilmemeli.
- Pine yalnızca kod ve validation onayı sonrası çalışmalı.

### Görsel / manuel testler

- Masaüstü ve dar mobil ekran; bottom sheet ve chat drawer.
- Preview → approve → animated draw → final state.
- Preview → cancel / Escape / symbol-TF change → hiçbir kalıcı fark.
- Reduced motion, keyboard focus, aria-live ve 44px dokunma hedefleri.
- Offline, gecikmeli veri ve kısmi render senaryoları.

### Regression

- Kök `npm test` ve `cd borsam && npm test` mevcut baseline ile karşılaştırılmalı.
- `cd borsam && npm run build` ve Capacitor dynamic-import uyarısı kontrol edilmeli.
- Yeni modüllerde DOM gerektirmeyen pure logic testleri öncelikli olmalı.

## 9. MVP kapsamı

İlk sürüm için önerilen minimum deneyim:

1. Proposal state machine ve validation.
2. Sohbet + grafik onay kartı.
3. Preview/cancel/rollback ve ortak animasyon.
4. MCP mutating approval gate + hidden queue.
5. Drawing owner metadata ve kullanıcı nesnesi koruması.
6. Temel hızlı stil presets ve object tree.

Tarama/alarm historical preview, tema stüdyosu, hosted Quant ve custom drawing araçları ikinci aşamaya bırakılabilir.

## 10. Açık kararlar ve güvenli varsayılanlar

| Karar | Planın güvenli varsayılanı |
|---|---|
| Veri kaynağı | Mevcut fallback zincirini koru; yeni servis kararı ayrı. |
| Vela sürümü | MVP için 0.11.5’i koru; 0.11.7 test sonrası değerlendir. |
| Pine lisansı | Ticari dağıtım öncesi AGPL/commercial kararını tamamla. |
| Custom drawing | Built-in tools + templates ile başla; prototype olmadan fork’a geçme. |
| Hosted Quant/MCP | Varsayılan olarak kullanma; kullanıcı/lisans/gizlilik onayı gerekir. |
| Arka plan alarmı | Gerçek backend/push yoksa yalnızca uygulama açıkken çalışan durum olarak göster. |

## 11. Definition of Done

- AI hiçbir kalıcı değişikliği kullanıcı onayı olmadan yapamaz.
- MCP mutating komutları aynı onay kapısından geçer.
- Preview iptalinde grafik ve state değişmez.
- Onay sonrası animasyon çalışır ve sonuç doğrulanır.
- Mevcut sohbet paneli ve Vela entegrasyonu bozulmaz.
- Manuel çizim araçları ve stil/object-tree menüsü mobilde kullanılabilir.
- Testler, build ve lisans/attribution kontrolleri tamamlanır.

## 12. Revizyon 2 — Ortak animasyon, manuel grafik UX ve P0/P1/P2 yol haritası

Bu revizyon, kullanıcının AI, MCP ve manuel çizimlerin aynı nesne/stil/animasyon katmanını kullanmasını; grafik içinde gelişmiş çizim ve stil araçları istemesini kapsar. Ayrıca lisans/attribution, onay mimarisi, Vela sürümü, tarama/alarm merkezi ve açık veri kaynağı kararını önceliklendirir.

> **Durum:** Bu bölüm bir tasarım ve uygulama planıdır. Bu turda kod, bağımlılık sürümü veya dağıtım ayarı değiştirilmemiştir. Mevcut sohbet paneli korunur; Vela rewrite ve zorunlu hosted veri sağlayıcısı geçişi yapılmaz.

### 12.1 Mevcut kodun ortak katmana ihtiyacı olan kısımları

| Mevcut durum | Risk | Planın çözümü |
|---|---|---|
| `AutoDraw.runAnimated()` ve `AutoDraw.sketch()` ayrı şekil/etiket animasyon kodları içeriyor | AI ve MCP farklı davranışlar görebilir; yeni stil alanı her ikisine ayrı eklenmek zorunda kalır | İki yöntemi aynı normalize edilmiş operation ve ortak `DrawingRuntime` pipeline’ına çevirmek |
| `DrawCursor` imleç/iz ve şekil büyütme davranışı sağlıyor; MCP çoğu zaman `instant:true` ile imleci atlıyor | Kaynak bazlı görsel tutarsızlık | İmleç ve animasyonu ortak motion policy’nin parçası yapmak; MCP için ayrı renderer yok |
| `perform()` AI ve MCP yollarından doğrudan kalıcı değişiklik yapabiliyor | Onay atlanabilir; `full` permission yanlışlıkla onay gibi düşünülebilir | AI/MCP’yi proposal gate’inden geçirmek; `perform()` yalnızca iç executor olarak kalmak |
| `keep()` çizim JSON’unu ve `auto.owned` metadata’sını kaydediyor | Preview veya yarım uygulama kalıcı state’e sızabilir | Preview’ı kalıcı store/history dışında tutmak; yalnızca doğrulanmış commit’te tek `keep()` |
| `calm` değeri açılışta okunuyor; CSS reduced-motion kuralı ayrıca var | Sistem ayarı değiştiğinde veya Vela animasyonu devreye girdiğinde tutarsızlık | Canlı `MotionPolicy` ve hem CSS hem Vela animasyon ayarını kapsayan tek politika |
| Nesneler çoğunlukla `zIndex: TOP_Z_INDEX` ile üstte | Kullanıcı katman sırasını yönetemez; indikatör/mum ilişkisi kontrolsüz | `zIndex` tabanlı style/object-tree kontrolleri ve renderer capability kontrolü |
| Etiketler çoğunlukla Vela native `text` alanına bağlanıyor | Ayrı text nesneleri ve animasyon tekrarı risk | Aynı drawing nesnesinin native etiketi; geometri sonrası ortak fade |
| MCP tek `reply` ile 17 sn içinde tamamlanmak zorunda | Kullanıcı onayı beklerken timeout ve relay pending kaybı | Mutating MCP için hemen `approval_required` yanıtı + ayrı status/result kanalı; güvenli fallback |

### 12.2 Tek çizim modeli ve stil katmanı

Vela’nın plain JSON drawing modeli, Borsam’ın kanonik modeli olmalıdır. Ekran dışı Canvas yalnızca mevcut doğrulama/piksel kontrolü için kullanılır; ikinci görünür renderer veya AI’ya özel çizim katmanı oluşturulmaz.

```js
// App-side canonical DrawingSpec; meta alanı Vela persist alanıyla karıştırılmaz.
{
  id: 'drawing_...',
  type: 'trendline',                 // Vela drawing type
  anchors: [{ time: 0, price: 100 }, { time: 1, price: 110 }],
  style: {
    lineColor: '#38bdf8',
    lineWidth: 2,
    lineStyle: 'solid',              // solid | dashed | dotted
    fillColor: '#38bdf8',
    fillOpacity: 0.18
  },
  text: {
    value: 'Destek',
    color: '#e2e8f0',
    size: 'normal',                  // Vela text size enum'u
    bold: false,
    italic: false,
    hAlign: 'center',
    vAlign: 'bottom',
    place: 'middle',
    side: 'above'
  },
  zIndex: 100,
  visible: true,
  locked: false,
  showOn: ['1D'],
  meta: {
    owner: 'ai',                     // user | ai | mcp
    source: 'chat',                  // manual | chat | mcp
    proposalId: 'pr_...',
    transactionId: 'tx_...'
  }
}
```

- Geometri tek kaynak: **time + price anchors**. Piksel koordinatları yalnızca render/animation sırasında türetilir.
- Etiketi ayrı `text` nesnesi yerine aynı drawing’in native `text` alanına bağlamak; pan/zoom ve rollback’de geometriyle birlikte davranmasını sağlar.
- `owner`, `source`, `proposalId` ve `transactionId` için Vela’nın desteklemediği alanlara güvenilmez; app-side drawing-ID index ve scope snapshot’ında saklanır.
- Bilinmeyen/legacy nesneler varsayılan olarak **kullanıcı nesnesi** sayılır. AI/MCP bu nesneleri onay olmadan değiştiremez veya silemez.

#### Stil alanlarının Vela capability’leriyle eşleştirilmesi

Yerel Vela 0.11.5 tip tanımlarında çizim stili, metin, z-order, ghost ve tool template APIs’leri bulunur; yine de hedef sürümde runtime capability probe yapılmalıdır.

| Kullanıcı kontrolü | Kanonik patch | Vela’ya aktarım / sınır |
|---|---|---|
| Renk | `style.lineColor`, `style.fillColor`, `text.color` | Vela style/text alanları; renk alfa channel’ı destekleniyorsa ayrıca normalize edilir |
| Çizgi kalınlığı | `style.lineWidth` | Pozitif sayı, araç tipinin desteklediği aralık ve makul üst sınır |
| Çizgi tipi | `style.lineStyle` | `solid`, `dashed`, `dotted`; araç desteklemiyorsa kapalı kontrol veya uyarı |
| Opaklık | `fillOpacity` / renk alfa değeri | Yerel modelde fill opaklığı vardır; genel çizgi opaklığı renderer desteklemiyorsa uydurulmaz, desteklenen alan gösterilir |
| Yazı boyutu/stili | `text.size`, `text.bold`, `text.italic` | Vela `DrawingText` alanları; ayrı font ailesi için destek probe’u |
| Yazı tipi | Tema `fontFamily`; gerekirse hedef sürümdeki per-drawing font alanı | Per-label `fontFamily` yerel `DrawingText` sözleşmesinde yok. “Yazı tipi” kontrolü önce tema/genel tipografi, destek varsa label font’u olarak ayrıştırılır |
| Etiket | `text.value`, `place`, `side`, hizalama | Aynı nesnenin native etiketi; boş note metni kabul edilmez |
| Katman sırası | `zIndex`, görünür/kilit durumu | `drawingDepth` varsa mum/indikatörle ortak stack; yoksa yalnızca drawing’ler arasında sıra ve açık uyarı |
| Hazır stil/şablon | Named style, tool default, tool template | Vela `setToolDefaults`, `setToolTemplates`, groups API’leriyle capability probe; uygulama tarafında versioned preset store |
| Tema | Chart theme + drawing presets | `ws.setTheme`, uygunsa Vela `createTheme`/`registerTheme`; iki kavram birbirine karıştırılmaz |

**Önemli:** Her kontrolün Vela’da karşılığı yoksa UI’da sessizce yok sayılmaz. Desteklenmeyen alan devre dışı bırakılır veya “bu renderer’da desteklenmiyor” mesajı gösterilir; uygulamanın kendi renderer’ını gizlice üretmez.

### 12.3 Ortak işlem, animasyon ve rollback pipeline’ı

Tüm kaynaklar aynı iç API’den geçer:

```text
AI chat / offline AI / AI menü aksiyonu
MCP cmd handler
Manuel tool / freehand / style / object-tree işlemi
                 │
                 ▼
        DrawingRuntime.execute({
          source, scope, operations,
          requiresApproval, motion, signal
        })
                 │
       ┌─────────▼──────────┐
       │ normalize + validate│
       │ permission + proposal gate (AI/MCP)│
       │ scope snapshot + per-scope mutex  │
       └─────────┬──────────┘
                 │
       ┌─────────▼──────────┐
       │ preview / approval │  ← AI/MCP; manuelde atlanır
       └─────────┬──────────┘
                 │
       ┌─────────▼──────────┐
       │ transaction create/│
       │ update + shared    │
       │ animation timeline │
       └─────────┬──────────┘
                 │
       ┌─────────▼──────────┐
       │ verify + one keep()│
       │ commit or rollback │
       └────────────────────┘
```

#### Proposal ve transaction durumları

```text
draft
  → awaiting_approval
  → approved
  → applying
  → applied
  → rolled_back | rejected | cancelled | expired
```

- **Draft/preview:** Hiçbir kalıcı drawing, watchlist, alert, indicator veya Pine değişikliği yapılmaz.
- **Approved:** Onay, proposal hash’ine, symbol/timeframe kapsamına ve son kullanma süresine bağlanır. Kapsam değişirse onay geçersizdir.
- **Applying:** Aynı transaction ID ile animasyon ve doğrulama yürütülür; paralel işlem per-scope mutex ile kuyruğa alınır.
- **Applied:** Yalnızca doğrulama sonrası `keep()` çalışır; preview/history girdisi kalmaz.
- **Rollback:** Hata, iptal, zaman aşımı veya kapsam değişiminde önceki drawing JSON’u, anchors/style/z-order/visible/locked durumu ve `auto.owned` metadata’sı geri yüklenir.

Vela tek bir batch/transaction API’si sağlamıyorsa “atomik” iddiası native batch olarak yapılmaz. Uygulama, **snapshot + compensating rollback + per-scope lock** ile tüm-or-nothing görünür sonuç sağlamalıdır. Kısmi başarı ancak açık bir `partial` raporuyla bildirilir; sessizce tam başarı denmez.

#### Ortak animasyon davranışı

| Nesne tipi | Normal hareket | Azaltılmış hareket |
|---|---|---|
| Çizgi, trend, arrow, Fibonacci, polyline | İmleç hedefe gider; anchors ease-out ile interpolate edilir; son anchors tam hedefe yazılır | İmleç/iz ve interpolasyon yok; final nesne tek karede |
| Box, zone, highlight | Kutunun anchors’ı genişler; fill opaklığı yumuşak belirir | Final box ve fill tek karede; yarım kutu kalmaz |
| Kanal | Önce ana çizgi, sonra kanal genişliği; etiket en sonda | Final kanal ve etiket birlikte |
| Note, etiket, callout | Geometri tamamlandıktan sonra kısa opacity/scale geçişi | Etiket geometriyle birlikte, animasyonsuz görünür |
| Silme, clear, undo | Snapshot alınır; isteğe bağlı kısa fade-out; tek undo adımı | Anında uygulama; state ve persistence aynı |
| Preview iptali | Ghost/önizleme kaldırılır; önceki state değişmez | Aynı cleanup; animasyon farkı yok |

- Başlangıç değerleri: çizgi 220–280 ms, bölge 260–340 ms, kanal 240–420 ms, etiket 120–180 ms. Toplam sahne süresi ve nesne stagger’ı için üst sınır belirlenir; bunlar kullanıcı ayarına veya motion policy’ye bağlanır.
- `requestAnimationFrame` tabanlı zamanlama, `AbortSignal`, epoch/transaction ID ve `cancelAnimationFrame` ile eski frame’lerin yeni işlemin state’ini yazması engellenir.
- `prefers-reduced-motion: reduce` canlı olarak dinlenir; kullanıcı ayrıca “Sistem / Azalt / Tam” tercihini değiştirebilirse bu da aynı policy’ye girer.
- Azaltılmış harekette yalnızca görsel geçiş atlanır; doğrulama, rollback ve persistence sözleşmesi değişmez.
- Vela’nın mevcut `animations.liveBar: 0` davranışı mum verisi için ayrı tutulur; drawing animasyonu ile live-bar easing karıştırılmaz.

#### Preview ve undo/redo kuralları

- Renderer `setExternalGhost`/`setExternalDrag` gibi kalıcı store dışı ghost API’lerini destekliyorsa preview aynı DrawingSpec/stil modeliyle gösterilir.
- Böyle bir API yoksa sahte kalıcı Vela nesnesi eklenmez; yalnızca read-only thumbnail/schematic + aksiyon kartı gösterilir. Onay sonrası ortak pipeline çalışır.
- Preview history/undo kaydına girmez. Commit, kullanıcı için tek undo adımıdır; Vela `undo()` ile uygulama-side transaction log’u uyumlu tutulur.
- Symbol/timeframe değişimi, uygulamanın arka plana geçmesi veya yeni bir işlem başlaması eski preview/transaction’ı iptal eder; eski kapsamın nesneleri yeni grafiğe taşınmaz.

### 12.4 Grafik içinde manuel toolbar ve stil menüsü

Mevcut `mbar`, `dock` ve `#sheet` altyapısı korunur. Grafikte çift toolbar yerine tek sahiplik kuralı uygulanır:

```text
┌─ THYAO · 1G ────────────────────────────────×─┐
│ [Ara]  [Seç] [Çiz] [Silgi] [Ölç] [Nesneler]  │
├───────────────────────────────────────────────┤
│ Araçlar       Stil          Nesne Ağacı       │  ← sekme
│                                               │
│ Renk       [■] [■] [■] [■]  + özel renk      │
│ Kalınlık   ─────●────  2 px                  │
│ Çizgi      [Düz] [Kesik] [Nokta]             │
│ Opaklık    ────●─────  %20                   │
│ Etiket     [Metin] [Boyut] [Kalın] [Yatık]   │
│ Katman     [Arkaya] [Öne] [Üst/Alt]          │
│                                               │
│ Hazır stiller: [Destek] [Direnç] [Senaryo]   │
│ Şablonlar:   [Trend şablonu ▾] [Kaydet]      │
│                                               │
│ [Vazgeç]                         [Uygula ✓]  │
└───────────────────────────────────────────────┘
```

Dar ekranda bu panel bottom sheet’e dönüşür; sekme çubuğu yatay kaydırılabilir. Dokunma hedefleri en az yaklaşık 44 px, safe-area payları ve klavye açıkken grafik input’unun korunması korunur.

#### Etkileşim kuralları

1. **Araç seçimi:** Kullanıcı araç seçer; manuel placement/freehand aynı DrawingRuntime’a bağlanır. AI menüsünden gelen “özel çiz” komutu ayrı proposal oluşturur.
2. **Seçim:** Nesneye dokununca hızlı stil çubuğu açılır; multi-select ve object tree ile grup işlem yapılabilir.
3. **Canlı önizleme:** Slider/input değişiklikleri requestAnimationFrame/debounce ile ghost veya geçici draft nesneye yansır. Her input olayında kalıcı history/persistence yazılmaz.
4. **Uygula:** Tek transaction ve tek undo adımı oluşturur; stil değişikliği AI/MCP kaynaklıysa aynı onay kartından geçer.
5. **Vazgeç/Escape:** Önceki anchors, stil, etiket, z-order, görünürlük ve kilit durumu geri yüklenir.
6. **Native toolbar:** Vela’nın kendi toolbar’ı doğrudan store’a yazıyorsa Borsam bottom sheet’i ile aynı nesne üzerinde iki sahiplik oluşur. P1’de native intents adapter’ı ile ortak pipeline’a bağlanmalı; bağlanamıyorsa native toolbar devre dışı bırakılarak tek sahiplik sağlanmalı. Bu, P1’in kabul kriteridir.

#### Object tree

```text
Nesne                 Sahip   Gör  Kilit  Grup / Sıra
─────────────────────────────────────────────────────
Destek bölgesi        Kullanıcı  ●   ○   teknik / 20
Düşen trend           AI         ●   ●   AI sahne / 30
Olası senaryo         MCP        ○   ○   AI sahne / 40
```

- Sahiplik renk yerine metin/rozet ve erişilebilir etiketle gösterilir.
- Gizle, kilitle, grupla, multi-select, z-order ve silme işlemleri ortak transaction’dan geçer.
- AI/MCP yalnızca kendi sahip olduğu ve onaylanmış nesnelere dokunabilir; kullanıcı/legacy nesneleri güvenli varsayılanla korunur.
- Kilitli nesne ancak açık kullanıcı işlemi ile kilidi açıldıktan sonra değiştirilebilir.

### 12.5 P0 — Onay mimarisi ve MCP protokolü

AI için serbest değişiklik kapalı varsayılandır. `readonly`, `chart_alert` ve `full` MCP permission’ları kimlik/izin kontrolüdür; kullanıcı onayı ayrı bir katmandır.

#### Ortak giriş noktaları

- `submit()` ve `askAi()` içindeki `executeActions` / `result.actions` / offline AI yolları proposal gate’inden geçer.
- `showDraw()` içindeki “Yapay zekâ özel çizsin” ve benzeri AI aksiyonları aynı proposal akışını kullanır.
- MCP `draw_layer`, `draw_custom_sketch`, `clear_drawings`, `delete_drawings`, `undo_drawing`, `open_asset`, `manage_alerts`, `toggle_watchlist`, `run_pine`, `manage_indicators`, `manage_replay`, `set_viewport` gibi mutating istekleri handler’ı çalıştırmadan önce proposal oluşturur.
- Manuel kullanıcı çizimi/stil/object-tree işlemi kendi açık eylemi olduğu için proposal gate’ini atlar; yine de ortak DrawingRuntime, animasyon ve rollback’ten geçer.
- Pine için mevcut “Grafiğe ekle” düğmesi korunabilir; ancak kod, validation sonucu ve çalışan/eklenen script aynı proposal scope’una bağlanır.

#### MCP zaman aşımı sorunu

Mevcut `McpBridgeClient.handleMessage()` her komutu 17 sn içinde tek `reply` ile tamamlamaya çalışır. Mevcut relay de ilk reply’yi aldığında pending komutu kapatır. Bu nedenle kullanıcı onayını beklemek için mevcut reply’yi 17 sn’nin ötesine bırakmak güvenli değildir.

Hedef protokol:

```js
// Mutating cmd için hemen dönen yanıt; handler mutation yapmaz.
{
  ok: true,
  result: {
    status: 'approval_required',
    proposalId: 'pr_...',
    expiresAt: '...',
    summary: 'THYAO · 1D · 3 çizim nesnesi',
    commandId: 'r_...'
  }
}
```

- Onay/reddetme sonucu ayrı bir **proposal status/result kanalı** ile iletilir: read-only status polling veya yeni correlated event. Sunucunun mevcut tek-reply modeliyle uyumlu değilse bu protokol değişikliği ayrı bir P0 işidir.
- Uygulama arka plandayken istek kuyruğa alınır; foreground’da onay kartı açılır. Onay sonrası aynı idempotent command bir kez uygulanır.
- Süre dolması, socket kapanması veya kapsam değişimi durumunda proposal `expired`/`cancelled` olur ve mutation yapılmaz.
- Sunucu async result kanalı veremiyorsa mutating MCP komutu **açıkça reddedilir** (`approval_unsupported`); eski davranışa geri dönüp onaysız mutation yapılmaz.

### 12.6 P0 — Lisans ve görünür attribution kontrolü

Yerel paket kanıtı ve release gate’i:

| Kontrol | Mevcut kanıt / gereklilik | Yapılacak |
|---|---|---|
| Vela çekirdeği | Yerel `@luxalgo/vela` 0.11.5, `Apache-2.0`; NOTICE içeriyor | Dağıtım paketinde LICENSE ve NOTICE’in okunabilir biçimde bulunmasını doğrula |
| Görünür attribution | NOTICE: Vela render eden her sayfa/ekranda görünür Vela attribution gerekir; built-in mark varsayılan | Web, mobil WebView/APK, tema ve capture/share ekranlarında gerçek DOM + screenshot kontrolü |
| `watermark: false` | Symbol watermark tercihidir; Vela attribution mark’ını kapatmaz | `renderer.attribution` ve görünür mark/link runtime’da ayrıca doğrula; attribution’u kapatmadan önce aynı ekranda “Vela” adı + proje linki göster |
| PineTS / pinets | `@luxalgo/vela-pinets` 0.3.7 ve `pinets` 0.13.2 paket metadata’larında `AGPL-3.0-only` | Ürün/legal kararı: AGPL uyumu, ayrı commercial lisans veya Pine kullanımının kaldırılması/değiştirilmesi. Bu planda hukuki karar verilmez |
| Capture/share | Grafiğin görüntüsü paylaşıldığında attribution bağlamı korunmalı | Capture ve paylaşılan kartlarda Vela attribution’un görünürlüğünü test et |

Bu kontroller tamamlanmadan lisans/attribution ile ilgili dağıtım gate’i geçilmez. Özellikle Pine kullanımının closed-source ticari dağıtımına uygun olduğu varsayılmaz.

### 12.7 P1 — Vela 0.11.7 yükseltmesi (ayrı iş)

- Mevcut yerel sürüm 0.11.5’tir; 0.11.7’ye geçiş bu UX revizyonunun parçası değildir ve otomatik yapılmaz.
- Ayrı bir işte changelog/breaking changes incelenir, `@luxalgo/vela` sürümü **0.11.7 olarak pin’lenir** ve lockfile güncellenir. `^0.11.5` ile rastgele minor yükseltme yapılmaz.
- Vela UI, PineTS/pinets ve mevcut provider/workspace API’leriyle uyumluluk kontrol edilir; gerekiyorsa birlikte uyumlu sürüm seti ayrı kararla alınır.
- Regression matrisi:
  - Kök `npm test` ve `cd borsam && npm test`;
  - `cd borsam && npm run build`;
  - Capacitor Android sync/build ve imzalı APK smoke testi;
  - WebView WebGL2/Canvas2D, persistence migration, reduced motion, attribution, MCP protocol ve native bridge dynamic-import kontrolleri;
  - Worker → TV → Yahoo → cache fallback ve offline senaryoları.
- Başarısızlıkta 0.11.5 lockfile/artifact’a geri dönülebilir bir rollback planı hazırlanır. Sürüm yükseltmesi onaylanmadan production’a taşıma yapılmaz.

### 12.8 P2 — Tarama ve alarm merkezi

- Mevcut Borsam scanner’ı ve yerel alarm altyapısı korunur; Vela’ya market-wide scanner/alarm devri varsayılmaz.
- AI tarama sonucu kartı: `Grafikte aç`, `İzlemeye ekle`, `Alarm öner`, `Sahne çiz`.
- Alarm önerisi: symbol/timeframe, koşul, kapalı-bar kuralı, `asOf`, veri kaynağı/gecikmesi ve historical preview içerir.
- Historical preview yalnızca geçmiş veride koşulun nasıl değerlendirileceğini gösterir; gelecekte tetiklenme veya push garantisi değildir.
- Gerçek backend/push yoksa UI “yalnızca uygulama açıkken yerel kontrol” durumu gösterir; arka plan servisi vaadi verilmez.
- Alarm/watchlist ekleme, düzenleme ve silme AI/MCP kaynaklıysa aynı onay gate’inden geçer.

### 12.9 Veri kaynağı kararı

Worker, Yahoo, TV veya LuxAlgo arasında kullanıcı kararı olmadan zorunlu seçim yapılmaz. Mevcut fallback zinciri korunur. Yeni bir sağlayıcı yalnızca açık kullanıcı tercihi, lisans, gizlilik, maliyet ve fallback davranışı değerlendirildikten sonra opt-in olarak eklenir; mevcut veri kaynağı metadata’sı UI’da gösterilir.

### 12.10 Önerilen modüller ve test dosyaları

| Modül | Sorumluluk |
|---|---|
| `borsam/src/drawing-model.js` | Canonical DrawingSpec, style patch, schema/limit validation; pure logic |
| `borsam/src/drawing-motion.js` | Ortak timeline, easing, duration, cancel, reduced-motion policy |
| `borsam/src/drawing-transaction.js` | Scope snapshot, mutex, commit, compensating rollback, verification handoff |
| `borsam/src/drawing-preview.js` | Ghost/thumbnail preview, approval invalidation, cleanup |
| `borsam/src/drawing-style.js` | Hızlı stil, presets/templates, object tree ve bottom sheet controller |
| `borsam/src/action-proposals.js` | Proposal state machine ve approval token/scope kuralları |
| `borsam/src/assistant-actions.js` | AI/MCP intent → operation; read-only/mutating ayrımı |
| `borsam/src/action-card.js` | Sohbet ve grafik onay kartı |
| `borsam/test/drawing-model.test.mjs` | Style/schema/capability ve ownership testleri |
| `borsam/test/drawing-motion.test.mjs` | Fake clock/rAF, abort, reduced motion, duration ve final anchors |
| `borsam/test/drawing-transaction.test.mjs` | Snapshot, rollback, mutex, scope change, persistence ve user-object koruma |
| `borsam/test/assistant-approval.test.mjs` | AI/offline/MCP approval, async status, duplicate/idempotency ve full-permission bypass testleri |
| `borsam/test/drawing-style.test.mjs` | Canlı preview, undo coalescing, presets, object tree ve mobil UI sözleşmeleri |

### 12.11 Önceliklendirilmiş uygulama sırası

| Öncelik | İş | Release gate’i |
|---|---|---|
| **P0** | Lisans + attribution envanteri; AI/MCP ortak approval contract; MCP async protokolü | Attribution ve Pine kararı net; AI/MCP mutating yolu onaysız çalışmıyor |
| **P1** | Ortak DrawingRuntime + motion + transaction; grafik toolbar/stil/object tree; sohbeti koruyarak entegrasyon | Üç kaynak aynı final Vela modelini üretiyor; preview cancel/rollback ve reduced motion testleri geçiyor |
| **P1 (ayrı iş)** | Vela 0.11.7 pin’li upgrade | Test + build + Capacitor/APK regresyonu; aksi halde 0.11.5’e rollback |
| **P2** | Tarama/alarm merkezi ve historical preview | Backend/push vaadi yok; AI aksiyonları önizleme/onay ile sunuluyor |
| **Seçenek** | Tema stüdyosu, hosted Quant/MCP, custom drawing | Ayrı kullanıcı, lisans, gizlilik ve maliyet kararı |

### 12.12 Revizyon 2 kabul kriterleri

- AI, offline AI ve MCP mutating istekleri `draft` durumunda hiçbir kalıcı state değiştirmez.
- AI, MCP ve manuel çizim aynı canonical DrawingSpec, style resolver, animation timeline, transaction ve verification sonucundan geçer.
- Çizgi interpolasyonu, bölge genişlemesi ve etiket fade’i ortak pipeline’da; reduced motion’da animasyonsuz ama aynı final state ile çalışır.
- Preview cancel/Escape/symbol-TF değişiminde önceki drawing JSON, `auto.owned` ve persistence değişmez.
- Atomic apply veya compensating rollback doğrulanır; yarım scene veya kısmi başarı sessizce “tamam” denmez.
- Grafik toolbar/bottom sheet renk, kalınlık, desteklenen opaklık, etiket/tipografi, z-order, presets ve object tree işlemlerini dokunmatik olarak destekler.
- Etiketler aynı drawing’in native `text` alanını kullanır; kullanıcı/legacy nesneleri AI/MCP tarafından korunur.
- MCP onayı 17 sn timeout’a takılmaz; async protokol yoksa mutating komut güvenli biçimde reddedilir.
- Vela attribution ve Pine lisans kararı P0 release gate’inde kayıtlıdır; `watermark:false` attribution olarak kabul edilmez.
- Vela 0.11.7 yükseltmesi ayrı işte test/build/Capacitor regresyonlarıyla değerlendirilir.
- Tarama/alarm sonuçları historical preview ve gerçek backend durumuyla sunulur; push vaadi verilmez.
- Veri kaynağı kullanıcı kararı olmadan zorunlu değiştirilmez; mevcut sohbet paneli ve Vela entegrasyonu korunur.

## 13. Revizyon 3 — Dosya ve bağımlılık temelli uygulama planı

**Durum:** Bu bölüm Revizyon 2’nin hedeflerini değiştirmez; mevcut kodun gerçek giriş noktalarını, yeni modüllerin import sırasını ve her adımın kabul testini netleştirir. Bu turda yalnızca plan belgesi güncellenmiştir; uygulama kodu, bağımlılık sürümü veya dağıtım ayarı değiştirilmemiştir.

### 13.1 Çevre kod incelemesi: hangi dosya neden etkileniyor?

| Alan | Mevcut davranış / kanıt | Planın zorunlu etkisi |
|---|---|---|
| `borsam/src/main.js` — persistence | `ensureChart()` içinde `drawing:created`, `drawing:edited`, `drawing:removed` ve `drawing:history` olayları doğrudan `keep()` çağırıyor. `keep()` hem `draw.${scope}` hem `auto.${scope}` yazıyor. | Preview yalnız `keep()` çağrısını atlayarak güvenliği sağlayamaz. Transaction sırasında event-driven persistence askıya alınmalı; commit’te tek yetkili kaydetme olmalı. |
| `main.js` — kapsam | `restoreScope()` ve `storeKey()` `symbol#TF` kullanıyor; `auto.owned` ayrı yerel depoda. `market:changed` kapsamı değiştiriyor. | Proposal onayı kapsam ve hash’e bağlanmalı. Rollback drawing JSON’u, `auto.owned`, önceki kapsam ve persistence durumunu birlikte geri almalı. |
| `main.js` — AI girişleri | `submit()`, `askAi().executeActions`, `result.actions` ve offline/komut yolu `perform()` ile doğrudan mutasyon yapıyor. | Yalnız `submit()` değil, bütün AI/offline/result.actions yolları aynı proposal kapısına yönlendirilmeli. `perform()` iç executor olarak kalabilir, dışarıdan onaysız AI yolu olmamalı. |
| `main.js` — diğer kalıcı yollar | `showIndicators()` agent native/Pine öğelerini doğrudan ekliyor/siliyor; `offerPine()` → `addPine()`; alarm/watchlist ve MCP handler’ları da doğrudan state değiştiriyor. | Onay kapısı drawing-only kalmamalı. Indicator, Pine, watchlist, alarm, viewport/replay ve symbol/TF işlemleri için de ortak sınıflandırma ve proposal gerekir. |
| `main.js` — manuel grafik | `btn-mbar-pen` doğrudan `setActiveTool('trendline')`; `btn-mbar-undo` doğrudan `drawings.undo()` + `keep()` çalıştırıyor. | Manuel kullanıcı eylemi onay kapısını atlayabilir ama aynı DrawingRuntime, transaction, animasyon ve persistence katmanından geçmeli. Native toolbar ile bottom sheet’in çift sahipliği önlenmeli. |
| `orchestrator.js` | ADIM 4’te `executeActions(cleanActions, signal)` çalışıyor; `validateSketchItems()` yalnız sketch öğelerini doğruluyor. Sonuç özeti çizim yapıldıktan sonra üretiliyor. | Onay, main tarafındaki `executeActions` kapısından ve `result.actions` yolundan geçmeli. Özet “çizildi” yerine bekleyen/onaylanan/geri alınan durumu yansıtmalı. |
| `ai.js` + `commands.js` | AI sözleşmesi yalnız draw değil indicator/remove_indicator, symbol/asset, timeframe, clear, Pine ve asset/actions içeriyor; `parse()` offline yolun eylemlerini üretiyor. | Ortak `assistant-actions.js`, metin parse’ından bağımsız olarak bütün eylem tiplerini sınıflandırmalı. Model/paneli veya API sağlayıcısı değiştirilmemeli. |
| `draw.js` — `AutoDraw` | `run()` ve `runAnimated()` başına `remove(tool)` yapıyor; `sketch()` `replace` durumunda eski katmanı siliyor. `rollbackIds()` yalnız verilen yeni ID’leri kaldırıyor; `verifyAndPaintFrame()` mevcut `owned[toolKey]` ID’lerini de kullanabiliyor. | Atomik katman yeni bir append/abort sözleşmesi olmalı. Önceki nesneler snapshot’tan önce silinmemeli; rollback yalnız transaction’ın oluşturduğu ID’lere dokunmalı; eski/legacy ID’ler koruma altında olmalı. |
| `draw.js` — stil/görsellik | `_addVela()` varsayılan `TOP_Z_INDEX:10000` yazıyor; native `text` kullanılıyor; offscreen Canvas2D doğrulama var. | Z-order ve stil resolver’ı aynı DrawingSpec’ten beslenmeli. İkinci görünür renderer oluşturulmamalı; mevcut offscreen doğrulama ve native etiket davranışı korunmalı. |
| `draw.js` — yaşam döngüsü | `deleteByIds()` verilen ID’leri silebiliyor; `clear()` tüm çizimleri temizliyor; `undo()` Vela history’sini kullanıyor. | Sahiplik/izin kontrolü drawing store’unda değil, transaction adapter’ında uygulanmalı. Kullanıcı/legacy nesnelerine AI/MCP erişimi reddedilmeli; clear/undo için snapshot ve açık onay zorunlu. |
| `mcp-bridge.js` | `isMethodAllowed()` permission kontrolü yapıyor; `handleMessage()` handler’ı çağırıp 17 sn `Promise.race` ile tek `reply` bekliyor; `onCommand` sonucu bildiriyor. | Permission kullanıcı onayı yerine geçmez. Mutating cmd, handler çalışmadan önce proposal oluşturmalı; onay beklenirken handler/17 sn timeout bırakılmamalı. `approval_required` başarı toast’ı olmamalı. |
| Worker `src/mcp.js` + `src/lib/agent.js` | `executeToolRaw()` telefon mutasyonlarını doğrudan `phoneCall()` ile çağırıyor. `runTool()` dedupe/budget/cooldown ve `finalizeToolResult()` render/claim/rememberResult uyguluyor. | `approval_required` zarfı normal çizim sonucu gibi işlenmemeli; render success, `newDraw`, cooldown cache ve `rememberResult` bu dalda çalışmamalı. Yeni status tool’u da önbelleğe alınmamalı. |
| Worker `src/index.js` + `src/relay-do.js` | `phoneCall()` `/internal/call` gönderiyor; relay ilk `reply` aldığında pending komutu çözüp kaldırıyor. DO alarmı pending süresini yönetiyor. | İlk yanıt `approval_required` olmalı ve pending hemen kapanmalı. Nihai sonuç ayrı, correlated proposal status/result kanalına yazılmalı; eski pending RPC uzatılarak onay beklenmemeli. |
| Scanner / veri zinciri | `scanner.js` yerel BIST 30/50 ve local/cloud cache ayrımını destekliyor; bulut taraması `main.js` → `restTool(cfg,'scan_bist',...)`. `yahoo.js` Worker REST → TV → Yahoo → cache ve inflight deduplication kullanıyor; `net.js` native HTTP/proxy allowlist’ini etkiliyor. | P2 mevcut scanner ve fallback zincirini tekrar yazmamalı. Historical preview için mevcut bar/provider katmanı kullanılmalı; zorunlu sağlayıcı seçimi yapılmamalı. |
| Alarmlar + kullanıcı durumu | `alerts.js` yalnız tek seferlik fiyat eşiği destekliyor. `main.js` alarm loop’u görünür uygulamada çalışıyor; `showAlarms()` bulut kaçırılan olayları gösteriyor. `buildUserBlob()` watch/alert/recent/settings/Pine tutar; token/anahtar kabul etmiyor. | Timeframe/closed-bar kuralı, `asOf` ve historical preview ayrıca modellenecek. Mevcut backup gizlilik kuralı korunacak; arka plan/push altyapısı yoksa garanti verilmeyecek. |
| Vela paketleri/build | Yerel Vela 0.11.5; `vite.config.js` dokunmatik patch’leri içeriyor; Capacitor `webDir:'www'`. Vela Apache-2.0/NOTICE, PineTS/pinets AGPL-3.0-only. | Attribution runtime ve dağıtım paketi P0 gate’i. 0.11.7 yalnız ayrı işte pin’lenip test/build/Capacitor regresyonuyla değerlendirilmeli. |

**İncelemeden çıkan iki kritik düzeltme:**

1. `sketch()` append modunda eski sahip ID’leri `owned` içinde kalabilir; rapor/rollback bu eski ID’leri yeni işlem ID’si gibi değerlendirebilir. Bu, yeni transaction katmanı olmadan güvenli değildir.
2. MCP’de `approval_required` yanıtı `ok:true` olarak gelirse mevcut `runTool()` onu normal başarılı sonuç gibi cache’leyebilir veya render zarfına sokabilir. Protokol, tool-specific envelope ve finalize adımlarından önce tanınmalı.

### 13.2 Modül sınırları ve import bağımlılıkları

Aşağıdaki sıralama circular dependency oluşturmamak için bağlayıcıdır. Yeni saf modüller `main.js`, DOM veya ağ çağrısı import etmez; Vela/DOM adapter’ları dışarıdan enjekte edilir.

```text
shared/approval-contract.js                 (yeni; saf protokol/şema)
  ├─ borsam/src/action-proposals.js         (yeni; saf proposal state machine)
  │    └─ borsam/src/assistant-actions.js   (yeni; AI/offline intent → operation)
  │         └─ borsam/src/main.js           (composure root; mevcut sohbet korunur)
  └─ src/lib/agent.js → src/mcp.js → src/index.js → src/relay-do.js

borsam/src/drawing-model.js                 (yeni; canonical DrawingSpec)
  └─ borsam/src/drawing-style.js            (yeni; saf style resolver/capability)
       └─ borsam/src/drawing-motion.js      (yeni; injected clock/rAF/reduced-motion)
            └─ borsam/src/drawing-transaction.js (yeni; snapshot/mutex/rollback)
                 └─ borsam/src/drawing-preview.js (yeni; ghost/thumbnail lifecycle)
                      └─ borsam/src/draw.js  (mevcut AutoDraw adapter’ı)
                           └─ borsam/src/main.js

borsam/src/drawing-style-ui.js + action-card.js
  └─ borsam/src/main.js / index.html / styles.css

scanner.js + alerts.js + alert-preview.js
  └─ borsam/src/main.js
  └─ yahoo.js / net.js / rest.js              (mevcut provider/transport korunur)
```

`shared/approval-contract.js` kök ve uygulama tarafında aynı sözleşmeyi paylaşır; DOM/ağ bağımlılığı yoktur. Vite/Capacitor build’i dış dizin import’unu doğrular; gerekiyorsa `borsam/vite.config.js` yalnızca build sınırı için güncellenir. Yeni UI modülleri `ui-helpers.js`’deki `el` yardımcılarını kullanabilir ama proposal state’i tutmaz.

Revizyon 2’nin 12.10’daki `drawing-style.js` listesindeki UI sorumluluğu bu revizyonda ikiye ayrılır: **`drawing-style.js` saf style resolver’ı, `drawing-style-ui.js` DOM/bottom-sheet controller’ıdır.** Böylece aynı dosya hem saf test hem DOM bağımlılığı taşımaz.

### 13.3 Ortak sözleşmeler

#### Proposal ve işlem sınıflandırması

- `ActionProposal`: `id`, `commandId`, `source`, `kind`, `operations`, `scopeKey`, `requestHash`, `status`, `expiresAt`, `approvalHash`, `createdAt`, `appliedAt`, `rollbackToken` alanlarını taşır.
- Durumlar: `draft → awaiting_approval → approved → applying → applied`, ayrıca `rejected | cancelled | expired | rolled_back`.
- `scopeKey` mevcut `symbol#TF` kuralıyla aynı normalize anahtarı kullanır. Kapsam, işlem hash’i veya onay token’ı değişirse onay geçersiz olur.
- Salt okunur: quote/candles, scan, `list_drawings`, `get_chart_state`, `get_pine_output`, `manage_alerts(action:'list')`, `manage_indicators(action:'list')`, `manage_replay(action:'state')`.
- Mutating: draw/sketch/clear/delete/undo, open_asset, symbol/timeframe/viewport, indicator/Pine, watchlist, alert, replay ve `manage_indicators` mutating alt işlemleri. Parametreden bağımsız metod adı yeterli değildir; işlem tipi ve parametre birlikte sınıflandırılır.
- Manuel kullanıcı dokunuşu onay kapısını atlayabilir; AI/MCP’den gelen aynı operasyon asla manuel kabul edilmez.

#### Transaction

- Snapshot: drawing JSON, `auto.owned`, kapsam, indicator/Pine/watch/alert state ve persistence sürümü.
- Kilit: her `scopeKey` için tek aktif transaction; paralel istekler kuyrukta veya `conflict` ile reddedilir.
- Commit: normalize + validate → preview/approval → apply → verify → tek yetkili persistence.
- Rollback: hata, iptal, timeout, kapsam değişimi veya doğrulama başarısızlığında snapshot ve compensating rollback. Yalnız transaction’ın oluşturduğu yeni ID’ler kaldırılır; önceki kullanıcı nesneleri geri yüklenir.
- Vela native batch API’si yoksa “atomik”, native batch değil; scope lock + snapshot + compensating rollback ile tüm-or-nothing görünür sonuç demektir. Kısmi render açık `partial` raporuyla bildirilir.

### 13.4 Adım adım uygulama sırası

#### Adım 0 — Baseline ve doğrudan mutasyon envanteri (davranış değişikliği yok)

- **Dosyalar:** `package.json`, `borsam/package.json`, kök `test/*.test.mjs`, `borsam/test/*.test.mjs`; inceleme notu olarak bu plan.
- **Bağımlılık:** Yeni modül yok. Önce mevcut test/build baseline’ı çalıştırılır; önceki tur sonuçları yeni sonuç yerine geçmez.
- **İş:** Bütün `perform` çağrılarını, MCP handler’larını, `keep()` dinleyicilerini, indicator/Pine/watch/alert mutasyonlarını ve Vela capability noktalarını tabloya çıkar.
- **Kabul:** Mevcut test/build sonucu kaydedilir; onaysız AI/MCP yollarının tam listesi onaylanır; bu adımda üretim davranışı değişmez.

#### Adım 1 — P0: Ortak approval contract ve lisans/attribution gate’i

- **Yeni dosyalar:** `shared/approval-contract.js`, `borsam/src/action-proposals.js`, `borsam/test/action-proposals.test.mjs`, `test/approval-contract.test.mjs`.
- **Mevcut dosyalar:** `src/lib/agent.js` (yeni hata kodları/contract sürümü), `borsam/src/main.js` (yalnız attribution ve composition root hazırlığı).
- **Lisans dosyaları:** `borsam/public/licenses/` altında sürümle eşleşen Vela LICENSE/NOTICE ve PineTS/pinets lisans kopyaları; `borsam/package.json` build kopyasını doğrular.
- **Bağımlılık sırası:** `shared/approval-contract.js` → `action-proposals.js`; `agent.js` de aynı shared contract’ı import eder. Drawing modülleri henüz import edilmez.
- **İş:** Proposal durum makinesini, işlem hash’ini, kapsam/ömrü ve idempotency kurallarını saf halde test et. Vela NOTICE/LICENSE’ı dağıtım paketine dahil et; `watermark:false` ile attribution’u karıştırma; Pine AGPL/ticari lisans kararını ürün/legal gate’ine bağla.
- **Kabul:** Draft hiçbir kalıcı state değiştirmez; geçersiz transition ve scope mismatch reddedilir. Web/Android/capture ekranında görünür Vela attribution ve readable NOTICE doğrulanır. Pine kararı verilmeden ticari/closed-source dağıtım gate’i geçilmez.

#### Adım 2 — P0: MCP async approval protokolü ve fail-closed davranışı

- **Yeni dosyalar:** `borsam/test/mcp-approval.test.mjs`, `test/approval-mcp.test.mjs`; gerekirse `borsam/src/proposal-bridge.js` (yalnız transport adapter’ı).
- **Mevcut dosyalar:** `borsam/src/mcp-bridge.js`, `borsam/src/main.js`, `src/mcp.js`, `src/lib/agent.js`, `src/index.js`, `src/relay-do.js`.
- **Bağımlılık:** `shared/approval-contract.js` → app proposal service → `mcp-bridge.js`; Worker tarafında `agent.js` → `mcp.js` → `index.js` → `relay-do.js`.
- **İş ve mesaj akışı:**
  1. `mcp-bridge.js` önce mevcut permission kontrolünü yapar; mutating cmd için handler’ı **çağırmadan** proposal üretir.
  2. Telefon hemen `{status:'approval_required', proposalId, commandId, expiresAt, mutationApplied:false}` reply’si gönderir; relay pending RPC kapanır ve 17 sn beklemesi oluşmaz.
  3. Worker `src/mcp.js`, bu zarfı draw/success finalization’den önce tanır ve telefon `result` alanını MCP envelope’ına çevirir; `newDraw:false`, `render.status:'pending_approval'`, dedupe/rememberResult yok.
  4. Onay/reddetme sonucu telefonun aynı WebSocket üzerindeki ayrı `type:'proposal:result'` mesajıyla `relay-do.js` içindeki `proposalResults` SQLite kaydına yazılır; `wsTag` ve `commandId` eşleşmesi doğrulanır. Relay’ın `/internal/proposal?proposalId=...` iç endpoint’i sonucu `src/index.js` `getProposalResult` wrapper’ına verir. Agent `get_proposal_status` tool’u ile durumu sorgular; tool `mutating:false` ve `NO_REUSE` dışıdır, token ve proposal/session bağlamını denetler. Halka açık, kimliksiz endpoint açılmaz.
  5. Onay sonrası mutation ortak transaction’a verilir; sonuç `applied`, `rejected`, `cancelled`, `expired` veya `rolled_back` olarak döner.
  6. Async kanal yoksa mutating istek `approval_unsupported` ile reddedilir; eski davranışa dönüp onaysız mutation yapılmaz.
- **Test dosyaları:** Yeni protokol testleri + mevcut `test/v75.test.mjs`, `test/v76.test.mjs`, `borsam/test/v75.test.mjs`, `borsam/test/v76.test.mjs`. `MCP_TOOLS`, `TOOL_CONTRACT`, `NO_REUSE`, `ERROR_CODES` ve 39 araç sabitini yeni read-only status tool’uyla bilinçli güncelle.
- **Kabul:** Onay öncesi handler çağrılmaz; `full` permission bypass sağlamaz; ilk yanıt 17 sn’den önce döner; onay yanıtı başarı/çizim olarak cache’lenmez; socket kapanması/süre dolması mutation üretmez; aynı command/proposal tekrarında çift mutation olmaz.

#### Adım 3 — P1: Ortak drawing model, style, motion, transaction ve preview

- **Yeni dosyalar:** `borsam/src/drawing-model.js`, `drawing-style.js`, `drawing-motion.js`, `drawing-transaction.js`, `drawing-preview.js` ve karşılık gelen beş test dosyası.
- **Mevcut dosya:** `borsam/src/draw.js`; public `AutoDraw` metotları uyumluluk wrapper’ları olarak korunabilir.
- **Bağımlılık sırası:** model → style → motion → transaction → preview → `draw.js`.
- **İş:**
  - Canonical DrawingSpec: time/price anchors, native Vela type, style/text/z-order/visible/locked ve app-side owner/proposal metadata.
  - Style resolver: renk, kalınlık, çizgi tipi, desteklenen opaklık, native etiket, tipografi ve z-order; Vela capability yoksa kontrol kapatılır/mesaj verilir.
  - Motion: injected clock/rAF, `AbortSignal`, stagger ve `prefers-reduced-motion`; final anchors her durumda aynı.
  - Transaction: snapshot, per-scope mutex, append/abort, compensating rollback, verification handoff ve tek persistence.
  - Preview: ghost/thumbnail; kalıcı drawing/history/keep state’ine yazmaz.
  - `draw.js`: `run`, `runAnimated`, `sketch`, `_addVela`, `verifyAndPaintFrame`, `remove`, `rollbackIds`, `deleteByIds`, `clear` adaptörleri ortak katmana bağlanır; append ve eski ID koruması düzeltilir; `TOP_Z_INDEX` zorlaması kaldırılır/özelleştirilir.
- **Testler:** `drawing-model.test.mjs`, `drawing-style.test.mjs`, `drawing-motion.test.mjs`, `drawing-transaction.test.mjs`, `drawing-preview.test.mjs`; mevcut `v73.test.mjs`, `v9.test.mjs`, `draw-visual.test.mjs` regresyonları.
- **Kabul:** Üç kaynak aynı canonical nesne/stil/motion sonucunu üretir; preview cancel’de JSON/owned/persistence değişmez; append rollback eski nesneleri silmez; reduced motion final state’i aynıdır; kısmi başarı açık raporlanır.

#### Adım 4 — P1: AI/offline/result.actions entegrasyonu ve onay kartı

- **Yeni dosyalar:** `borsam/src/assistant-actions.js`, `borsam/src/action-card.js`, `borsam/test/assistant-approval.test.mjs`.
- **Mevcut dosyalar:** `borsam/src/main.js`, `orchestrator.js`, `ai.js`, `commands.js`, `index.html`, `styles.css`.
- **Bağımlılık:** `assistant-actions.js` → proposal/model; `action-card.js` → shared contract + UI helpers; `main.js` tüm adapter’ları birleştirir. `orchestrator.js` main’e mutasyon yapmaz.
- **İş:** `submit()`, `askAi().executeActions`, `result.actions`, offline/parse yolları proposal service’e yönlendirilir. `perform()` iç executor kalır. Sohbet paneli kaldırılmaz; mevcut log/history ve dock aynı kartı kullanır. `market:changed`, Escape, abort, visibility ve yeni işlem scope invalidation yapar. Pine/indicator/watch/alert eylemleri de aynı kapıdan geçer.
- **Testler:** AI, offline, result.actions ve MCP için ayrı senaryolar; `app.test.mjs`, `v9.test.mjs`, `v75.test.mjs` güncellemesi.
- **Kabul:** Draft/onay beklerken hiçbir kalıcı state değişmez; özet “bekleniyor” der; onay hash/scope eşleşmezse apply çalışmaz; manuel kullanıcı eylemi mevcut akışını korur.

#### Adım 5 — P1: Grafik toolbar, canlı stil, templates ve object tree

- **Yeni dosyalar:** `borsam/src/drawing-style-ui.js`, `borsam/test/drawing-style-ui.test.mjs`; gerekirse `drawing-style.js` saf resolver’ı.
- **Mevcut dosyalar:** `borsam/src/main.js` (`showDraw`, `mbar`, object tree), `index.html`, `styles.css`, `draw.js`, `keyboard.js`.
- **Bağımlılık:** `drawing-style-ui.js` → `drawing-style.js` + `drawing-transaction.js` + `drawing-preview.js`; `main.js` UI’yı mount eder. Native Vela toolbar için adapter yapılır; yapılamıyorsa çift sahiplik oluşmaması için native giriş tek sahiplik kuralıyla kapatılır.
- **İş:** Araçlar/Stil/Nesne Ağacı sekmeleri; renk, kalınlık, çizgi tipi, desteklenen opaklık, etiket, boyut/kalın/yatık tipografi, z-order, visibility/lock, named style/tool template ve tema kontrolleri. Slider/input değişiklikleri canlı ghost ile gösterilir, her input’ta history/persistence yazılmaz. Apply tek transaction/undo adımı; cancel önceki state’i geri getirir. 44 px dokunma hedefi, safe-area, focus ve reduced-motion desteklenir.
- **Testler:** Saf style/controller testleri, mevcut `keyboard.test.mjs`, CSS/HTML structural testleri ve manuel mobil/masaüstü visual matrix.
- **Kabul:** İstenen bütün kontrollere dokunmatik erişilir; desteklenmeyen Vela alanı uydurulmaz; canlı preview kalıcı yazmaz; kullanıcı/legacy nesneleri AI/MCP tarafından değiştirilemez; tema mevcut `settings.theme`/`ws.setTheme` katmanını kullanır.

#### Adım 6 — Ayrı iş: Vela 0.11.7 yükseltmesi (bu planın kapsamında değil)

- **Dosyalar:** `borsam/package.json`, `borsam/package-lock.json`, gerektiğinde `borsam/vite.config.js`; sürüm notları ancak release onayı sonrası `borsam/src/version.js` ve `src/lib/version.js`.
- **Bağımlılık:** Önceki P0/P1 contract ve testleri tamamlanmış olmalı; yükseltme bu işlerin yerini almaz.
- **İş:** 0.11.7 changelog/breaking changes incelenir; sürüm `0.11.7` olarak exact pin’lenir. Vela UI/PineTS/pinets uyumu, dokunmatik patch’ler ve provider/workspace API’leri ayrı kontrol edilir.
- **Regresyon:** Kök ve uygulama testleri, `npm run build`, Capacitor sync/APK, WebView WebGL2/Canvas2D, persistence migration, attribution, MCP async protocol, dynamic import ve Worker → TV → Yahoo → cache fallback.
- **Kabul:** Bütün matris yeşil olmadan 0.11.7 production’a taşınmaz; aksi halde 0.11.5 lockfile/artifact’a rollback. Bu turda sürüm yükseltilmez.

#### Adım 7 — P2: Tarama/alarm merkezi ve historical preview

- **Yeni dosyalar:** `borsam/src/alert-preview.js`, `borsam/test/alert-preview.test.mjs`, gerekirse `borsam/test/scanner-preview.test.mjs`.
- **Mevcut dosyalar:** `borsam/src/scanner.js`, `alerts.js`, `main.js`, `index.html`, `styles.css`, `rest.js`, `user-state.js`; kök `src/index.js`, `src/mcp.js`, `src/relay-do.js`, `src/lib/user-state.js` yalnız gerekli sözleşme güncellemelerinde.
- **Bağımlılık:** Mevcut `scanner.js` ve `yahoo.js`/`net.js`/`rest.js` zinciri korunur; `alert-preview.js` saf bar evaluator’ıdır, ağ/push tutmaz.
- **İş:** Mevcut local/cloud scan cache ve BIST 30/50 altyapısı kullanılır. Alarm modeli geriye uyumlu biçimde timeframe, closed-bar kuralı, `asOf`, source/gecikme ve historical preview alanlarını alır. AI watch/alert değişiklikleri proposal gate’inden geçer. Backup alanları genişletilirken `userBlobError` token/anahtar reddi korunur.
- **Testler:** Historical bar/asOf/closed-bar senaryoları, eski alarm migrasyonu, local/cloud cache izolasyonu, backup gizliliği ve mevcut `v77` worker testleri.
- **Kabul:** Preview geçmiş veride koşulun nasıl değerlendirildiğini `asOf` ve kaynakla gösterir; gelecekte tetiklenme/push garantisi vermez. Backend/push yoksa UI “yalnız uygulama açıkken yerel kontrol” der; mevcut provider fallback’i değişmez.

#### Adım 8 — Final entegrasyon ve release gate’i

- **Dosyalar:** Tüm yukarıdaki modüller; release onayı sonrası `borsam/src/version.js`, `src/lib/version.js`, ilgili README/sürüm notları.
- **İş:** Kök `npm test`, `cd borsam && npm test`, `cd borsam && npm run build`; Capacitor sync/APK smoke; web/Android/capture attribution; keyboard/touch/reduced-motion; offline, stale veri, kısmi render, rollback ve MCP timeout senaryoları.
- **Kabul:** Revizyon 2’nin 12.12 maddelerinin tamamı ve bu revizyonun her adım kabulü aynı anda geçer. Başarısız test/build/lisans gate’iyle release yapılmaz; generated artifact’lar Git’e eklenmez.

### 13.5 MCP async sözleşmesinin minimum şekli

```js
// İlk telefon reply’si: mutation uygulanmadı, handler çalıştırılmadı.
{
  ok: true,
  result: {
    status: 'approval_required',
    mutationApplied: false,
    proposalId: 'pr_...',
    commandId: 'r_...',
    expiresAt: '...',
    symbol: 'BIST:THYAO',
    timeframe: 'D',
    summary: '3 nesne · onay bekleniyor'
  }
}

// Ayrı correlated channel: relay DO → get_proposal_status.
{
  status: 'applied' | 'rejected' | 'cancelled' | 'expired' | 'rolled_back',
  proposalId: 'pr_...',
  commandId: 'r_...',
  mutationApplied: true | false,
  result: { /* uygulanan IDs/verification veya açık hata */ }
}
```

`approval_required` yanıtı `verified:true`, `phoneRenderConfirmed:true`, `drawn>0` veya `newDraw:true` ile ilişkilendirilmez. Status polling read-only ve önbelleksizdir; ham token/proposal payload’ı log’a yazılmaz.

### 13.6 Bu revizyonun ek DoD listesi

- Her adımın dosya listesi, import sırası ve testi aynı commit içinde gözden geçirilir; yeni modül `main.js`’e gömülü karmaşıklık olarak bırakılmaz.
- AI, offline AI ve MCP’nin bütün mutating girişleri aynı proposal kapısından geçer; yalnız drawing değil bütün kalıcı eylemler kapsanır.
- `keep()` event dinleyicileri transaction dışında preview’ın kalıcı state yazmasını önleyecek şekilde kontrol edilir.
- MCP ilk yanıtı 17 sn timeout’a bırakılmaz; async kanal yoksa fail-closed davranır.
- Vela 0.11.7 ayrı işte ve tam regresyonla değerlendirilir; mevcut sohbet, Vela ve provider fallback’i korunur.
