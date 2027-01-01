# Borsam v9 — tasarım denetimi ve yeni görsel yön

## 1. Skill doğrulaması

Önceki çalışmada beş skill'in adı promptta geçiyordu; bu dosya yazılırken ortamda bu isimlerle **kurulu yerel skill dizini bulunmadığı** ayrıca doğrulandı. Bu nedenle her biri gerçek `SKILL.md` kaynağından indirildi, okundu ve tasarım kararları bu kaynaklardaki kurallara bağlandı.

| Skill | Okunan gerçek kaynak | v9'a etkisi |
|---|---|---|
| Mobile Design | `sickn33/agentic-awesome-skills` içindeki uyarlanmış `mobile-design/SKILL.md` (kaynağı `vudovn/ag-kit`) | Tek elle dokunmatik hedefler, thumb zone, safe-area, hover'a dayanmama, platform geri davranışının korunması. |
| UI/UX Pro Max | `nextlevelbuilder/ui-ux-pro-max-skill/.claude/skills/ui-ux-pro-max/SKILL.md` + yerel arama verisi | Öncelik sırası: erişilebilirlik → dokunma → performans → stil → responsive → tipografi/renk → motion → form → navigasyon → grafik. Finans terminali için yoğun yerleşim, IBM Plex ailesi ve token disiplini. |
| Impeccable | `pbakaus/impeccable/.agent/skills/impeccable/SKILL.md` + `reference/craft-floor.md` | Jenerik kart ızgarası, dekoratif eyebrow/numara, nested card, glass/gradient süsü ve tekdüze dashboard kalıbını reddetme; derinlik yalnız işlev için. |
| Data Visualization | `NTCoding/claude-skillz/data-visualization/SKILL.md` | Kodlama hiyerarşisi konum > uzunluk > açı > alan > renk; renge tek başına güvenmeme, sıfırdan başlayan barlar, doğrudan etiket ve karşılaştırılabilir ölçekler. |
| Better Motion | `jakubkrehel/skills/skills/better-motion/SKILL.md` | Sık görülen etkileşimde ≤150ms, enter/exit ayrımı, press `scale(.96)`, anahtarlanan özellikler, reduced-motion'da opacity cross-fade ve tema geçişinde smear'ı engelleme. |

Kaynak kopyaları bu oturumda `/tmp/skills` altında tutuldu; repo içine skill gövdesi kopyalanmadı, yalnız kuralları uygulandı.

## 2. v8'in acımasız eleştirisi

### Global
- Her şey aynı `10px` radius'lu, aynı yüzeyli, aynı border'lı karta bölünüyordu. Sonuç: ekranlar farklı işler yapsa da aynı “AI dashboard” iskeletini taşıyordu.
- Tipografi sistem fontuna emanetti; fiyatlar büyük olsa da marka sesi yoktu. Başlıklar, metrikler ve gövde metni arasında gerçek bir editoryal hiyerarşi oluşmuyordu.
- Altın vurgu pek çok yerde aynı ağırlıkta kullanıldığı için “önemli” olanla “süs” olan ayrılmıyordu.
- İkon kutuları (`av`) veriyi açıklamıyor, satıra hazır şablon hissi veriyordu.
- Mobilde üst kontroller çok yer kaplıyor; özellikle Piyasalar'da veri neredeyse ekranın ikinci yarısında başlıyordu.

### Ana ekran
- “Piyasa Nabzı” kartları veriyi değil kartı öne çıkarıyordu; sparkline küçük bir süs gibi duruyordu.
- Son Grafik şeridi, gerçek çalışma bağlamı yerine ikinci bir karttı.
- Takip listesinde ikon kutuları, yıldız ve pill'ler aynı görsel ağırlıktaydı; hiyerarşi zayıftı.

### Piyasalar
- Kontrol alanı fazla katmanlıydı: arama, segment, butonlar, breadth, presetler, meta satırı ve istatistikler üst üste yığılıyordu.
- Seçili istatistik altın blok olarak yanıyordu; bu, seçimden çok alarm gibi görünüyordu.
- Radar satırlarında skor, RSI ve hacim iyi fikirlerdi ama görsel olarak dağınık etiketlere dönüşüyordu.

### AI konsolu
- 01–04 numaralı kartlar dekoratifti; aslında bir sıra/aksiyon dizisi değil, komut listesiydi.
- Mesajlar ve zengin kartlar aynı kart diline indiği için “sohbet”, “rapor” ve “veri tablosu” birbirinden ayrılmıyordu.
- Skor halkası dekoratif bir göstergeydi; bileşenlerin diverge barları zaten daha dürüst bir veri gösterimiydi.

