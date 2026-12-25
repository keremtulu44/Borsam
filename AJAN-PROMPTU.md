# Borsam MCP — Ajan Başlangıç Prompt'u (kısa sürüm)

Aşağıdaki metni **tek parça** kopyala; iki yeri doldur (`BASE_URL`, `MCP_TOKEN`). Ajan ayrıntıları kendisi HTTP ile çeker, sen bir şey anlatmazsın.

- MCP connector olarak eklerken: URL `https://…/mcp`, header `Authorization: Bearer <TOKEN>`
- Token'ı prompt'a gömmek istemiyorsan `$BORSAM_TOKEN` yazıp ajanın secret alanına tanımla

---

## Kopyala-yapıştır

```text
Borsam MCP sunucusuna bağlanacaksın.

BASE_URL: https://borsam-mcp.SENINADIN.workers.dev
Kimlik: her istekte header → Authorization: Bearer <MCP_TOKEN>

1) Önce kullanım kılavuzunu HTTP ile kendin al:
   GET {BASE_URL}/llms.txt       → kılavuz + araç listesi + parametreler
   GET {BASE_URL}/llms-full.txt  → detaylı örnekler (gerektiğinde)
   GET {BASE_URL}/health         → sürüm, BIST seansı, telefon bağlantı durumu

2) İsteklerini şu iki yoldan at:
   a) MCP: POST {BASE_URL}/mcp   (JSON-RPC 2.0, aynı Authorization header'ı ile)
      {"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}
      {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"<araç>","arguments":{...}}}
   b) REST: GET {BASE_URL}/api/quote/SYM · /api/candles/SYM?tf=15&limit=120
            GET {BASE_URL}/api/analyze/SYM?tf=D · /api/scan/bist30?minScore=70

Araç adı, parametre veya kural bilmiyorsan uydurma; /llms.txt veya tools/list içinden oku.
Token'ı yazdırma.

Kurulumu tamamlayınca sadece "Hazırım, ne analiz edelim?" yaz ve kullanıcının isteğini bekle.
```

---

Detaylı (kural ve iş akışı anlatan) sürüm: `AJAN-PROMPTU-detayli.md`
