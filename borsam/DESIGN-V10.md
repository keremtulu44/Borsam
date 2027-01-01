# Borsam v10 — "Defter & İğne" (Ledger & Needle)

Tarih: 2027-01-01 · Önceki denetim: `DESIGN-V9-AUDIT.md` (v9 ort. 5,7/10, onaylı rapor)
Kapsam: v9 defter çekirdeği korundu; üstüne iğne motifi + ekran başına tek poster veri eklendi.
Backend, API, veri akışı, ekran ID'leri ve Vela entegrasyonu değişmedi.

## Uygulama sırası ve buluşlar

1. **Ana ekran — "Günün Cetveli" hero.** BIST 100 tek baskın odak: 42px mono fiyat,
   büyütülmüş eğri (başlangıç referans çizgisi + uç halkası), altında gün aralığı
   cetveli (son günlük barın düşük/açılış/yüksek değerleri; açılış çentiği ve
   güncel fiyatı aralığa yerleştiren pirinç iğne). Veri `sparkCache`/son bar;
   kotasyon aralık dışındaysa iğne son kapanışa düşer (savunma).
   **Takip satırları OHLC mum-şeridine geçti** (`makeCandleSparkSvg`): gövde+fitil
   konum, yön renk, hacim mikro-barlarıyla boy — üçlü kodlama.
2. **AI — poster karşılama + skor şelalesi.** Karşılama artık büyük varlık kodu +
   dev skor rakamı posteri; skor barlar yüklenince DOM yeniden kurulmadan dolar.
   Skor kartı: diverge barlar yerine **katkı şelalesi** (bileşenler kümülatif
   basamaklar, ortak sıfır ekseni), cetvel çentikleri yerine **iğne**.
3. **Piyasalar — genişlik yayı + sıralama cetveli + toolbar.** Düz genişlik çubuğu
   yarım yay oldu (up/flat/down segmentleri yay uzunluğuyla, merkezde % etiketi).
   Radar satırında skorun altına çeyrek çentikli **sıralama cetveli**: iğne, hissenin
   skor yüzdelik dilimini gösterir (başlık ipucuyla). "Bulut/Özel Filtre" linkleri
   sınırlı toolbar çiplerine dönüştü. Render hatası render'da yakalandı: parametre
   adı `pct`, import edilen yüzde formatlayıcısını gölgeliyordu (`pctile` düzeltmesi).
4. **Grafik — OHLC şeridi + bant disiplini.** Başlık altına son mumun
   A/Y/D/K/Hacim özeti şeridi (Vela legend'ıyla çakışmadan chrome'da yaşar).
   Bantta açık sembol tam opak + pirinç, diğerleri %62 opak.
5. **Çizim paleti — araca özel ipuçları + çapa noktalı glifler.** Her aracın tekrarlı
   genel açıklaması yerine araca özel tek satır (`TOOL_HINTS`, ~70 araç). Gliflerin
   uçlarına pirinç çapa noktaları (`TOOL_ANCHORS`): araç, grafikte tutulacağı
   yerlerden tanınır. Üçüncü özellik kartı nötrleşti (AI kartları pirinç kaldı).
   Bozuk `iconstamp` yolu düzeltildi.
6. **Durumlar + masaüstü.** Offline iskeletler nötr çubuklara çevrildi
   (`skelBar`: yalnız opaklık nabzı; eski `skelPulse` pirinç renge dönüyordu),
   takip satırı iskeletleri hizalı fiyat/hap çubukları oldu, verisiz hero
   sıkışıyor (ruler/spark gizli). `.sect` flex sorunu düzeltildi (rozetsiz grup
   etiketleri sağa kaçıyordu — render'da yakalandı). ≥1100px'te ana ekran iki
   kolon terminal düzeni (nabız+resume sol, takip sağ); mobilde `display:contents`.
7. **Hareket imzası.** İğneler yay benzeri overshoot bezier ile oturur
   (gauge 700ms, hero 650ms, radar 500ms); sparkline uç halkası nabız atar;
   görünüm girişinde pirinç bölüm çentikleri cetvel gibi büyür (`tickGrow`).
   Reduced-motion küresel kuralı korundu (opacity'e düşüş).

## Marka

Yeni glif: mum-tick'li "B" monogramı (gövde + iki kavis + solda cetvel çentikleri).
Pirinç yalnız glif, iğneler ve birincil eylemlerde.

## Skill doğrulaması (dosyalar okundu, kararlar bunlara dayandı)

- **Data Visualization** (`/tmp/skills/data-visualization.md`): Cleveland–McGill
  hiyerarşisi — şelale/mum/yay bileşenleri konum+uzunluğu renkten önce kullanır;
  doğrudan etiketler (cetvel değerleri, yay merkezi %) eklendi.
- **Better Motion** (`/tmp/skills/better-motion.md`): sıklık kararı — iğne hareketi
  yalnız skorun değiştiği anlarda; yay yaklaşık bezier'leri; tema geçiş kilidi (v9).
- **Impeccable** (`/tmp/skills/impeccable.md` + craft-floor): tekrarlı açıklamalar,
  aynı şablon kartlar ve render'da doğrulama ilkeleri — palet ve `.sect` düzeltmeleri.
- **Mobile Design** (`/tmp/skills/mobile-design.md`): dokunma hedefleri (34×32 skor
  çipi), tasarlanmış offline/boş durumlar.
- **UI/UX Pro Max** (`/tmp/skills/ui-ux-pro-max.md`): token disiplini, ikon vuruşu
  tutarlılığı (çapa noktaları dolu veri işaretidir, ikon değil), teslim kontrolleri.

## Kütüphane değerlendirmesi

Yeni grafik/ikon/animasyon kütüphanesi eklenmedi: grafik motoru Vela korunur
(kanıtlanmış, attribution yükümlülüğü sürer); özel bileşenler (mum şerit, yay,
şelale, cetvel) mevcut SVG tabanında üretildi — paket riski ve gecikme yok.
İkonlar mevcut yol tablosu + çapa noktalarıyla genişletildi. Hareket CSS yay
bezier'leriyle; animasyon kütüphanesi gereksiz.

## Doğrulama

- Uygulama testleri: 327 koşu (325 pass / 0 fail / 2 skip); kök 133/133; build temiz.
  Üç test sözleşmesi bilinçli güncellendi (yay geometrisi, şelale konumları).
- 390px render QA: home/markets/ai/scorecard/chart/palette/indicators/offline/light
  + 1280px masaüstü; kırpılma yok, sayfa hatası yok (offline senaryosu beklenen
  503'ler hariç). Render'da yakalanıp düzeltilenler: `pct` gölgelemesi, `.sect`
  hizası, offline iskelet renk/hiza, hero iğne aralığı savunması.
