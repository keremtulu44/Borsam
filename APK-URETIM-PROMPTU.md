# APK'yı sandbox'ta üretme — her AI'ya verilebilecek teknik prompt

## Kopyala-yapıştır blok

```text
GÖREV: Bir Vite + Capacitor web uygulamasını Android APK olarak üret ve imzala —
AMA ortamda JDK, Android SDK, Gradle YOK. Sadece Node (v22) + Python var.
Yani "gradle assembleRelease" yok; son imzalı APK taban alınır, içeriği değiştirilip
yeniden imzalanır (repack + re-sign). Adımlar:

1) WEB DERLEMESİ
   cd borsam && npm ci && npm run build        # vite build --outDir www --emptyOutDir
   Çıktı: borsam/www/ (index-*.js, index-*.css, web-*.js)

2) VARLIKLARI APK'NIN İÇİNE KOY
   rm -rf borsam/android/app/src/main/assets/public/*
   mkdir -p borsam/android/app/src/main/assets/public      # dizin yoksa cp patlar
   cp -a borsam/www/. borsam/android/app/src/main/assets/public/

3) ARAÇ ZİNCİRİ (saf Python)
   python3 -m venv /tmp/venv
   /tmp/venv/bin/pip install cryptography jdk4py androguard
   - cryptography : PKCS#12 okuma, PKCS#7 (v1 JAR imzası), RSA PKCS#1 v1.5 imza
   - jdk4py        : JKS'yi keytool ile PKCS12'ye çevirmek için (tek kullanım)
   - androguard    : bağımsız doğrulama (paket, versionCode, v1/v2/v3, sertifika SHA-256)

4) ANAHTAR
   borsam/imza/borsam.jks + borsam/imza/imza.properties (parola=...)
   Yoksa Drive'daki borsam-imza.zip indirilip açılır. Parola ekrana/günlüğe YAZILMAZ.
   Sertifika parmak izi her sürümde AYNI olmalı; değişirse cihaz üzerine kuramaz.

5) ÜRETİM
   python3 borsam/tools/apk_imzala.py --surum 13 --taban <önceki-imzalı>.apk
   Script şunları yapar (hepsi tek geçişte):
   - zip'i yeniden paketler: assets/public/* yenilenir, diğer girdiler korunur,
     eski META-INF imza girdileri atılır
   - AndroidManifest.xml içinde versionCode / versionName'i yamalar (ikili XML,
     string havuzu aynı uzunlukta kalacak şekilde)
   - META-INF/MANIFEST.MF + CERT.SF + CERT.RSA yazar (v1 JAR imzası)
   - APK Signing Block'a v2 ve v3 bloklarını ekler:
     [u64 blok boyu][(u64 çift boyu)(u32 id)(value)]... [u64 blok boyu]["APK Sig Block 42"]
     v2/v3 digest'leri 1 MB'lık chunk'lara bölünür (4 bayt önek + SHA-256)
   - sonra imzayı dosyadan geri okuyup doğrular →
     "DOĞRULAMA: v1 ok=N uyuşmazlık=0 · v2 blok=True · versionCode/versionName"

6) DOĞRULAMA (iddia değil kanıt)
   sha256sum borsam-v13.apk
   androguard: APK(p) → get_package(), get_androidversion_code(),
   is_signed_v1/v2/v3, get_certificates_der_v2()[0] → SHA-256 parmak izi.
   (androguard loguru spam'i için logger.remove().)

7) YAYIN
   bash scripts/yayinla.sh --surumle
   → dagitim/v<VER>/ : APK + kaynak zip + worker zip + SHA256SUMS.txt + OKUBENI.md
   → git commit + push, GitHub Release notları güncellenir.

TUZAKLAR (bunlar gerçekten yaşandı):
- cp -a hedef dizin yoksa sessizce başarısız olur → mkdir -p şart.
- Taban APK kendi çıktın olmamalı (skip listesi), yoksa imza üst üste biner.
- JAR manifest 72 baytta satır katlar; digest karşılaştırmadan önce aç (devam satırı
  tek boşlukla başlar).
- AndroidManifest ikili XML: string havuzunda uzunluk değişirse dosya bozulur;
  aynı uzunlukta "13" → versionName gibi yamalar güvenli.
- zipfile ile yazarken eski META-INF/*.RSA/DSA/EC ve MANIFEST.MF girdileri kopyalanırsa
  cihaz "imza geçersiz" der.

KURAL: Her adımın çıktısını göster; "imzalandı" demek için v1/v2/v3 + sha256 kanıtı olmalı.
```

## Notlar (senin için)
- Bu akış native kodu derlemez; Capacitor'un `android/` tarafı taban APK'da hazır durur. JS/CSS değişince sadece `assets/public` değişir.
- Yeni bir native eklenti (plugin) eklenirse bu akış yetmez — o zaman gerçek Gradle gerekir.
- Doğrulama iki bağımsız kaynaktan: scriptin kendi okuyucusu + androguard.
- Sürüm kimliği tek kaynaktan (`src/lib/version.js`); `--surum` versionCode'u belirler, versionName `<surum>.0` olur.
- Yayın adımları: `dagitim/v<VER>/` + GitHub Release + Drive (APK, kaynak zip, worker zip; açıklamada sha256).
