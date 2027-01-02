# Borsam — Tam Uygulama Denetimi (02.01.2027)

**Dal:** `arena/5d077114-borsam` · **Kapsam:** web uygulaması (`borsam/src`), dev sunucusu, Android yapılandırması, bağımlılıklar, erişilebilirlik, çizim araçları.

## Sonuç özeti
| Alan | Durum |
|---|---|
| Testler | 426 koşu: geçen 424, başarısız 0, atlanan 2 |
| Build (`vite build`) | Başarılı |
| Bağımlılık güvenliği (`npm audit --omit=dev`) | 0 açık |
| Sunucu (`server.mjs`) | Yol kaçışı engelli (404), Yahoo sembolleri sınırlı (400) |
| XSS (AI yanıtı `md()`) | Önce HTML kaçırılıyor; bağlantı üretilmiyor — risk yok |
| Erişilebilirlik | Yakınlaştırma engeli kaldırıldı (WCAG 1.4.4); alt metin ve düğme etiketleri tam |
| APK üretimi | **Bu ortamda yapılamadı** (aşağıya bakın) |

## Bulgular

### Kritik — düzeltilmedi, karar gerekli
1. **Yayın imza anahtarı git'te.** `borsam/imza/borsam.jks` ve `borsam/imza/imza.properties` (parola içerir) `main` dalında izleniyor (PR #23 ile geldi). `.gitignore` bu dosyaları dışarıda tutmak için yazılmış ama dosyalar zaten izlenen durumda. Depo herkese açıksa anahtar ele geçmiş sayılır. **Öneri:** anahtarı yeniden üretip (yeni keystore) Google Play/kurulu sürüm geçişini planlamak; dosyaları izlemeden kaldırmak (`git rm --cached`). Geçmişten temizlik için geçmişi yeniden yazmak gerekir; bu kararı kullanıcıya bırakıyoruz.

### Orta
2. **Dev sunucusunda AI vekili kimlik doğrulamasız.** `/ai/*` yolu, sunucudaki `AI_API_KEY` ile herkese açık önizleme adresinden çağrılabilir. Bu ortamda anahtar tanımlı değil; ama anahtar tanımlanırsa kota kötüye kullanılabilir. **Öneri:** anahtar tanımlıysa vekili kapatmak veya bir paylaşılan sır/başlık ile korumak.
3. **`@luxalgo/vela` 0.11.5 → 0.11.13** (çizim motoru) ve `vite` 8.4.5 → 8.4.6 için güncellemeler mevcut. Çizim testleri mevcut olduğundan ayrı bir commit'te denenebilir.

### Düşük / düzeltildi
4. **Yakınlaştırma engelleniyordu** (`maximum-scale=1`). Kaldırıldı; `test/accessibility-audit-2027-01-02.test.mjs` kilitledi.
5. **Kullanıcıya görünen ham hata metinleri** (12 yer) `humanizeError` üzerinden geçirildi; `test/user-facing-errors.test.mjs` kilitledi.
6. **Çizim planı testleri:** 79 Vela aracı ve 10 AI aracı için süpürme testleri eklendi (`drawing-tools-sweep`, `draw-ai-tools-sweep`).

### Bilgi
- Yalnızca önizleme için `server.mjs` kullanılır; Android uygulaması bu sunucuyu kullanmaz.
- Android: `allowBackup=false`, `webContentsDebuggingEnabled=false`, izinler: internet, bildirim, ön plan veri senkronizasyonu, uyanık tutma.
- İçerik güvenlik politikası (CSP) tanımlı değil; eklenmesi önerilir ancak Vela ve satır içi stiller nedeniyle görsel kontrol gerektirir.
- Kodda sır (API anahtarı/token) taraması temiz.

## APK neden üretilemedi
`apk-yap.sh` şunları gerektirir: JDK 21, Android SDK (`ANDROID_HOME`), Gradle 9.8.2 dağıtımı ve Google/Maven Central bağımlılıkları. Bu ortamda JDK ve SDK yok; `services.gradle.org`, `dl.google.com`, `repo.maven.apache.org` ve `api.adoptium.net` erişilemiyor (HTTP 000). Bu nedenle APK derlenemedi ve imzalanamadı.

**APK'yı kendi makinenizde üretmek için:** `borsam/` klasöründe `SURUM=2 ./apk-yap.sh` (JDK 21 + Android SDK gerekli). Çıktı `borsam/apk/borsam.apk` olur. Not: bu betik `imza/borsam.jks` anahtarını kullanır; anahtar değişecekse önce bulgu 1 çözülmelidir.

## Ek: İmza anahtarı zaman karşılaştırması (02.01.2027)
Anahtar dosyaları (`borsam/imza/borsam.jks`, `imza.properties`) repoya ilk olarak `c0391813` commit'i ile eklendi. Commit mesajı: "İmza anahtarı repoya eklendi (kişisel kullanım kararı)". Bu dosyaların blob'u `main`'deki HEAD ile aynıdır (`c1318dc5`), yani anahtar o günden beri değişmedi.

| Kaynak | Zaman (UTC) | Farkı (repo commit'ine göre) |
|---|---|---|
| Drive `Borsam-imza-secretlari.txt` | 26.12.2026 16:23:59 | −11 dk 14 sn (en yakın) |
| Repo commit `c0391813` (anahtar eklendi) | 26.12.2026 16:35:13 | — |
| Drive `borsam-imza.zip` | 23.12.2026 18:46:45 | −3 gün |

En yakın kayıt Drive'daki `Borsam-imza-secretlari.txt`. Zaman eşleşmesi aynı anahtar setine işaret ediyor; içerik eşleşmesi doğrulanmadı.

**Kritik:** Depo herkese açık (`isPrivate: false`). Anahtar ve parola dosyası (`imza.properties`) bu nedenle herkese açık durumda. Kullanıcı kararıyla anahtar kaldırılmadı; ancak bu durum, anahtarın güvenliğini yeniden değerlendirmeyi gerektirir.
