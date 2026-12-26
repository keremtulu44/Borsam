// SQLite Durable Object — Telefon Relay (Cloudflare WebSocket Hibernation API).
// Soket boşta beklerken işlem süresi harcamaz; istek gelince milisaniyede uyanır.
// Bekleyen RPC komutları SQLite + Alarm ile korunur: hibernasyon olsa bile güvenli zaman aşımı çalışır.
import { getQuote } from './market.js';
import { bistStatus } from './lib/market-status.js';

const DEFAULT_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 2_000;
const MAX_TIMEOUT_MS = 30_000;
const PENDING_KEY = 'pendingCalls';
// v7.7 (P2-11/P2-12): kullanıcı durumu yedeği + kaçırılmış alarm olayları.
const USER_STATE_KEY = 'userState';
const ALARM_EVENTS_KEY = 'alarmEvents';
const SWEEP_OPEN_MS = 120_000; // seans açıkken alarm tarama aralığı
const SWEEP_CLOSED_MS = 600_000; // seans kapalıyken yeniden denetleme aralığı

export class PhoneRelay {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.pending = new Map(); // reqId -> { resolve, reject, timer, wsTag, expiresAt }
  }

  getActiveSocket() {
    const sockets = this.ctx.getWebSockets('phone');
    return sockets.length ? sockets[sockets.length - 1] : null;
  }

  /** Hibernasyon sonrası bellekte kalmayan bekleyen komutları SQLite'dan yükler. */
  async hydratePending(now = Date.now()) {
    const saved = await this.ctx.storage.get(PENDING_KEY);
    if (!Array.isArray(saved) || !saved.length) {
      if (saved !== undefined) await this.ctx.storage.delete(PENDING_KEY);
      return;
    }
    const alive = saved.filter((p) => p?.id && p.expiresAt > now);
    // Hibernasyon sırasında ilgili HTTP isteği sonlandığı için yalnızca kayıtları temizleriz.
    if (alive.length !== saved.length) await this.persistPending(alive);
  }

  async persistPending(rows = null) {
    const now = Date.now();
    const list = rows ?? [...this.pending.entries()]
      .filter(([, p]) => p.expiresAt > now)
      .map(([id, p]) => ({ id, wsTag: p.wsTag, method: p.method, expiresAt: p.expiresAt }));
    if (list.length) await this.ctx.storage.put(PENDING_KEY, list);
    else await this.ctx.storage.delete(PENDING_KEY);
  }

  async dropPending(id, entry = null) {
    const p = entry ?? this.pending.get(id);
    if (p?.timer) clearTimeout(p.timer);
    this.pending.delete(id);
    await this.persistPending();
  }

  /** DO alarmı: hibernasyon sonrasında bile süresi dolan komutları temizler. */
  async alarm() {
    const now = Date.now();
    const saved = await this.ctx.storage.get(PENDING_KEY);
    const expired = new Set();
    if (Array.isArray(saved)) {
      for (const p of saved) if (p?.expiresAt <= now) expired.add(p.id);
    }
    for (const [id, p] of this.pending.entries()) {
      if (p.expiresAt <= now || expired.has(id)) {
        if (p.timer) clearTimeout(p.timer);
        this.pending.delete(id);
        try { p.reject(new Error(`Telefon yanıt süresi doldu (${p.method}).`)); } catch { /* yoksay */ }
      }
    }
    await this.persistPending();
    // v7.7 (P2-12): yedeklenmiş alarmlar için tarama da bu alarm zemininde koşar.
    try { await this.sweepAlarms(); } catch { /* tarama hatası bekleyen komutları etkilemez */ }
    const candidates = [];
    if (this.pending.size) {
      candidates.push(Math.min(...[...this.pending.values()].map((p) => p.expiresAt)));
    }
    const state = await this.ctx.storage.get(USER_STATE_KEY).catch(() => null);
    if (Array.isArray(state?.blob?.alerts) && state.blob.alerts.length) {
      candidates.push(now + (bistStatus().open ? SWEEP_OPEN_MS : SWEEP_CLOSED_MS));
    }
    if (candidates.length) {
      await this.ctx.storage.setAlarm(Math.max(now + 1000, Math.min(...candidates)));
    }
  }

  /**
   * Kaçırılmış alarm taraması (P2-12): yedeklenmiş alarmları BIST şu anki
   * kotayla karşılaştırır; tetiklenenleri alarmEvents'e yazar ve kaldırır.
   * Seans kapalıyken kota çekmez (bütçe disiplini). Hata sessizce yutulur.
   */
  async sweepAlarms() {
    if (!bistStatus().open) return;
    const state = await this.ctx.storage.get(USER_STATE_KEY);
    const alarms = Array.isArray(state?.blob?.alerts) ? state.blob.alerts : [];
    if (!alarms.length) return;
    const ids = [...new Set(alarms.map((a) => a?.assetId).filter(Boolean))];
    const prices = {};
    await Promise.all(ids.map(async (id) => {
      try { const q = await getQuote(id); if (q?.price != null) prices[id] = q.price; } catch { /* kota atlanır */ }
    }));
    const fired = [];
    const remaining = alarms.filter((a) => {
      const seen = prices[a?.assetId];
      if (seen == null || !(a?.price > 0)) return true;
      const hit = a.condition === 'above' ? seen >= a.price : seen <= a.price;
      if (hit) {
        fired.push({
          id: a.id ?? `${a.assetId}:${a.condition}:${a.price}`,
          assetId: a.assetId, condition: a.condition, price: a.price, seenPrice: seen,
          at: new Date().toISOString(),
        });
      }
      return !hit;
    });
    if (!fired.length) return;
    const prev = await this.ctx.storage.get(ALARM_EVENTS_KEY).catch(() => null);
    const events = [...(Array.isArray(prev) ? prev : []), ...fired].slice(-50);
    await this.ctx.storage.put(ALARM_EVENTS_KEY, events);
    state.blob.alerts = remaining;
    await this.ctx.storage.put(USER_STATE_KEY, state);
  }

  async fetch(request) {
    const url = new URL(request.url);
    await this.hydratePending();

    // 1) Telefon bağlantısı: wss://.../ws/phone
    if (url.pathname === '/ws/phone') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('WebSocket Upgrade required', { status: 426 });
      }
      // Eski soketi temiz kapat (tek aktif telefon); kapanış yalnızca kendi komutlarını iptal eder.
      for (const old of this.ctx.getWebSockets('phone')) {
        try { old.close(1000, 'replaced'); } catch { /* yoksay */ }
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, ['phone']);
      const meta = {
        wsTag: `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        connectedAt: Date.now(),
        lastSeen: Date.now(),
        foreground: false,
        permissions: 'chart_alert',
        activeAsset: null,
        appVersion: 'unknown',
      };
      server.serializeAttachment(meta);
      await this.ctx.storage.put('lastMeta', meta);
      return new Response(null, { status: 101, webSocket: client });
    }

    // 2) Telefon durumu
    if (url.pathname === '/internal/status') {
      const ws = this.getActiveSocket();
      const meta = ws?.deserializeAttachment() ?? (await this.ctx.storage.get('lastMeta')) ?? null;
      return Response.json({
        phoneConnected: Boolean(ws),
        phoneForeground: Boolean(ws && meta?.foreground),
        permissions: ws ? (meta?.permissions ?? 'readonly') : null,
        activeAsset: ws ? (meta?.activeAsset ?? null) : null,
        appVersion: meta?.appVersion ?? null,
        build: meta?.build ?? null,
        schemaVersion: meta?.schemaVersion ?? null,
        lastRttMs: meta?.lastRttMs ?? null,
        lastClockSkewMs: meta?.lastClockSkewMs ?? null,
        lastSeen: meta?.lastSeen ? new Date(meta.lastSeen).toISOString() : null,
        connectedAt: ws && meta?.connectedAt ? new Date(meta.connectedAt).toISOString() : null,
      });
    }

    // 3) Telefona RPC komutu gönder
    if (url.pathname === '/internal/call' && request.method === 'POST') {
      const ws = this.getActiveSocket();
      if (!ws) {
        return Response.json(
          { ok: false, error: 'Telefon bağlı değil. Grafik çizimi/ekran görüntüsü/alarm için Borsam uygulamasından MCP Köprüsünü açın. Analiz ve BIST tarama bulutta 7/24 çalışır.' },
          { status: 503 },
        );
      }
      const body = await request.json();
      const { method, params = {}, timeoutMs = DEFAULT_TIMEOUT_MS } = body ?? {};
      const effectiveTimeout = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
      const wsTag = ws.deserializeAttachment()?.wsTag ?? '';
      const id = `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const expiresAt = Date.now() + effectiveTimeout;

      const pendingPromise = new Promise((resolve, reject) => {
        // Timer hızlı yol; alarm ise hibernasyon sonrası garanti edilen zaman aşımıdır.
        const timer = setTimeout(() => {
          this.pending.delete(id);
          this.persistPending().catch(() => {});
          reject(new Error(`Telefon yanıt süresi doldu (${effectiveTimeout} ms): ${method}`));
        }, effectiveTimeout);
        this.pending.set(id, { resolve, reject, timer, wsTag, method, expiresAt });
        try {
          ws.send(JSON.stringify({ id, type: 'cmd', method, params }));
        } catch (sendErr) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new Error(`Telefon soketine yazılamadı: ${sendErr?.message || sendErr}`));
        }
      });
      // Komut çıkar çıkmaz SQLite'a ve alarma yaz: arada hibernasyon olursa bilgi kaybolmaz.
      await this.persistPending();
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, expiresAt));
      try {
        const result = await pendingPromise;
        await this.persistPending();
        return Response.json({ ok: true, result });
      } catch (e) {
        await this.persistPending();
        return Response.json({ ok: false, error: e.message || String(e) }, { status: 504 });
      } finally {
        // Bekleyen komut kaldıysa alarmı o en erken bitiş zamanına kur.
        if (this.pending.size) {
          const next = Math.min(...[...this.pending.values()].map((p) => p.expiresAt));
          await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, next));
        }
      }
    }

    // 4) Kullanıcı durumu yedeği (v7.7, P2-11): blob DO depolamasında saklanır.
    if (url.pathname === '/internal/user-state') {
      if (request.method === 'PUT') {
        const body = await request.json().catch(() => null);
        if (!body?.blob || typeof body.blob !== 'object') {
          return Response.json({ ok: false, error: 'blob gerekli.' }, { status: 400 });
        }
        const state = { blob: body.blob, updatedAt: new Date().toISOString() };
        await this.ctx.storage.put(USER_STATE_KEY, state);
        const alertCount = Array.isArray(body.blob.alerts) ? body.blob.alerts.length : 0;
        if (alertCount) {
          const existing = await this.ctx.storage.getAlarm().catch(() => null);
          const next = Date.now() + 60_000;
          if (!existing || next < existing) await this.ctx.storage.setAlarm(next);
        }
        return Response.json({ ok: true, updatedAt: state.updatedAt, alerts: alertCount });
      }
      const state = await this.ctx.storage.get(USER_STATE_KEY);
      return Response.json({ ok: true, state: state ?? null });
    }

    // 5) Kaçırılmış alarm olayları (v7.7, P2-12)
    if (url.pathname === '/internal/alarm-events') {
      const events = await this.ctx.storage.get(ALARM_EVENTS_KEY);
      return Response.json({ ok: true, events: Array.isArray(events) ? events : [] });
    }
    if (url.pathname === '/internal/alarm-events/ack' && request.method === 'POST') {
      await this.ctx.storage.delete(ALARM_EVENTS_KEY);
      return Response.json({ ok: true });
    }

    return new Response('Not Found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    await this.hydratePending();
    let msg;
    try { msg = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message)); } catch { return; }
    const tag = ws.deserializeAttachment()?.wsTag ?? '';

    // Telefon durum bildirimi (heartbeat / ön plan değişimi / izin profili)
    if (msg?.type === 'hello' || msg?.type === 'state' || msg?.type === 'ping') {
      const prev = ws.deserializeAttachment() ?? {};
      const now = Date.now();
      const next = {
        ...prev,
        wsTag: tag || prev.wsTag,
        lastSeen: now,
        ...(msg.foreground !== undefined ? { foreground: Boolean(msg.foreground) } : {}),
        ...(msg.permissions ? { permissions: String(msg.permissions) } : {}),
        ...(msg.activeAsset !== undefined ? { activeAsset: msg.activeAsset } : {}),
        ...(msg.appVersion ? { appVersion: String(msg.appVersion) } : {}),
        ...(msg.build !== undefined ? { build: Number(msg.build) || msg.build } : {}),
        ...(msg.schemaVersion ? { schemaVersion: String(msg.schemaVersion) } : {}),
        ...(msg.lastRttMs !== undefined ? { lastRttMs: msg.lastRttMs } : {}),
        ...(msg.lastClockSkewMs !== undefined ? { lastClockSkewMs: msg.lastClockSkewMs } : {}),
      };
      ws.serializeAttachment(next);
      await this.ctx.storage.put('lastMeta', next);
      if (msg.type === 'ping') {
        try {
          ws.send(JSON.stringify({
            type: 'pong',
            ts: now,
            serverAt: now,
            clientSentAt: msg.clientSentAt ?? null,
          }));
        } catch { /* kapalı */ }
      }
      return;
    }

    // RPC yanıtı (yalnızca komutu gönderdiğimiz soketten gelirse geçerli)
    if (msg?.type === 'reply' && msg.id) {
      const entry = this.pending.get(msg.id);
      if (!entry || (entry.wsTag && tag && entry.wsTag !== tag)) return;
      await this.dropPending(msg.id, entry);
      if (msg.ok) entry.resolve?.(msg.result);
      else entry.reject?.(new Error(msg.error || 'Telefon komutu başarısız.'));
    }
  }

  async webSocketClose(ws) {
    const tag = ws.deserializeAttachment()?.wsTag ?? '';
    for (const [id, p] of this.pending.entries()) {
      if (tag && p.wsTag && p.wsTag !== tag) continue; // başka (yeni) soketin komutuna dokunma
      if (p.timer) clearTimeout(p.timer);
      this.pending.delete(id);
      try { p.reject(new Error('Telefon bağlantısı kapandı.')); } catch { /* yoksay */ }
    }
    await this.persistPending();
    try { ws.close(); } catch { /* kapalı */ }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
