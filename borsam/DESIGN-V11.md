# Borsam v11 — Dark Data Editorial

Tarih: 2027-01-01 · Yön: **D — Data Editorial**, koyu tema öncelikli.
Önceki denetim: `DESIGN-V9-AUDIT.md`; v10 uygulaması: `DESIGN-V10.md`.

## 1. Mimari ve ekranlar (mevcut durum)

- Tek sayfa uygulama (`borsam/index.html` + `src/main.js` ~5.600 satır render orkestrasyonu);
  dört görünümlü kabuk: Ana, Piyasalar, AI, Grafik + `#dock` + sheet/dialog katmanları.
- Grafik motoru Vela (Canvas); Borsam katmanı başlık/bant/mbar/dock ve dokunmatik çizim paleti.
- Veri: Yahoo üzerinden `quoteAsset`/`barsOf`, `sparkCache` (5 dk), skor/MTF `scorecard.js` saf fonksiyonları.
- Testler: happy-dom DOM sözleşmeleri + CSS desenleri (327 uygulama / 133 kök).

## 2. v10 neden hâlâ "yapay zekâ ürünü" gibi duruyor?

v10 disiplinli ama **envanter şişirmesi** yaptı: her ekrana bir cetvel, bir iğne, bir gösterge eklendi.
Sonuçlar:

- **Süs geometrisi bilgi taşımıyor:** hero gün-aralığı cetveli, radar yüzde dilimi cetveli,
  skor cetveli çentikleri — üç ayrı "ölçüm oyuncağı", hiçbiri okuma hızını artırmıyor.
- **Tipografi tek sesli:** her şey Plex Sans/Mono; başlıklar gazete başlığı gibi değil,
  uygulama etiketi gibi. Editoryal karakter sans içinde üretilmez.
- **Pirinç her yerde:** vurgu rengi "az ama kararlı" değil; çentik, iğne, çizgi, hap, düğme…
  her yerde olduğu için hiçbir yerde anlam taşımıyor.
- **Açık maviye kayan grafit + neon sinyal renkleri** terminal/tech hissi veriyor;
  mürekkep/kâğıt hissi yok. Yeşil `#35c98d` ekranda parlıyor.
- **Gauges klişesi:** genişlik yayı klasik dashboard göstergesi; veri yerine
  "gösterge" okunuyor.
- **Hero hâlâ kutu:** kenarlıklı, gölgeli bir plaka — gazetenin manşeti değil, kart.

## 3. Korunan güçlü taraflar

- Mono tabular rakam disiplini ve sapma flaşı (anlamlı hareket).
- Defter hairline'ları ve paylaşılan sınırlar (nabız, takip satırları).
- Mum-şerit sparkline'ların kodlaması (konum+uzunluk+renk).
- Skor şelalesinin dürüstlüğü → sadeleştirilerek araştırma özetine taşınır.
- Bant/mbar/dock chrome disiplini, palet ipuçları + çapa noktaları.
- Tema geçiş kilidi, reduced-motion kuralı, dokunma hedefleri.

## 4. Yeni tasarım sistemi — "Data Editorial"

**Tipografi (üç ses):**
- **Source Serif 4** — başlıklar: marka adı, bölüm başlıkları, AI hükmü, sheet başlıkları,
  poster kodu. Büyük, sıkı, cümle düzeni. Editoryal imza budur.
- **IBM Plex Sans** — gövde ve ikincil bilgi.
- **IBM Plex Mono** — fiyat, yüzde, kod, tarih (dateline) ve ölçüm.
Ölçek farkı bilinçli: hero fiyat 54px, poster kodu serif 44px, skor rakamı 54px mono;
ikincil bilgi 10,5–11,5px sakin gri.

**Renk (mürekkep ve kâğıt):** maviye kayan grafit → sıcak mürekkep siyahı
(`#0e0d0b` zemin, sıcak yüzey basamakları), kırık beyaz metin (`#f0ead9` ailesi),
sinyal renkleri pastel-neon değil soluk: yukarı `#4da97f`, aşağı `#dd7a68`.
Tek vurgu: pirinç `#c9a45e` — artık yalnız marka, aktif seçim, birincil eylem ve
odakta; çentik/iğne süslemesi yok.

