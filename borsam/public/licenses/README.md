# Üçüncü taraf lisans ve attribution notları

Bu dizin, `borsam` uygulama paketinde dağıtılan grafik ve Pine bileşenlerinin lisans metinlerini içerir. Dosyalar, build sırasında Vite `publicDir: 'public'` aracılığıyla `www/licenses/` altına kopyalanır.

## Paketler

| Paket | Dağıtım sürümü | Lisans | Dosya |
|---|---:|---|---|
| `@luxalgo/vela` | 0.11.5 | Apache-2.0 | `vela-0.11.5-LICENSE`, `vela-0.11.5-NOTICE` |
| `@luxalgo/vela-ui` | 0.4.7 | Apache-2.0 | `vela-ui-LICENSE`, `vela-ui-NOTICE` |
| `@luxalgo/vela-pinets` | 0.3.7 | AGPL-3.0-only | `vela-pinets-0.3.7-LICENSE` |
| `pinets` | 0.13.2 | AGPL-3.0-only | `pinets-0.13.2-LICENSE` |

Vela NOTICE metninde, Vela tarafından çizilen her sayfa/ekranda görünür attribution bulunması gerektiği ve built-in mark kapatılırsa eşdeğer görünür “Vela” adı + proje bağlantısının aynı ekranda gösterilmesi gerektiği belirtilir. Borsam grafik ekranında Vela proje bağlantısı ve ayrı NOTICE bağlantısı sağlar; `src/attribution.js` + `src/vision.js` capture/share JPEG'lerine Vela adı, `velacharts.dev` ve NOTICE etiketini işler. `watermark: false` yalnız sembol watermark'ıdır; attribution kapatma kararı değildir.

## Doğrulama durumu (27 Aralık 2026)

- Build paketinde `www/licenses/` altında Vela/Vela UI ve PineTS/pinets LICENSE/NOTICE kopyaları doğrulandı.
- `node --test test/attribution.test.mjs`: 4/4 geçti; gerçek `@napi-rs/canvas` üzerinde JPEG capture ve fallback atfı test edildi.
- Henüz doğrulanmadı: gerçek browser DOM görünürlüğü, Android WebView/APK ekranı ve cihaz share ekranı. Bu nedenle P0 runtime gate’i hâlâ **açık/partial**dır; build veya Node testi bu eksikliği kapatmaz.

## Release gate

PineTS/pinets’in AGPL-3.0-only lisansı, bu dosyanın eklenmesiyle ortadan kalkmaz. Pine kişisel kullanım kapsamında korunur; ticari/closed-source dağıtım için kullanıcı/legal onayı verilmedi. Pine kullanımının açık kaynak/AGPL uyumu, ayrı ticari lisans veya Pine’ın kaldırılması/değiştirilmesi için ürün ve legal kararının ayrıca kaydedilmesi gerekir. Bu not, hukuki bir karar veya lisans onayı değildir; ticari/closed-source dağıtım gate’i karar verilene kadar **kapalı** kalır.
