# Borsam v9 — Bağımsız Tasarım Denetimi (Senior Product Designer / Fintech Art Director)

Tarih: 2027-01-01 · Kapsam: `borsam/artifacts/qa/` altındaki gerçek v9 ekran görüntüleri (390px öncelikli, 1280px masaüstü, açık tema, sheet'ler, offline durumu). Bu rapor onay beklemektedir; kod değiştirilmedi.

Not: `home-390-light.png`, `ai-scorecard.png`, `chart-analysis.png`, `chart-indicators.png`, `sheet-*.png` görüntüleri son üç QA düzeltmesinden (AI hub taşması, `#t-score` hedefi, attribution konumu) hemen önceki derlemeden; ilgili yüzeylerde görünen kusurlar giderildi. Buna karşılık masaüstü nabız kırpılması (aşağıda) günceldir.

---

## 1. Verdict (özet hüküm)

v9, v8'in jenerik kart demosu hâlinden çıkmıştır; disiplinli, tutarlı, dürüst bir "operatör terminali"dir. **Ama premium değildir.** Premium, disiplin + **imza anı** demektir. v9'da disiplin var, imza yok. Ekranların hiçbiri "bu Borsam" dedirtmiyor; hepsi "iyi yapılmış koyu bir fintech tablosu" dedirtiyor. Ortalama puan: **5,7 / 10**.

v9'un asıl başarısı negatif: kötü şeyi kaldırdı. Asıl açığı pozitif: yerine konulması gereken özgün görsel buluşlar ya yarım (cetvel, referans çizgisi) ya hiç üretilmedi (hero veri bileşeni, özel grafik dili, motion imzası).

---

## 2. Ekran bazlı puanlama

Ölçüt anahtarı: **K** karakter/marka · **T** tipografi · **R** renk · **H** veri hiyerarşisi · **G** grafik/veri sunumu · **İ** ikonografi · **B** boşluk/hizalama · **D** derinlik · **P** profesyonellik · **M** mobil deneyim.

### 2.1 Ana dashboard (390px koyu) — 6,0/10
| K | T | R | H | G | İ | B | D | P | M |
|---|---|---|---|---|---|---|---|---|---|
| 5 | 7 | 6 | 6 | 6 | 6 | 7 | 5 | 6 | 7 |

- Güçlü: nabız defteri + paylaşılan cetvel çizgileri tutarlı; fiyat rakamları IBM Plex Mono ile başrolde; değişim hapı üstte.
- Zayıf: ekranda **odak yok**. Altı eşit nabız, eşit ağırlıklı izleme satırları, eşit plakalar — göz hiçbir yere inmiyor. Bloomberg'in bile bir "önemli fiyat"ı vardır; Revolut tek dev rakamla açılır. Borsam'da BIST 100 ile GÜMÜŞ aynı görsel ağırlıkta.
- Masaüstünde (1280) nabız isimleri hâlâ kırpılıyor ("BIST …", "USD/T…"): 390px'te düzeltildi, grid kolonlarında sürüyor. Bu, "bitti" denemez bir kusur.
- Takip satırındaki ikon kutuları (standart trend oku, `$`, yıldız) jenerik; satırın premium hissi ikon kutusuna değil, sayıların dizilişine bağlı — sayı dizilişi iyi ama satır hâlâ "liste" gibi duruyor, "defter" değil.
- Offline durumunda fiyatlar "•••" artı altta küçük bir "−" hapı olarak görünüyor; yarım bırakılmış bir iskelet hissi veriyor (bkz. Problem 4).

### 2.2 Piyasalar / Radar (390px) — 5,5/10
| K | T | R | H | G | İ | B | D | P | M |
|---|---|---|---|---|---|---|---|---|---|
| 5 | 6 | 6 | 7 | 5 | 5 | 6 | 5 | 6 | 6 |

- Güçlü: metrik ızgarası paylaşılan sınırlarla okunaklı; genişlik çubuğu artık yalın bir ölçek; radar satırında skor-merkezli kompozisyon net.
- Zayıf: ekranın yarısı kontroller (arama, segment, genişlik, filtre çipleri, metrikler); bilgi üçte bire sıkışıyor. Bloomberg yoğunluğu yok, Revolut sadeliği de yok — arada, kararsız bir yoğunluk.
- Radar skoru büyük yeşil rakam + altında kısa bar: cetvel motifi burada yarım kalmış. RSI/HACİM mikro barları iyi fikir ama etiketler ("RSI", "HACİM") değerlerin üstünde küçük gri metin olarak zayıf duruyor; hiyerarşi ters (etiket değeri boğuyor).
- "Bulut / Özel Filtre" satırı sağa yaslı iki metin düğmesi: profesyonel bir tarama masasında bu satır toolbar disiplinine sahip olmalı; burada "iki link" gibi duruyor.
- Filtre çip şeridi yatay kaydırılıyor; son çip yarı kesik ("Hacim ≥1,5…") — peek kabul edilebilir ama kesik metin premium hissettirmez.

### 2.3 AI analiz ekranı — 5,0/10
| K | T | R | H | G | İ | B | D | P | M |
|---|---|---|---|---|---|---|---|---|---|
| 4 | 6 | 5 | 5 | 6 | 6 | 5 | 4 | 5 | 6 |

- Güçlü: komut listesi satırları (numarasız, oklu) v8'in 01–04 kartlarından açıkça daha olgun; bağlam hapı (THYAO · Günlük) mono ile doğru yerde.
- Zayıf: ekranın alt yarısı boş. Karşılama, ekranın üst üçte birinde bitiyor; kullanıcı "konsola" değil "boş bir odaya" giriyor. Linear bunu yaşamaz: boşluk ya içerikle ya kasıtlı kompozisyonla dolar.
- Başlık "Teknik değerlendirme" 23px — iyi ama altında 13px açıklama üç satır; tipografik gerilim yok. Karşılamanın bir "poster anı" olabilirdi (büyük skor rakamı, büyük varlık kodu); şu an sıradan bir form başlığı.
- Kullanıcı balonu ("Teknik skorumu göster") kalın çerçeveli kocaman bir kutu: mesaj hiyerarşisi ters — kullanıcı mesajı, asistanın raporundan daha ağır görünüyor.
- Skor kartı (cetvel + diverge barlar) raporun en iyi parçası ama kart yine büyük yuvarlak bir kutu; "kartları kaldırdık" iddiası bu ekranda geri alınıyor. Cetvelin 40/65 çentikleri dolguyu 3 parçaya bölmüş görünüyor — pil göstergesi hissi.
- Çentiklerin içi boşken doluyken aynı görünmesi, skorun "neden 85" sorusunu cevaplamıyor; bileşen katkıları (Trend +20…) barlarıyla iyi ama görsel ritim tekdüze: dört aynı satır.

### 2.4 Grafik ekranı — 6,5/10 (en güçlü ekran)
| K | T | R | H | G | İ | B | D | P | M |
|---|---|---|---|---|---|---|---|---|---|
| 6 | 7 | 6 | 7 | 7 | 6 | 7 | 6 | 8 | 6 |

- Güçlü: chrome geri çekilmiş, mumlar konuşuyor; üst başlık mono ile terminal disiplininde; skor çipi, bant, zaman dilimi çubuğu ölçülü. Profesyonellik hissi en yüksek ekran bu.
- Zayıf: bu kalite büyük ölçüde **Vela motorunun** kalitesi; Borsam'ın kendi katkısı çerçeve. TradingView ile fark: crosshair okuma plakası yok (OHLCV değerleri grafiğin kendi sol üstünde küçük yeşil metin), son fiyat etiketi grafik motorunun, mum gövdeleri kalınlığı/kenar yumuşaklığı Borsam paletine bağlanmamış hissi veriyor.
- `#tape` bant mono ama isim/fiyat/değişim aynı ağırlıkta; bant okunmuyor, "akıyor" — Bloomberg bandında bile seçili sembol öne çıkar.
- Mobilde skor çipi büyütüldü (34×32) ama hâlâ başlık satırındaki en küçük doğrulanabilir öğe; parmakla basılabilirliği görsel olarak da ikna edici olmalı.

### 2.5 Takip ekranı (ana ekrandaki Takip Listem bölümü) — 5,5/10
| K | T | R | H | G | İ | B | D | P | M |
|---|---|---|---|---|---|---|---|---|---|
| 5 | 6 | 6 | 6 | 6 | 4 | 6 | 4 | 5 | 6 |

- Satır düzeni (ikon kutusu + isim/açıklama + sparkline + fiyat/hap + yıldız) işlevsel ve temiz; tabular diziliş iyi.
- Ama satır, premium bir "defter"den çok iyi bir uygulama listesi. İkon kutuları her satırda aynı trend oku (stok için) — ikonlar bilgi taşımıyor, süs. Yıldız kararı doğru ama dolu yıldız her satırda pirinç rengiyle bağırıyor; takip edilen/ edilmeyen ayrımı tek renge indirgenmiş.
- Sparkline'lar satır ortasında yüzer; baseline hizası ve min/maks noktaları yok. Fiyat ile sparkline arasında görsel ilişki zayıf (fiyat sağda, grafik ortada kopuk).

### 2.6 Ayarlar ve açılır paneller (sheet'ler) — 5,0/10
| K | T | R | H | G | İ | B | D | P | M |
|---|---|---|---|---|---|---|---|---|---|
| 4 | 6 | 5 | 5 | 3 | 6 | 5 | 6 | 5 | 6 |

- Sheet iskeleti (tutamak, başlık, kapat) tutarlı ve derinlik doğru katmanda. Sorun içerik: Ayarlar dev bir form kartı; "Bağlan" pirinç düğme ile alttaki üç bağlantı düğmesi aynı otoritede yarışıyor. MCP bölümü teknik madde işaretleri-yoğun bir duvar; hiyerarşi yok.
- İndikatörler sheet'i: bölüm etiketleri sağa yaslı ("HIZLI ORTALAMALAR") — solda küçük pirinç çentik, sağda etiket: asimetri kasıtlı görünmüyor, yanlış hizalama gibi duruyor. İndikatör satırlarında aç/kapa durumu görünür değil; satır düğme mi liste mi belirsiz.
- Çizim paleti: üstteki üç "özellik kartı" aynı şablonun üç kopyası (jenerik fintech kartı geri dönmüş). Araç ızgarasında her araç aynı açıklamayı taşıyor ("Grafiğe dokunarak noktaları yerleştir" ×N) — bu, tasarımın ikonu değil metni şişirdiğinin kanıtı.
- Derinlik doğru ama yüzeyler hep aynı: sheet içi kart, kart içi satır. Apple'ın katman disiplini (yalın grouped liste + ayraç) burada uygulanmamış.

### 2.7 Açık tema (390px) — 5,5/10
Sıcak kâğıt iyi bir fikir ve koyu temayla akraba; ama açık temada yeşil hap metinleri soluk, pirinç düğme ("Analiz") kahverengiye çalan tek nokta ve ekranla bağ kurmuyor. Açık tema şu an "koyu temanın negatifi" — kendi kimliği yok. (Bu görüntü düzeltme öncesi derlemeden; isim kırpılması 390px'te giderildi.)

---

## 3. Rakip kalite karşılaştırması (kopyalamadan, somut farklar)

- **Bloomberg Terminal:** Fark yoğunluk değil, **hiyerarşi disiplini**. Bloomberg'de her pikselin bir işi var; renk yalnız anlam taşır; hiçbir şey süs değildir. Borsam v9'da süslenen yerler var (nokta halkası sparkline ucu, pirinç çentikler) ama bilgi taşıyan yerler eksik (radar etiketleri, bant). Bloomberg'den alınacak ders: ekran başına "tek baskın veri + onu destekleyen cetveller".
- **TradingView:** Fark grafik motoru kalitesi (mum gövde kenarları, hacim profili, crosshair OHLC plakası, çizim araçlarının anında önizlemesi). Borsam'ın çizim paleti araçları isim+tekrarlı açıklama ile anlatıyor; TradingView ikonu **çizginin kendisinin minyatürü**. Borsam'ın farkı kapatabileceği yer tam burası: motor aynı kalsa da sunum dili (plate, etiket, araç glifleri) Borsam'a ait olabilir.
- **Revolut:** Fark tipografik özgüven ve **tek dev rakam**. Revolut ana ekranı bir bakiyeyi poster gibi sunar; güven, boşluk ve ölçekten gelir. Borsam'ın ana ekranında poster yok; her şey aynı ölçekte. Ders: imza ekranı = imza rakam.
- **Linear:** Fark tutarlılık + mikro etkileşim + boş durumlar. Linear'da boş ekran bile tasarlanmıştır (kısayol ipuçları, zarif iskelet). Borsam'ın offline "•••" durumu ve boş AI ekranı bu standardın altında.
- **Apple (HIG/finans uygulamaları):** Fark malzeme ve hareket hissi: grouped liste ayraçları, basınca fiziksel tepki, tipografinin Dynamic Type ile nefes alması, sheet'in yay fiziği. Borsam'ın sheet'leri görsel olarak doğru ama fiziksel hissi yok; press durumları sadece renk değişimi.

---

## 4. Dürüst sorulara dürüst cevaplar

1. **Enstrüman Defteri gerçekten özgün mü?** Hayır — henüz bir *yön*, bir *ürün* değil. "Defter satırı + cetvel çizgisi + mono rakam" kombinasyonu mevcut ama hiçbir ekran bu fikri sonuna kadar götürmüyor. Özgünlük iddia edilen yerde değil, üretilen buluşta olur: şu an buluşlar (referans çizgili sparkline, skor cetveli) ikincil öğelerde; ana ekranlar hâlâ jenerik düzenlerde.
2. **Her ekran fazla düz ve monoton hâle gelmiş mi?** Evet, kısmen. v8'in sahte çeşitliliği (her şey kart) gerçek monotonluk; v9'un tekdüzeliği (her şey ince çizgili satır) de monotonluk — daha asil bir monotonluk ama monotonluk. Ana ekran ile piyasalar ekranı aynı dokuda; AI karşılama ile ayarlar sheet'i aynı dokuda. Ekran dilleri farklı olacaktı; olmadı.
3. **Kartları kaldırmak kaliteyi artırdı mı, arayüzü metinsel mi yaptı?** İkisi de. Nabız defteri ve komut listesi kesin kazanç. Ama takip satırları, radar satırları ve sheet içerikleri metin ağırlıklı listelere indi; görsel işaretler (sparkline, bar) küçültüldükçe azaldı. Sonuç: daha dürüst, daha az premium. Premium listeler (Bloomberg watchlist, Apple Stocks) metni görsel işaretlerle dengeler.
4. **IBM Plex yeterince karakter kazandırdı mı?** Hayır. IBM Plex Sans, iyi bir **nötr** seçim; karakter taşımıyor. Karakter mono'dan geliyor ama mono yalnız rakamlarda ve orada da "tabular" görevinde. Başlık tipografisi hâlâ jenerik sans. IBM Plex karakteri ancak sıkı tracking + büyük ölçek + mono poster rakamıyla ortaya çıkar; v9 bunu yapmıyor.
5. **Grafikler TradingView kalitesine yaklaşabiliyor mu?** Motor seviyesinde hayır, sunum seviyesinde yaklaşılabilir ama yaklaşılmamış. Mumlar, eksenler, son fiyat etiketi Vela'nın; Borsam'ın katmanları (bant, başlık, dock) ölçülü ama TradingView'in OHLC plakası, araç önizleme glifleri, çizim-dayanıklılığı hissi yok.
6. **Veri satırları yeterince premium mu?** Hayır. Satırlar temiz ama "premium" olmanın şartı olan **bilgi yoğunluğu + hizalama disiplini + görsel işaret dengesi** üçlüsünün yalnız hizalaması tam. Satırda fiyat, değişim, sparkline var; hacim, gün aralığı, mini bant yok. Bloomberg satırı 3 katı bilgi taşır ve yine sakindir.
7. **Uygulamada güçlü bir görsel odak noktası var mı?** Hayır. Bu, v9'un en büyük eksiği. Hiçbir ekranın "burası"ı yok. Gözün ilk ineceği yer, en büyük rakamın olduğu yer olmalı; v9'da en büyük rakamlar (nabız fiyatları) altı eşit hücreye dağıtılmış.
8. **Animasyonlar hissediliyor mu, yoksa sadece teknik olarak mı mevcut?** İkinci şık. Değişim flaşı, sparkline çizimi, satır girişleri teknik olarak var ama **imza hareket** yok. Hiçbir hareket "Borsam hareketi" değil; hepsi herhangi bir uygulamanın fade/rise'ı. Kullanıcı gözle fark etmez; hisseder — ve şu an hissetmiyor.

---

## 5. En önemli 10 tasarım problemi

1. **Odak noktası yokluğu.** Ana ekran, piyasalar, AI — hiçbirinde baskın tek veri öğesi yok. Göz geziniyor, inmiyor.
2. **Ekran dilleri ayrışmadı.** "Dört farklı ekran dili" hedefi gerçekleşmedi; her ekran aynı ince-çizgili liste dokusunda.
3. **Masaüstü kompozisyon yok.** 1280px'te mobil kolonun genişlemiş hâli; terminal genişliği kullanılmıyor ve nabız isimleri kolonlarda kırpılıyor.
4. **Durumlar tasarlanmamış.** Offline "•••" yer tutucuları, boş AI ekranının ölü boşluğu, iskelet hapların garip "−" izleri — boş/durum anları en az ana ekran kadar tasarlanmalıydı.
5. **Çizim paleti metin şişirmesi.** Aynı açıklamanın her araçta tekrarı; araç gliflerinin çizimin minyatürü olmaması. En "araçsal" yüzey en metinsel.
6. **Radar/Piyasalar kontrol ağırlığı.** Kontroller bilgi alanını eziyor; toolbar disiplini yok, "Bulut / Özel Filtre" link gibi duruyor.
7. **Skor cetveli yarı buluş.** Çentikler dolguyu parçalıyor, "neden bu skor" sorusu görsel olarak cevaplanmıyor; bileşen katkıları tekdüze satırlar.
8. **İkonografi bilgi taşımıyor.** Takip satırı ikonları dekoratif; yıldız tüm satırlarda aynı pirinç ağırlıkta; AI hub ikonları (grafik, çöp) minimal ama kimliksiz.
9. **Tipografik karakter eksikliği.** Başlıklar jenerik sans; IBM Plex'in gücü (sıkı, teknik, büyük) kullanılmıyor. Karşılama ekranı poster fırsatını kaçırıyor.
10. **Hareket imzası yok.** Fade/rise/flash teknik olarak mevcut, deneyimsel olarak yok. Press hissi, sayı geçişi, sayfa geçişi "Borsam" demiyor.

---

## 6. En değerli 10+ iyileştirme önerisi (renk değişikliği değil, buluş)

1. **İmza hero: "Günün Cetveli".** Ana ekranın tepesine BIST 100 için tek baskın bileşen: dev mono kapanış fiyatı + gün içi aralık cetveli (düşük—açılış—kapanış işaretleri, iğne) + sparkline'ın büyütülmüş hâli. Altı eşit nabız, bu hero'nun altında ince bant olarak ikincilleşsin. (Revolut'un tek rakamı + Bloomberg'in aralık cetveli, Borsam yorumu.)
2. **OHLC mini-candleshump sparkline.** Takip satırlarındaki düz çizgi yerine minyatür mum şeridi + altında hacim mikro-barları. Satır görsel işareti 2 katına çıkar, "metinsel liste" hissi kırılır. Veri zaten var (sparkCache barları).
3. **Radar "sıralama cetveli".** Skor rakamının altına yüzde dilimi işaretli (P25/P50/P75 çentikli) ince cetvel + percentile iğnesi. "97" tek başına kuru bir sayı; cetvel onu bağlama oturtur.
4. **Skor kartını "katkı şelalesi"ne çevir.** Diverge barlar yerine: 0 ekseninden başlayan, bileşen katkılarıyla basamaklanan (waterfall) tek akış + uçta toplam iğnesi. "Neden 85" tek bakışta okunur. Cetvel çentikleri kalkar, iğne kalır.
5. **AI karşılamayı poster yap.** Büyük varlık kodu (örn. 56px THYAO) + yanında dev skor rakamı (varsa) + altında komut listesi. Boşluk sorununun cevabı içerik değil kompozisyon: poster üstte, komutlar altta.
6. **Çizim araç glifleri = çizimin minyatürü.** Her araç ikonu, o aracın grafikte nasıl görüneceğini çizen gerçek birer minyatür olsun (trend çizgisi eğimiyle, ışın oku yönüyle). Tekrarlı açıklamalar kalkar; palet görsel taranabilirlik kazanır. İkon disiplinine uygun, özgün.
7. **Grafik üstü OHLC plakası.** Crosshair/hover'da sol üste sabitlenen, mono alanlarla dolu küçük plaka: O H L C Δ Hacim. TradingView'in en iyi fikrinin Borsam cetvel diliyle yorumu; motor değişmeden katman eklenir.
8. **Bantta seçili sembol disiplini.** `#tape` içinde grafiği açık sembol pirinç işaretli ve tam opak; diğerleri soluk. Bant "akmak"tan "okunmaya" döner.
9. **Hareket imzası: "iğne titremesi".** Fiyat güncellemesinde rakamın son hanesi tek karelik vurgu + sparkline ucunda halka nabzı (zaten tohum hâlinde var). Sayfa geçişinde cetvel çizgisi üstten çizilir gibi belirme. Az, tekrarlı, ayırt edici.
10. **Durumları posterle.** Offline/boş ekranlar için tasarlanmış durum bileşenleri: cetvel çizgileriyle çizilmiş "hat yok" şeması + tek eylem düğmesi. "•••" yer tutucuları silinir.
11. **Masaüstü terminal ızgarası.** ≥1024px'te: solda takip listesi, merkezde nabız defteri, sağda radar özeti — mobil kolonu uzatmak yerine gerçek terminal kompozisyonu. Nabız isim kırpılması da bu ızgarada çözülür.
12. **Marka glifi: mum-tick "B".** Logo kutusundaki jenerik çubuk ikonu yerine, dört mum gövdesinden kurulu özel "B" glifi; favicon/uygulama ikonu/stash durumlarında aynı glif. Brass yalnız bu glif + birincil eylemde. Kimlik, üçüncü bakışta değil birinci bakışta tanınır.

---

## 7. Önerilen yeni görsel yön

**"Defter & İğne" (Ledger & Needle).**

v9'un doğru çekirdeği (defter, cetvel, mono rakam, pirinç tek aksan) korunur; üstüne eksik katman eklenir:

- **İğne motifi her yerde:** aralık cetvelinde, skor iğnesinde, radar percentile işaretinde, sparkline uç halkasında — tek bir görsel kelime, tüm ekranlarda. Özgünlük şemadan değil, tekrar eden icattan doğar.
- **Ekran başına tek poster:** Ana ekran = BIST hero; Piyasalar = genişlik yayı; AI = skor posteri; Grafik = mumlar. Her ekranın bir "burası"ı var, gerisi onun cetveli.
- **Renk anları:** v9'un puslu tekdüzeliği yerine, ekranda tam bir kez güçlü renk (BIST hero'da yön rengi, genişlikte yeşil/kırmızı kütle). Az ama kararlı.
- **Hareket:** iğne titremesi + cetvel çizim belirme. Başka hiçbir şey hareket etmez.

Bu yön, "Enstrüman Defteri"nin ikinci perdesidir; revizyon değil, tamamlamadır.

---

## 8. Gerçekten kullanılması gereken skill'ler ve nedenleri

Önceki aşamada beş skill'in dosya içeriği okundu ve uygulandı; kullanım gerçek ama bazı yerlerde yüzeysel kaldı (özellikle grafik sunumu ve hareket imzası). Onay verirseniz aşağıdaki gibi, görev bazlı ve gerçekten uygulanacak şekilde kullanılmalıdır:

- **Impeccable (Operate modu + craft-floor):** Neden — "kartları kaldır, jenerik olma" eleştirisini asıl üreten çerçeve bu. İkinci perdede ekran bazlı "poster + cetvel" kompozisyonlarını ve durum tasarımlarını bunun üzerinden eleştirel süzgeçten geçirmek için.
- **Data Visualization:** Neden — yeni buluşların (OHLC sparkline, sıralama cetveli, katkı şelalesi, aralık cetveli) encoding hiyerarşisine uygunluğunu denetlemek için. Renk tek başına asla; konum/uzunluk önce.
- **Better Motion:** Neden — "iğne titremesi" gibi imza mikro hareketin sıklık/duration kurallarına oturtulması ve her şeyi hareket ettirmeme disiplini için.
- **Mobile Design:** Neden — yeni poster bileşenlerinin dokunma hedefleri, alt güvenli alan ve platform sheet davranışlarıyla çakışmaması için.
- **UI/UX Pro Max:** Neden — token disiplini ve teslim öncesi kontrol listesi (kontrast, hedef boyutu, ikon tutarlılığı, tipografi tabanı) için. En az yaratıcı, en çok denetçi rolü.

Kullanılmayacak olan: bu aşamada yeni bir "trend" skill'i aramak. Sorun kaynak yokluğu değil, mevcut ilkelerin sonuna kadar uygulanmamış olması.

---

## 9. Karar beklentisi

Bu rapor onaylanmadan hiçbir uygulama değişikliği yapılmayacaktır. Onay hâlinde önerilen sıra: (1) Ana ekran hero + OHLC sparkline, (2) AI poster karşılama + skor şelalesi, (3) Piyasalar cetvelleri + toolbar disiplini, (4) Grafik OHLC plakası + bant disiplini, (5) Çizim glifleri, (6) Durumlar + masaüstü ızgara, (7) Hareket imzası. Her adımda 390px ekran görüntüleriyle v9 tabanına karşı karşılaştırma ve testler koşulur.