**Kompozisyon kuralları:**
- Ekran başına tek poster (ana ekran: BIST manşeti; AI: skor posteri; piyasalar: genişlik).
- Kutu yerine hairline ve boşluk; gölge yalnız gerçekten üstte duran katmanda.
- Her gösterge veriyi taşımalı; taşımıyorsa silinir (cetveller, iğneler, yaylar gitti).
- Veri anotasyonu geometri yerine metinle: hero'da düşük/yüksek değerleri grafik altında.
- Ekranlar aynı aileden, farklı kompozisyonda: manşet / tablo / araştırma özeti / kabin.

**Hareket:** yalnız anlamlı hareket — grafik çizimi, değer flaşı, sheet yay fiziği,
150ms etkileşim geçişleri. Sürekli dekoratif animasyon yok (spark halkası nabzı ve
çentik büyümesi kaldırıldı).

## 5. Ekran kompozisyonları

- **Ana:** gazete ön sayfası — tarih satırı (dateline), dev BIST manşeti (değişim
  rakamı fiyatın yanında), tam genişlik çizgi grafik + düşük/yüksek anotasyonları;
  altında nabız tablosu ve takip listesi hairline'larla. Hero kutusu yok.
- **Piyasalar:** tipografik genişlik (büyük sayımlar + ince oransal şerit), radar
  lig tablosu (sıra numarası + büyük skor + ince skor şeridi; mikro barlar ve
  yüzde cetveli yok).
- **AI:** araştırma masası — serif hüküm başlığı, dev skor, tek divergan katkı
  şeridi ve bileşen satırları (metin ağırlıklı, izsiz).
- **Grafik:** kabin sakinleşir — serif varlık kodu, metinsel bant (arka plansız
  aktif altı çizgi), çizgisiz dock glifleri (yalnız giriş kutulu kalır).
- **Sheet'ler:** serif başlık, düz hairline kartlar, gruplu satırlar.

## 6. Skill dayanakları

- **Data Visualization:** doğrudan etiketleme ve anotasyon (hero düşük/yüksek),
  konum/uzunluk önce; hacim mikro-barları kaldırıldı (küçük boyutta gürültü).
- **Impeccable (craft-floor):** aynı şablon tekrarları, dekoratif göstergeler ve
  "her yerde aynı başlık+açıklama+kart" düzenine karşı — ekranlar ayrıştırıldı.
- **Better Motion:** sürekli animasyon yasağı, 150ms etkileşim, tek seferlik
  çizim animasyonları; reduced-motion opacity fallback.
- **Mobile Design:** dokunma hedefleri ve durum tasarımları korundu.
- **UI/UX Pro Max:** token disiplini; pirinç kullanımının rasyonlanması.

## 7. Korunanlar

Backend/API/veri akışı, Vela motoru ve attribution, ekran ID'leri, dokunmatik çizim
modeli, test edilen davranış sözleşmeleri (değerler ve akışlar; sunum geometrisi
bilinçli değişen sözleşmeler güncellenir).

## 8. Doğrulama (2027-01-01)

- Ölçümler: hero fiyat 54px, marka "Source Serif 4", tarih satırı "1 Ocak Cuma",
  anotasyonlar "Düşük 212,39 / Yüksek 218,64"; skor şeridi segmentleri
  `up %70,6` (Trend +12), `down %29,4` (Momentum −5); genişlik şeridi
  `63,3 / 3,3 / 33,3`; radar sıra no "01"; mobil taşma 0.
- Testler: uygulama 327 koşu / 325 geçer / 0 hatalı / 2 atlandı; kök 133/133.
  Değişen sunum sözleşmeleri (yay→şerit, cetvel→şerit, şelale→divergan şerit,
  meta rengi) bilinçli güncellendi; veri sözlüğü davranışları korundu.
- Tam QA (`qa.mjs`): 10 ekran, seçici hatası yok; çevrimdışı senaryo yalnızca
  beklenen 503'leri üretiyor; reduced-motion süreleri 1e-06s.
- Ekran görüntülerinde kontrol edildi: ana (390/1280), AI karşılama + skor kartı,
  piyasalar, grafik, açık tema, çevrimdışı ana ekran.
- Bilinen artık: Vela mum/bant renkleri paket preset'i (`#089981` ailesi);
  workspace seviyesinde renk seçeneği bulunamadığı için motorun kendi
  kimliğiyle bırakıldı (stil sözleşmesi değiştirilmedi).
