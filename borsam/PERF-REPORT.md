# Borsam — Performans ve Kararlılık Raporu (2027-01-01)

Yöntem: §10 sırası — önce statik denetim + başsız Chromium ölçümü (4× CPU throttle,
mock Yahoo, deterministic veri), sonra kanıta dayalı düzeltme, aynı ölçümlerle
önce/sonra karşılaştırması. Fiziksel cihaz bu ortamda yok; cihazla ilgili her madde
"doğrulanmadı" olarak işaretlidir. Ölçülmeyen iyileşme raporlanmamıştır.

## 1. Tespit edilen önemli sorunlar (öncelik sırasıyla)

1. **Açılış istek fırtınası (büyük takip listesi):** `makeWatchRow` her satır için
   anında kota + 30 mum isteği çıkarıyordu. 120 satırlık listede DOM'a hazır olma
   3.427ms, ~240 istek, 9.454 DOM düğümü. Gerçek ağda bu, açılışta saniyelerce
   kuyruk + ana iş parçacığı baskısı demek.
2. **Global hata yüzeyi yoktu:** `window.onerror`/`unhandledrejection` dinleyicisi
   hiç yoktu; yakalanmamış reddetmeler sessizce kayboluyor, bazı akışlar
   (ör. grafik açılışı) sonsuz iskelet durumunda takılabiliyordu.
3. **Sınırsız bellek yapıları:** `sparkCache` (eklenen her sembol sonsuza dek),
   `tapeQuotes`, `quoteCache` (yahoo.js) ve `etagCache` (rest.js) hiç budanmıyordu;
   `barsCache` tavanı 240 seriydi.
4. **Kalıcı spark anlık görüntüsü yoktu:** Her açılışta takip satırları ve hero,
   ağ dönene kadar iskelet bekliyordu; dün bakılan veri bugün de sıfırdan isteniyordu.
5. **Vela ilk açılış maliyeti kritik yoldaydı:** 1,6 MB workspace + 252 KB chunk +
   locale ayrıştırması ilk grafik tıklamasında yapılıyordu.
6. **DPR sınırı yoktu:** Yüksek çözünürlüklü telefonda grafik canvas'ı cihazın tam
   DPR'si ile rasterize ediliyor (örn. DPR 3'te 390px genişlik = 1.170px arka plan).
7. **Grafik longtask'ları Vela içinden geliyor:** 4× throttle profilinde grafik
   açılışı+pan süresinin ~%47'si CPU; tepede Vela workspace fonksiyonları var,
   bizim katmanımız ilk 18'de yok. Yani grafik donmasının ana kaynağı bizim
   kodumuz değil, motorun kendi çizim döngüsü (lokalden değiştirilemez).
8. **Yardımcı bulgular:** Cursor rAF döngüsü sürekli değil (yalnız kayma animasyonu);
   tarama 4 eşzamanlı parçalı çalışıyor (senkron blok yok); istek dedup ve ETag
   zinciri zaten vardı; 60sn/30sn aralıkları `document.hidden` korumalıydı.

## 2. Çökme nedenleri ve çözümleri

Headless koşuların hiçbirinde sayfa hatası üretilmedi (tüm QA senaryoları temiz).
Statik denetimde bulunan kırılgan noktalar ve düzeltmeleri:

- `ensureChart` red durumunda `chartBooting` finally ile sıfırlanıyordu (mevcut,
  doğrulandı); eşzamanlı ikinci çağrı reddi alıp üst katmana taşıyordu ancak üst
  katmanların hepsinde toast yolu vardı. Yeni global bildirim (madde 2) kalan
  sessiz yolları da görünür kılıyor: konsola `[borsam]` etiketiyle yazılır,
  kullanıcıya dakikada en fazla 3, 10 sn arayla ölçülü toast.
- Çözüm hataları `try/catch` ile gizlenmedi; kaynaklar giderildi (madde 1, 3–6).

## 3. Yapılan mimari değişiklikler

- **Satır işi erteleme:** Takip satırlarının kota ve mum işleri IntersectionObserver
  + capture-fazlı kaydırma süpürmesine bağlandı. Yalnız görüntüye yakın satırlar
  (500px pay) ağa çıkar; kalanlar yaklaştıkça dolar. Kare başına en fazla 2 iş;
  kayıt sırası DOM sırası olduğu için süpürme önden tarar. Observer yoksa işler
  anında çalışır (test ortamı uyumlu). Kopuk öğelerin işleri elenir.
- **Kalıcı spark anlık görüntüsü (SWR):** Son 30 günlük mumlar `borsam.sparkSnap.v1`
  altında (en fazla 150 sembol, 7 gün TTL, ~290 KB tavan) saklanır. Açılışta hero
  ve yakın satırlar eski mumla boyanır; taze veri gelince değişir. Sayılar her
  zaman canlı kotasyondan; görüntü en fazla bir önceki kapanışı yansıtır.
- **Cache sınırları:** sparkCache 240 (FIFO), tapeQuotes/prevTape 512→256 budama,
  quoteCache 512, etagCache 512, barsCache 240→160.
- **Vela ısınması:** `requestIdleCallback` ile workspace/plugin chunk'ları ilk
  grafik açılışından önce idle'da yüklenir (veri tasarrufu açıksa atlanır).
- **DPR sınırı:** `maxDevicePixelRatio: 2.5` workspace seçeneği eklendi.
- **content-visibility:** `.wrow` satırları (radar satırları dahil) ekran dışı
  içerik çizimini atlar; yakınlık ölçümü bu yüzden rect yerine offset zinciriyle
  yapılıyor (atlanan öğelerin rect'i 0 döner — ilk sürümde bu, 3. saniyede istek
  sürüsüne yol açtı, düzeltildi).
