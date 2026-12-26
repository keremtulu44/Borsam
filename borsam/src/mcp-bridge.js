// Borsam v7 MCP Telefon Köprüsü (Cloudflare Durable Object wss://.../ws/phone istemcisi).
// Split screen / son kullanılanlarda Android Foreground Service ile canlı kalır.
//
// v7.5.2 temizliği: native `McpBridge` plugin'i de `@capacitor/core`'dan tembel yüklenir;
// bu modül Node testlerinde paketsiz import edilebilmeli (net.js ile aynı desen).
import { isApp } from './net.js';
import { APP_VERSION, APP_BUILD, SCHEMA_VERSION } from './version.js';

let nativePromise = null;
let nativePlugin = null;

/** Native McpBridge plugin'i (yalnız APK'da; tarayıcı/Node'da null). Bir kez yüklenir. */
export function nativeBridge() {
  if (!isApp) return Promise.resolve(null);
  if (nativePlugin) return Promise.resolve(nativePlugin);
  nativePromise ??= import('@capacitor/core')
    .then((m) => { nativePlugin = m.registerPlugin('McpBridge'); return nativePlugin; })
    .catch(() => null);
  return nativePromise;
}

export const PERMISSIONS = [
  ['readonly', 'Salt Okunur'],
  ['chart_alert', 'Grafik & Alarm'],
  ['full', 'Tam Kontrol'],
];

const READONLY_METHODS = new Set(['get_phone_status', 'get_watchlist', 'proxy_yahoo', 'get_chart_state', 'get_pine_output']);
// v7.3.0: yıkıcı olmayan çizim yaşam döngüsü araçları da izinli (yeni MCP metodları BURAYA eklenmeli!).
const CHART_ALERT_METHODS = new Set([
  ...READONLY_METHODS,
  'open_asset', 'draw_layer', 'draw_custom_sketch', 'clear_drawings', 'capture_chart_image', 'manage_alerts',
  'list_drawings', 'delete_drawings', 'undo_drawing',
  // v7.6: görünüm/replay/indikatör/Pine — run_pine tek koşum kilidiyle (main.js) korunur.
  'set_viewport', 'manage_replay', 'manage_indicators', 'run_pine',
]);

export function isMethodAllowed(method, params, permission = 'chart_alert') {
  if (permission === 'full') return true;
  if (permission === 'chart_alert') return CHART_ALERT_METHODS.has(method);
  if (method === 'manage_alerts' && params?.action === 'list') return true;
  return READONLY_METHODS.has(method);
}

/** Sunucunun hata kodlarını (agent_loop_detected, budget_exceeded…) ham mesajdan ayıklar. */
export function codeOf(message) {
  const m = String(message ?? '');
  const known = [
    'agent_loop_detected', 'budget_exceeded', 'duplicate_call_suppressed', 'render_failed',
    'needs_from_to_through', 'bar_out_of_range', 'invalid_enum', 'invalid_value', 'phone_offline',
    'unauthorized', 'permission_denied', 'timeout', 'unsupported_method',
    'pine_failed', 'pine_busy', 'signal_rule_invalid', 'invalid_value',
  ];
  return known.find((c) => m.includes(c)) ?? null;
}