### Grafik ekranı
- Borsam chrome'u grafikle aynı seviyede yarışmıyordu; üst bilgi sıkışık, attribution içerik üstüne biniyordu.
- Vela'nın kendi görsel dili Borsam token'larına tam bağlanmadığı için ekran iki ürünün üst üste binmiş hissini veriyordu.

### Hareket
- Animasyonlar vardı ama her yerde benzer `viewIn/rowIn` hissi veriyordu. Better Motion'un “sıklık kararı verir” kuralı tam uygulanmamıştı.

## 3. v9 görsel yönü: Enstrüman Defteri

Borsam artık jenerik bir fintech kart demosu değil; **gece vardiyasında kullanılan bir piyasa enstrümanı** gibi görünmeli.

- **Tipografi:** IBM Plex Sans gövde; IBM Plex Mono yalnız kod, fiyat, zaman ve ölçüm için. Büyük fiyatlar sıkı tracking ile başrolde.
- **Renk:** Mürekkep grafit zemin, sıcak kâğıt açık tema, tek pirinç aksan. Yeşil/kırmızı yalnız yön için; mavi yalnız AI/analitik bağlamda.
- **Geometri:** Kart yerine defter satırları, cetvel çizgileri, ince dikey ayraçlar ve köşesi az yuvarlatılmış enstrüman plakaları.
- **Derinlik:** Gölge yalnız sheet/chat/attribution gibi gerçekten üstte duran katmanlarda. Yüzeyler birbirinden çizgi ve değer farkıyla ayrılır.
- **Veri:** Sparkline'da ilk fiyat referans çizgisi ve uç noktası; radar'da eşikli barlar; skor'da sıfır eksenli diverge barlar; MTF'de yön + RSI matrisi.
- **Ekran dilleri:**
  - Ana ekran = sabah bülteni / kotasyon defteri.
  - Piyasalar = tarama masası / yoğun veri tablosu.
  - AI = komut konsolu ve rapor kâğıdı.
  - Grafik = enstrüman kabini; chrome geri çekilir, mumlar konuşur.
- **Hareket:** Sık etkileşimde kısa ve ölçülü; yalnız ilk yükleme ve anlamlı durum değişiminde görünür hareket. Reduced-motion'da hareket yerine opacity.

## 4. Korunanlar

Ekran ID'leri, veri akışı, backend/API sözleşmeleri, Vela entegrasyonu, test edilen davranışlar ve işlevsel sınıf adlarının kritik kısmı korundu. Değişiklik görsel hiyerarşi, tipografi, yerleşim ritmi ve bileşen sunumunda; ürün mantığında değil.

## 5. Uygulama sonrası ölçüm (v8 → v9)

- `styles.css`: 1886 → 1955 satır; 669 satır diff (347 ekleme / 322 silme toplam patch'te). Token sayısı aynı (49) ama değerlerin tamamı yeni palete bağlandı.
- Keyframe: 14 → 13 (`ringIn` kaldırıldı; skor halkası cetvele dönüştü). Gradyan 6 → 7 (sparkline alan dolgusu). `box-shadow` beyanı 16 → 34: artışın tamamı `inset 0 0 0 1px` cetvel halkaları; yayılı gölge yalnız sheet/dialog/chat katmanlarında.
- Tipografi: gövde IBM Plex Sans, rakamsal yüzeyler IBM Plex Mono (@fontsource, latin + latin-ext). 10.5px altı yazı boyutu yok (testle kilitli).
- `main.js`: 92 satır görsel işaretleme (sparkline referans çizgisi + uç halkası, skor cetveli, komut listesi, resume plakası, tema geçiş kilidi). Veri akışı değişmedi.
- Testler: uygulama 327 koşu (325 pass / 0 fail / 2 skip), kök 133/133, `npm run build` temiz.
- Görsel QA: 390px ana ekran / piyasalar / grafik / AI + açık tema + indirimli hareket senaryoları (`artifacts/qa/`); v8 tabanları `artifacts/qa/v8-before/` altında.
- QA'da yakalanıp düzeltilen v9 kusurları: nabız kartında isim kırpılması, AI hub çubuğunun 390px'te taşması (≤480px'te iki satır), `#t-score` dokunma hedefi (34×32), Vela attribution'ın eksen etiketlerini örtmesi (bottom 30px).