- **capacitor.config** arka plan rengi v11 paletine eşitlendi (`#0e0d0b`).

## 4. Bellek optimizasyonları

Sınırsız dört Map'e FIFO tavanı geldi; barsCache çalışma kümesini aşan kısmı
(240→160 seri) attı. DOM: ertelenmiş spark'lar sayesinde açılışta 120 satırda
9.454 → ~3.600 düğüm. Uzun süreli oturumda yeni longtask birikimi ölçülmedi
(45 sn soak: +1 longtask, her iki sürümde de aynı).

## 5. Grafik optimizasyonları

- Isınma: ilk canvas'a geliş süresi 4× throttle profilinde 1.568ms → 1.077ms
  (farklı sondalar; yön ve büyüklük tutarlı, chunk'ların idle'da indiği resource
  timing ile doğrulandı).
- DPR 2.5 sınırı doğrulandı: DPR 3 bağlamında canvas en-boy oranı tam 2,5 ölçüldü
  (975px yerine 1.170px) → raster pikselinde ~%31 azalma.
- Pan performansı değişmedi (56fps, p95 33ms @4×): profil maliyeti Vela içinde
  topladığından bizim katmandan azaltılamadı. `bars: 500` ve `liveBar: 0` korundu;
  görüntü kalitesi düşürülmedi.
- Grafik gizliyken bizim katmanda periyodik iş yok (30sn başlık yenilemesi yalnız
  grafik görünümünde ve görünürken çalışıyor).

## 6. API ve cache optimizasyonları

Mevcut zincir (REST ETag → TV → Yahoo → bellek) ve istek dedup korundu. Eklenen:
isteklerin *başlangıcı* ertelendiği için 120 satırlık açılışta 240 → ~56 istek;
anlık görüntü doğru veri tazeliğini korur (sayılar canlı, mum ≤1 kapanış eski ve
hemen tazelenir). Tarama ve bant tazeleme ritimleri değiştirilmedi.

## 7. Mobil cihaz optimizasyonları

- AndroidManifest gözden geçirildi: `configChanges` tam (döndürme aktiviteyi
  yeniden kurmuyor), `hardwareAccelerated` varsayılanı açık, `largeHeap` ayarsız.
  Native değişiklik yapılmadı — cihaz kanıtı olmadan ayar değiştirmek spekülasyon olurdu.
- Isınma işi `connection.saveData` ve görünürlük korumalarına saygılı; arka planda
  yeni periyodik iş eklenmedi.

## 8. Önce / Sonra ölçümleri (4× CPU throttle, başsız Chromium, mock veri)

| Ölçüm | Önce | Sonra | Not |
|---|---|---|---|
| 120 satır takip DOM'a hazır olma | 3.427ms | ~1.060ms | aynı betik |
| Açılışta Yahoo isteği (hazır anında) | ~240 | ~56 | anlık-görüntü/erteleme |
| Açılış DOM düğümü (120 satır) | 9.454 | ~3.600 | ertelenmiş spark |
| İkinci açılışta hero sparkı boyalı | hayır (ağ bekleniyor) | evet (+400ms'de) | anlık görüntü |
| Grafik ilk canvas (4×) | 1.568ms | 1.077ms | farklı sondalar, ısınma doğrulandı |
| Canvas arka planı (DPR 3) | 1.170px | 975px | oran tam 2,5 ölçüldü |
| Ana ekran scroll (6 satır, kapsayıcı) | — | 54fps, p95 17ms | ilk baz pencereyi kaydırdığı için geçersizdi, düzeltildi |
| Grafik pan (4×) | 56fps, p95 33ms | 56fps, p95 33ms | maliyet Vela içinde |
| Yükleme longtask | 3 adet / 390ms | 3 adet / 424ms | değişmedi |
| 45sn soak yeni longtask | +1 | +1 | değişmedi |

İstek sürüsü hatası ara ölçümde yakalandı (rect=0 → 173 istek), offset-tabanlı
yakınlıkla 63'e indi; tablo bu düzeltilmiş hâlidir.

## 9. Test sonuçları

- Uygulama: 328 koşu / 326 geçer / 0 hatalı / 2 atlandı (yeni performans sözleşme
  testi eklendi: erteleme, anlık görüntü, DPR, ısınma, hata bildirimi, cache sınırı).
- Kök: 133/133. Tam QA: 8 ekran grubu, 0 hata, 0 başarısız seçici; reduced-motion
  süreleri 1e-06s; çevrimdışı/boş durumlar temiz.

## 10. Bilinen kalan sorunlar

- Vela iç çizim maliyeti: pan ve açılış longtask'ları motorun kendi döngüsünden;
  workspace seviyesinde azaltma anahtarı bulunamadı (motor güncellenene dek böyle).
- Sentetik en-kötü durum: anında yanıt veren mock ağ + 6.000px/sn fling ile
  boyama sırasında kareler hâlâ düşüyor (başsız yazılım raster; gerçek ağ gecikmesi
  istekleri doğal olarak yayar). Kare başına 2 iş sınırı bunu sınırlıyor ama kaldırmıyor.
- Masaüstü hero sparkline geniş ekranda basık kalıyor (önceki sürümden miras).

## 11. Fiziksel cihazda doğrulanmamış konular

Samsung S24 FE / WebView GPU raster, termal kısılma, gerçek Yahoo/REST gecikmeleri,
cihazda bellek büyümesi (başsızda `performance.memory` güvenilmez çıktı — düz 9,5MB
raporladı, kanıt olarak kullanılmadı), soğuk açılışta diskten okuma süreleri ve
arka plan yaşam döngüsü davranışları. Bunlar için telefona kurulu APK üzerinde
Perfetto/Chrome DevTools ile tekrar ölçüm gerekir; bu turda ölçüldüğü iddia edilmiyor.