export function cleanBaseUrl(raw) {
  return String(raw ?? '').trim().replace(/\/+$/, '').replace(/^ws(s?):\/\//i, 'http$1://');
}

export function wsUrlFromBase(baseUrl, token) {
  const b = cleanBaseUrl(baseUrl);
  if (!b) return '';
  const isHttp = /^http:\/\//i.test(b);
  const isHttps = /^https:\/\//i.test(b);
  if (!isHttp && !isHttps) return '';
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(b);
  // Token query param ile taşındığı için uzak sunucularda şifreli WSS zorunlu.
  if (isHttp && !local) return '';
  const ws = b.replace(/^http(s?):\/\//i, (_, s) => (s ? 'wss://' : 'ws://'));
  return `${ws}/ws/phone?token=${encodeURIComponent(token || '')}`;
}

export function mcpConfigJson(baseUrl, token = '<MCP_TOKEN>') {
  const b = cleanBaseUrl(baseUrl) || 'https://borsam-mcp.workers.dev';
  return JSON.stringify({
    mcpServers: {
      borsam: {
        type: 'http',
        url: `${b}/mcp`,
        headers: { Authorization: `Bearer ${token || '<MCP_TOKEN>'}` },
      },
    },
  }, null, 2);
}

export class McpBridgeClient {
  constructor({ handlers, onState = () => {}, onCommand = null, getConfig = () => ({}) } = {}) {
    this.handlers = handlers;
    this.onState = onState;
    // Ajanın grafikte yaptığı değişiklikleri kullanıcıya anında bildirmek için (v7.5.0).
    this.onCommand = typeof onCommand === 'function' ? onCommand : null;
    this.getConfig = getConfig;
    this.ws = null;
    this.state = 'off'; // 'off' | 'connecting' | 'connected' | 'error'
    this.lastError = '';
    this.logs = []; // son 20 istek (zenginleştirilmiş: süre, hata kodu, çizim doğrulaması)
    this.logLimit = 20;
    this.stats = { calls: 0, ok: 0, fail: 0, verified: 0, rendered: 0, totalMs: 0, lastAt: null, denied: 0 };
    this.sessionStartedAt = null;
    this.pingTimer = null;
    this.retryTimer = null;
    this.wantOpen = false;
    this.retryCount = 0;
    this.connecting = false;
    this.lastRttMs = null;
    this.lastClockSkewMs = null;
    this.lastPongAt = null;

    if (isApp) {
      nativeBridge().then((nb) => {
        try {
          const p = nb?.addListener?.('stopped', () => {
            this.disconnect({ fromNotification: true });
          });
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch { /* dinleyici kurulamasa da köprü çalışır */ }
      }).catch(() => {});
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this.pushState());
    }
  }

  emit() {
    this.onState({
      state: this.state,
      foreground: typeof document !== 'undefined' ? !document.hidden : true,
      lastError: this.lastError,
      logs: this.logs,
      stats: this.statsSnapshot(),
      lastRttMs: this.lastRttMs,
      lastClockSkewMs: this.lastClockSkewMs,
      appVersion: APP_VERSION,
      build: APP_BUILD,
      schemaVersion: SCHEMA_VERSION,
    });
  }

  /** Ajan Konsolu için özet: toplam çağrı, hata, doğrulanmış çizim, ortalama süre. */
  statsSnapshot() {
    const { calls, ok, fail, verified, rendered, totalMs, lastAt, denied } = this.stats;
    return {
      calls, ok, fail, verified, rendered, denied,
      successRate: calls ? Math.round(((ok / calls) * 100)) : null,
      avgMs: calls ? Math.round(totalMs / calls) : null,
      lastAt: lastAt ? new Date(lastAt).toISOString() : null,
      sessionStartedAt: this.sessionStartedAt ? new Date(this.sessionStartedAt).toISOString() : null,
    };
  }

  /**
   * Günlük kaydı: araç adı, süre, hata kodu ve çizim doğrulaması tek satırda.
   * `note` ham hata metnidir; `code` sunucunun hata taksonomisinden çıkarılır (ajan sözleşmesi).
   */
  pushLog(entry) {
    const code = entry.code ?? codeOf(entry.note);
    const row = {
      at: new Date().toLocaleTimeString('tr-TR'),
      iso: new Date().toISOString(),
      ...entry,
      ...(code ? { code } : {}),
    };
    this.logs = [row, ...this.logs].slice(0, this.logLimit);
    // İlk çağrıda oturum başlangıcı da damgalanır (köprü önceden açılmamış olsa bile).
    if (!this.sessionStartedAt) this.sessionStartedAt = Date.now();
    this.stats.calls += 1;
    if (row.ok) this.stats.ok += 1; else this.stats.fail += 1;
    if (row.verified === true) this.stats.verified += 1;
    if (Number.isFinite(Number(row.rendered))) this.stats.rendered += Number(row.rendered);
    if (Number.isFinite(Number(row.ms))) this.stats.totalMs += Number(row.ms);
    this.stats.lastAt = Date.now();
    if (this.onCommand && row.tool) {
      try { this.onCommand(row); } catch { /* geri bildirim hatası köprüyü durdurmaz */ }
    }
    this.emit();
  }

  /** Günlüğü ve oturum sayaçlarını sıfırlar (Ajan Konsolu → "Günlüğü temizle"). */
  resetLogs() {
    this.logs = [];
    this.stats = { calls: 0, ok: 0, fail: 0, verified: 0, rendered: 0, totalMs: 0, lastAt: null, denied: 0 };
    this.sessionStartedAt = Date.now();
    this.emit();
  }

  async syncNative(statusText) {
    const nb = await nativeBridge().catch(() => null);
    if (!nb) return;
    try { await nb.updateStatus({ status: statusText }); } catch { /* yoksay */ }
  }

  pushState() {
    if (this.ws?.readyState !== 1) return;
    const cfg = this.getConfig();
    const fg = typeof document !== 'undefined' ? !document.hidden : true;
    try {
      this.ws.send(JSON.stringify({
        type: 'state',
        foreground: fg,
        permissions: cfg.permission || 'chart_alert',
        activeAsset: this.handlers.getActiveAsset?.() ?? null,
        appVersion: APP_VERSION,
        build: APP_BUILD,
        schemaVersion: SCHEMA_VERSION,
        lastRttMs: this.lastRttMs,
        lastClockSkewMs: this.lastClockSkewMs,
      }));
    } catch { /* yoksay */ }
    this.syncNative(`Bağlı · ${fg ? 'Ön plan' : 'Arka plan'} · v${APP_VERSION}`);
  }

  async connect() {
    if (this.connecting) return;
    const cfg = this.getConfig();
    const base = cleanBaseUrl(cfg.url);
    const token = String(cfg.token ?? '').trim();
    const url = wsUrlFromBase(base, token);
    if (!url) {
      this.wantOpen = false;
      this.state = 'error';
      this.lastError = 'Güvenli HTTPS/WSS sunucu URL ve MCP Token gerekli.';
      if (McpBridgeNative) {
        try { await McpBridgeNative.stop(); } catch { /* yoksay */ }
      }
      this.emit();
      return;
    }
    this.connecting = true;
    this.wantOpen = true;
    clearTimeout(this.retryTimer);
    this.state = 'connecting';
    this.lastError = '';
    this.emit();

    if (McpBridgeNative) {
      try { await McpBridgeNative.start({ status: 'MCP sunucusuna bağlanılıyor…' }); } catch { /* yoksay */ }
    }

    try {
      if (this.ws) { try { this.ws.close(1000, 'reconnect'); } catch { /* yoksay */ } }
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connecting = false;
        this.retryCount = 0;
        this.state = 'connected';
        this.lastError = '';
        this.sessionStartedAt = Date.now();
        this.pushState();
        this.emit();
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            try {
              ws.send(JSON.stringify({
                type: 'ping',
                clientSentAt: Date.now(),
                foreground: typeof document !== 'undefined' ? !document.hidden : true,
                permissions: this.getConfig().permission || 'chart_alert',
                activeAsset: this.handlers.getActiveAsset?.() ?? null,
                appVersion: APP_VERSION,
                build: APP_BUILD,
                schemaVersion: SCHEMA_VERSION,
              }));
            } catch { /* yoksay */ }
          }
        }, 25_000);
      };

      ws.onmessage = (ev) => this.handleMessage(ws, ev.data);

      ws.onerror = () => {
        this.lastError = 'Bağlantı hatası (URL veya Token kontrol edin).';
      };

      ws.onclose = (ev) => {
        this.connecting = false;
        clearInterval(this.pingTimer);
        if (this.ws === ws) this.ws = null;
        if (!this.wantOpen) {
          this.state = 'off';
          this.emit();
          return;
        }
        this.state = 'connecting';
        this.lastError = ev.code === 1006 ? 'Bağlantı koptu, yeniden deneniyor…' : '';
        this.emit();
        this.syncNative('Yeniden bağlanıyor…');
        const wait = Math.min(30_000, 2_000 * 2 ** Math.min(this.retryCount++, 4));
        this.retryTimer = setTimeout(() => { if (this.wantOpen) this.connect(); }, wait);
      };
    } catch (e) {
      this.connecting = false;
      this.wantOpen = false;
      this.state = 'error';
      this.lastError = e.message || String(e);
      if (McpBridgeNative) {
        try { await McpBridgeNative.stop(); } catch { /* yoksay */ }
      }
      this.emit();
    }
  }

  async disconnect({ fromNotification = false } = {}) {
    this.wantOpen = false;
    this.connecting = false;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    if (this.ws) {
      try { this.ws.close(1000, 'user_stop'); } catch { /* yoksay */ }
      this.ws = null;
    }
    this.state = 'off';
    this.lastError = '';
    const nb3 = await nativeBridge().catch(() => null);
    if (!fromNotification && nb3) {
      try { await nb3.stop(); } catch { /* yoksay */ }
    }
    this.emit();
  }

  async handleMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg?.type === 'pong') {
      const now = Date.now();
      const sentAt = Number(msg.clientSentAt);
      const serverAt = Number(msg.serverAt);
      if (Number.isFinite(sentAt) && sentAt > 0) this.lastRttMs = Math.max(0, now - sentAt);
      if (Number.isFinite(serverAt) && serverAt > 0) {
        this.lastClockSkewMs = Math.round(serverAt - (now - (this.lastRttMs ?? 0) / 2));
      }
      this.lastPongAt = now;
      this.emit();
      return;
    }
    if (msg?.type !== 'cmd' || !msg.id || !msg.method) return;

    const t0 = Date.now();
    const cfg = this.getConfig();
    const perm = cfg.permission || 'chart_alert';
    const reply = (ok, payload) => {
      if (ws.readyState !== 1) return;
      try {
        ws.send(JSON.stringify({ type: 'reply', id: msg.id, ok, ...(ok ? { result: payload } : { error: String(payload) }) }));
      } catch { /* soket kapanmış olabilir */ }
    };

    if (!isMethodAllowed(msg.method, msg.params, perm)) {
      const err = `İzin reddedildi: ${msg.method} (profil: ${perm})`;
      this.stats.denied += 1;
      this.pushLog({ method: msg.method, tool: msg.method, ok: false, ms: 0, note: 'izin', code: 'permission_denied' });
      return reply(false, err);
    }

    let timer;
    try {
      const fn = this.handlers[msg.method];
      if (typeof fn !== 'function') throw new Error(`Desteklenmeyen komut: ${msg.method}`);
      // Sunucu zaman aşımından (15-20 sn) önce yanıt üret; bekleyen komut birikmesin.
      const res = await Promise.race([
        Promise.resolve().then(() => fn(msg.params ?? {})),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Komut zaman aşımı (17 sn).')), 17_000); }),
      ]);
      clearTimeout(timer);
      const verified = typeof res?.verified === 'boolean' ? res.verified : null;
      const rendered = Number.isFinite(Number(res?.rendered)) ? Number(res.rendered) : null;
      const drawn = Number.isFinite(Number(res?.drawn)) ? Number(res.drawn) : null;
      this.pushLog({
        method: msg.method, tool: msg.method, ok: res?.ok !== false, ms: Date.now() - t0,
        ...(verified != null ? { verified } : {}),
        ...(rendered != null ? { rendered } : {}),
        ...(drawn != null ? { drawn } : {}),
        ...(res?.timeframe ? { timeframe: res.timeframe } : {}),
        ...(res?.symbol ? { symbol: res.symbol } : {}),
      });
      reply(true, res);
    } catch (e) {
      clearTimeout(timer);
      const note = e?.message || String(e);
      this.pushLog({
        method: msg.method, tool: msg.method, ok: false, ms: Date.now() - t0, note,
        code: /zaman aşımı/i.test(note) ? 'timeout' : codeOf(note),
      });
      reply(false, note);
    }
  }
}
