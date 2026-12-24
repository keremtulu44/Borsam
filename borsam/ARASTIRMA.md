# Rakip araştırması ve v3'e yansımaları (23 Aralık 2026)

Amaç: Borsam'ı "tek hisse grafiği"nden "BIST + altın/gümüş/döviz takip ve analiz istasyonuna"
çevirirken büyük oyuncuların hangi özellikleri standartlaştırdığını görmek.

## TradingView
- Çok varlıklı tek grafik ekranı; hisse, endeks, emtia ve döviz aynı sembol arama/listeden açılır.
- İzleme listesi canlı fiyat + % değişimle; listeden tıklayınca grafik anında değişir.
- Ekranlayıcı (screener): performans sütunları (1G/1H/1A...) ile tablo görünümü.
- Fiyat ve watchlist alarmları (seviye aşımı/kesişim), tek seferlik veya sürekli.
- 400+ yerli indikatör ve çizim araçları; indikatör paneli kategorilere ayrılır.
**Borsam'a yansıması:** Varlık şeridi (BIST 100 · Dolar · Gram · Ons · Gümüş · Euro), ana menüde
sparkline'lı takip listesi, "Günün tablosu" taraması, fiyat alarmları, kategorili indikatör paneli.

## Midas (Atlas)
- Piyasalar sayfasında BIST endeksleri, döviz ve altın tek bakışta.
- Ücretsiz çizim araçları + indikatörler + alarm kurma vurgusu; masaüstü Atlas'ta dolar/euro bazlı grafik.
**Borsam'a yansıması:** Altın/gümüş/doların BIST ile aynı vatandaşlığı; alarmın ücretsiz ve yerel olması.

## Fintables
- Canlı borsa izleme ekranı: Dolar/TL, Euro/TL, Brent, altın, BIST100/30 kartları.
- Hisse detayı, bilanço, getiri karşılaştırmaları, fiyat alarmı, sanal portföy.
**Borsam'a yansıması:** Açılışta piyasa kartları + "Piyasayı özetle"; performans karşılaştırması
(gram vs ons vs gümüş vs dolar) komutu.

## Canlı Borsa (TR uygulaması)
- BIST + döviz + Kapalıçarşı altını (gram/çeyrek...) tek uygulamada; fiyat alarmı; takip listesi ana sayfada.
**Borsam'a yansıması:** "altın aç" = gram altın varsayılanı; ons ve gümüş ayrı semboller.

## Bizim farklılaşmamız (rakiplerde yok denecek kadar az)
- Grafik üzerinde **Türkçe komutla** çalışan asistan: "destek çiz", "RSI ekle", "altını aç".
- Yapay zekânın gerçek tepe/dip noktalarından (P1, P2, SON) **hisseye özel çizim** yapması.
- Bağlamı uygulamanın hesapladığı (formasyon, FVG, order block, likidite) ve **teknik skor kartı**nı
  içeren AI yorumu; AI yoksa aynı hesapların yerel özeti (uygulama çökmez).
- Kendi AI filonuz (`/v1/ask`, ASK anahtarı) ile portföy verisi göndermeden kişisel kullanım.
