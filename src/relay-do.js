// SQLite Durable Object — Telefon Relay (Cloudflare WebSocket Hibernation API).
// Soket boşta beklerken işlem süresi harcamaz; istek gelince milisaniyede uyanır.
// Bekleyen RPC komutları SQLite + Alarm ile korunur: hibernasyon olsa bile güvenli zaman aşımı çalışır.
import { getQuote } from './market.js';
import { bistStatus } from './lib/market-status.js';
import { userBlobError } from './lib/user-state.js';
import {
  APPROVAL_PROTOCOL_VERSION, canonicalProposalPayload, isApprovalRequiredPayload,
} from '../shared/approval-contract.js';
import { alarmEvent, checkAlerts } from '../shared/alert-contract.js';

const DEFAULT_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 2_000;
const MAX_TIMEOUT_MS = 30_000;
const PENDING_KEY = 'pendingCalls';
const PROPOSAL_KEY = 'proposalResults';
const PROPOSAL_RETENTION_MS = 24 * 60 * 60 * 1000;
const PROPOSAL_PENDING_STATUSES = new Set(['approval_required', 'awaiting_approval', 'approved']);
const PROPOSAL_TERMINAL_STATUSES = new Set(['applied', 'rejected', 'cancelled', 'expired', 'rolled_back']);
const proposalMutationApplied = (payload, proposalId = null) => {
  const canonical = canonicalProposalPayload(payload);
  if (!canonical || canonical.proposalError) return false;
  if (proposalId && String(canonical.proposalId) !== String(proposalId)) return false;
  return canonical.status === 'applied' && canonical.mutationApplied === true;
};
// v7.7 (P2-11/P2-12): kullanıcı durumu yedeği + kaçırılmış alarm olayları.
const USER_STATE_KEY = 'userState';
const ALARM_EVENTS_KEY = 'alarmEvents';
const SWEEP_OPEN_MS = 120_000; // seans açıkken alarm tarama aralığı
const SWEEP_CLOSED_MS = 600_000; // seans kapalıyken yeniden denetleme aralığı

const mergePendingExclusions = (current, additional = new Set()) => {
  const result = new Set(current);
  for (const id of additional ?? []) result.add(id);
  return result;
};

export class PhoneRelay {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.pending = new Map(); // reqId -> { resolve, reject, timer, wsTag, expiresAt }
    // Silinen ID'ler, eski SQLite snapshot'larından yeniden restored edilmesin.
    this.pendingRemoved = new Set();
  }

  getActiveSocket() {
    const sockets = this.ctx.getWebSockets('phone');
    return sockets.length ? sockets[sockets.length - 1] : null;
  }

  /** Yalnız canlı bellek kayıtlarını SQLite şemasına dönüştürür. */
  pendingRows(now = Date.now()) {
    return [...this.pending.entries()]
      .filter(([id, p]) => !this.pendingRemoved.has(id)
        && Number.isFinite(Number(p?.expiresAt)) && Number(p.expiresAt) > now)
      .map(([id, p]) => ({
        id,
        wsTag: String(p.wsTag ?? ''),
        method: String(p.method ?? 'unknown'),
        sessionId: String(p.sessionId ?? ''),
        expiresAt: Number(p.expiresAt),
      }));
  }

  /**
   * Hibernasyon sonrası SQLite metadata'sını bellek haritasına geri yükler.
   * Orijinal HTTP promise'i geri getirilemez; restored giriş yalnız kalıcı
   * temizliği, socket sahipliğini ve proposal korelasyonunu korur.
   */
  async hydratePending(now = Date.now(), excludedIds = new Set()) {
    const saved = await this.ctx.storage.get(PENDING_KEY);
    // Snapshot'ta olmayan tombstone'lar kalıcı silme doğrulandı demektir;
    // böylece set her RPC sonrası büyümez.
    if (saved === undefined || Array.isArray(saved)) {
      const savedIds = new Set((Array.isArray(saved) ? saved : [])
        .map((row) => row?.id).filter(Boolean));
      for (const id of [...this.pendingRemoved]) {
        if (!savedIds.has(id)) this.pendingRemoved.delete(id);
      }
    }
    const excluded = mergePendingExclusions(this.pendingRemoved, excludedIds);
    if (!Array.isArray(saved)) {
      if (saved !== undefined) await this.ctx.storage.delete(PENDING_KEY);
      if (!this.pending.size) return;
    }

    const savedAlive = (Array.isArray(saved) ? saved : []).filter(
      (p) => p?.id && !excluded.has(p.id)
        && Number.isFinite(Number(p?.expiresAt)) && Number(p.expiresAt) > now,
    );
    for (const row of savedAlive) {
      const active = this.pending.get(row.id);
      // Promise'i ve timer'ı olan active giriş snapshot'tan her zaman
      // önceliklidir; restored girişin onu askıda bırakmasına izin verilmez.
      if (active) continue;
      const expiresAt = Number(row.expiresAt);
      this.pending.set(row.id, {
        resolve: null, reject: null, timer: null,
        wsTag: String(row.wsTag ?? ''), method: String(row.method ?? 'unknown'),
        sessionId: String(row.sessionId ?? ''), expiresAt, restored: true,
      });
    }
    await this.persistPending(this.pendingRows(now), excluded);
  }

  /**
   * Varsayılan çağrıda SQLite snapshot'ını da birleştirir; bellek haritası
   * boşken canlı kalıcı kayıtları silmez. Bilinçli silme, açık rows listesi
   * ile yapılır (rows=[] anahtarı gerçekten siler).
   */
  async persistPending(rows = null, excludedIds = new Set()) {
    const excluded = mergePendingExclusions(this.pendingRemoved, excludedIds);
    let list;
    if (rows !== null) {
      list = rows.filter((row) => !excluded.has(row?.id));
    } else {
      const now = Date.now();
      const saved = await this.ctx.storage.get(PENDING_KEY);
      const byId = new Map();
      if (Array.isArray(saved)) {
        for (const row of saved) {
          const expiresAt = Number(row?.expiresAt);
          if (row?.id && !excluded.has(row.id) && Number.isFinite(expiresAt) && expiresAt > now) {
            byId.set(row.id, {
              id: row.id, wsTag: String(row.wsTag ?? ''),
              method: String(row.method ?? 'unknown'),
              sessionId: String(row.sessionId ?? ''), expiresAt,
            });
          }
        }
      }
      for (const row of this.pendingRows(now)) {
        if (!excluded.has(row.id)) byId.set(row.id, row);
      }
      list = [...byId.values()];
    }
    if (list.length) await this.ctx.storage.put(PENDING_KEY, list);
    else await this.ctx.storage.delete(PENDING_KEY);
  }

  /** Mutation izi varsa pending kaydı expired/cancelled diye kapatma. */
  proposalUncertainty(row) {
    const canonical = canonicalProposalPayload(row?.result);
    return row?.status === 'applying' || Boolean(canonical?.proposalError)
      || canonical?.mutationApplied === true || canonical?.statusUnconfirmed === true;
  }

  unconfirmedProposalRecord(row, reason, extra = {}) {
    const canonical = canonicalProposalPayload(row?.result);
    const previousResult = row?.result && typeof row.result === 'object' ? row.result : {};
    return {
      ...row,
      statusUnconfirmed: true,
      result: {
        ...previousResult,
        status: row.status,
        proposalId: row.proposalId,
        commandId: row.commandId,
        // statusUnconfirmed varken false bir kanıt değil, bilinmeyenli bir
        // kayıt olarak taşınır; Worker bunu başarıya çeviremez.
        mutationApplied: canonical?.mutationApplied === true,
        statusUnconfirmed: true,
        reason,
        ...extra,
      },
      updatedAt: Date.now(),
    };
  }

  async readProposalRecords() {
    const rows = await this.ctx.storage.get(PROPOSAL_KEY);
    const now = Date.now();
    const source = Array.isArray(rows) ? rows : [];
    const list = [];
    let changed = false;
    for (const row of source) {
      const unconfirmed = row?.status === 'applying' || row?.statusUnconfirmed === true
        || row?.result?.statusUnconfirmed === true;
      const stale = !(row?.updatedAt > now - PROPOSAL_RETENTION_MS);
      if (!row?.proposalId || (stale && !unconfirmed)) {
        changed = true;
        continue;
      }
      const expired = row.expiresAt && Number(row.expiresAt) <= now;
      if (expired && PROPOSAL_PENDING_STATUSES.has(row.status)) {
        if (this.proposalUncertainty(row)) {
          // approved/approval_required kaydıyla eşzamanlı bir applied izi
          // varsa TTL, gerçek sonucu uydurup expired demez.
          list.push(this.unconfirmedProposalRecord(row, 'proposal_ttl_unconfirmed', { ttlExpired: true }));
        } else {
          list.push({
            ...row,
            status: 'expired',
            result: {
              ...(row.result && typeof row.result === 'object' ? row.result : {}),
              status: 'expired', proposalId: row.proposalId, commandId: row.commandId,
              mutationApplied: false, reason: 'proposal_expired',
            },
            updatedAt: now,
          });
        }
        changed = true;
      } else if (expired && row.status === 'applying') {
        // Applying, mutation sonucu belirsiz olduğu için expired/rolled_back
        // yapılamaz. TTL açık unconfirmed işareti ve alarmla korunur.
        if (!row.statusUnconfirmed && !row.result?.statusUnconfirmed) {
          list.push(this.unconfirmedProposalRecord(row, 'proposal_ttl_unconfirmed', { ttlExpired: true }));
          changed = true;
        } else list.push(row);
      } else {
        list.push(row);
      }
    }
    if (changed || list.length !== source.length) await this.ctx.storage.put(PROPOSAL_KEY, list);
    return list;
  }

  async writeProposalRecord(record) {
    const rows = await this.readProposalRecords();
    const previous = rows.find((row) => row.proposalId === record.proposalId);
    // Terminal kayıt immutable: aynı status'la gelen late/duplicate result bile
    // ilk kanıtlanmış sonucu overwrite edemez.
    if (previous && PROPOSAL_TERMINAL_STATUSES.has(previous.status)) return previous;
    const next = [...rows.filter((row) => row.proposalId !== record.proposalId), record];
    await this.ctx.storage.put(PROPOSAL_KEY, next.slice(-100));
    if (!PROPOSAL_TERMINAL_STATUSES.has(record.status)) {
      await this.scheduleProposalAlarm(record).catch(() => {});
    }
    return record;
  }

  /** Socket kapandığında onay bekleyen kayıtları cancel; mutation izi varsa
   *  applying/approved kaydını sessizce rolled_back saymaz. */
  async closeProposalRecordsForSocket(tag) {
    if (!tag) return;
    const rows = await this.readProposalRecords();
    for (const row of rows) {
      if (row.wsTag !== tag) continue;
      if (PROPOSAL_PENDING_STATUSES.has(row.status) && !this.proposalUncertainty(row)) {
        await this.writeProposalRecord({
          ...row,
          status: 'cancelled',
          result: {
            ...(row.result && typeof row.result === 'object' ? row.result : {}),
            status: 'cancelled', proposalId: row.proposalId, commandId: row.commandId,
            mutationApplied: false, reason: 'phone_connection_closed',
          },
          updatedAt: Date.now(),
        });
      } else if (!PROPOSAL_TERMINAL_STATUSES.has(row.status)
        && (row.status === 'applying' || this.proposalUncertainty(row))) {
        await this.writeProposalRecord(this.unconfirmedProposalRecord(
          row, 'phone_connection_closed', { connectionClosed: true },
        ));
      }
    }
  }

  /** Proposal TTL'ini pending RPC alarmından ayrı olarak DO alarmına bağla. */
  async scheduleProposalAlarm(record) {
    const expiresAt = Number(record?.expiresAt);
    if (!Number.isFinite(expiresAt) || PROPOSAL_TERMINAL_STATUSES.has(record?.status)
      || typeof this.ctx.storage.setAlarm !== 'function') return;
    const existing = typeof this.ctx.storage.getAlarm === 'function'
      ? await this.ctx.storage.getAlarm().catch(() => null)
      : null;
    const at = Math.max(Date.now() + 1000, expiresAt);
    if (existing == null || !Number.isFinite(Number(existing)) || at < Number(existing)) {
      await this.ctx.storage.setAlarm(at);
    }
  }

  async dropPending(id, entry = null) {
    const p = this.pending.get(id) ?? entry;
    if (p?.timer) clearTimeout(p.timer);
    // İlk await'den önce sil: timeout ile reply yarışı kaydı yeniden
    // restored girişe dönüştüremez. Hydration, silinen ID'yi hariç tutarak
    // diğer SQLite kayıtlarını hem haritaya hem kalıcı snapshot'a birleştirir.
    this.pendingRemoved.add(id);
    this.pending.delete(id);
    await this.hydratePending(Date.now(), new Set([id]));
  }

  /** DO alarmı: hibernasyon sonrasında bile süresi dolan komutları temizler. */
  async alarm() {
    const now = Date.now();
    // Önce SQLite'daki canlı/restored girişleri de haritaya al; aksi hâlde
    // yalnız bellek haritasına dayalı temizlik canlı kayıtları silebilir.
    await this.hydratePending(now);
    for (const [id, p] of this.pending.entries()) {
      if (p.expiresAt <= now) {
        if (p.timer) clearTimeout(p.timer);
        this.pendingRemoved.add(id);
        this.pending.delete(id);
        try { p.reject?.(new Error(`Telefon yanıt süresi doldu (${p.method}).`)); } catch { /* yoksay */ }
      }
    }
    await this.persistPending(this.pendingRows(now));
    let proposalRows = [];
    try { proposalRows = await this.readProposalRecords(); } catch { /* proposal alarmı diğer temizliği engellemez */ }
    // v7.7 (P2-12): yedeklenmiş alarmlar için tarama da bu alarm zemininde koşar.
    try { await this.sweepAlarms(); } catch { /* tarama hatası bekleyen komutları etkilemez */ }
    const candidates = [];
    if (this.pending.size) {
      candidates.push(Math.min(...[...this.pending.values()].map((p) => p.expiresAt)));
    }
    for (const row of proposalRows) {
      const expiresAt = Number(row?.expiresAt);
      if (!PROPOSAL_TERMINAL_STATUSES.has(row?.status) && Number.isFinite(expiresAt) && expiresAt > now) {
        candidates.push(expiresAt);
      }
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
   *
   * DENETİM 2027-01-01 (W8): koşul değerlendirmesi artık paylaşılı sözleşmeden
   * gelir (shared/alert-contract.js) — bulut, uygulamanın kabul etmediği bir koşulu
   * "below" sanıp ters yönde tetikleyemiyor ve geçersiz kaydı yedekten silemiyor.
   * Kota çekmeleri 4'lü havuzda: bulutun eşzamanlı alt-istek tavanına çarpmayız.
   */
  async sweepAlarms() {
    if (!bistStatus().open) return;
    const state = await this.ctx.storage.get(USER_STATE_KEY);
    const alarms = Array.isArray(state?.blob?.alerts) ? state.blob.alerts : [];
    if (!alarms.length) return;
    const ids = [...new Set(alarms.map((a) => a?.assetId).filter(Boolean))];
    const prices = {};
    let cursor = 0;
    const worker = async () => {
      while (cursor < ids.length) {
        const id = ids[cursor++];
        try { const q = await getQuote(id); if (q?.price != null) prices[id] = q.price; } catch { /* kota atlanır */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
    const { fired, remaining, invalid } = checkAlerts(alarms, prices);
    if (!fired.length) return;
    const events = fired.map((a) => alarmEvent(a, a.seenPrice));
    const prev = await this.ctx.storage.get(ALARM_EVENTS_KEY).catch(() => null);
    const merged = [...(Array.isArray(prev) ? prev : []), ...events].slice(-50);
    await this.ctx.storage.put(ALARM_EVENTS_KEY, merged);
    state.blob.alerts = remaining;
    await this.ctx.storage.put(USER_STATE_KEY, state);
    // Tetiklenmeyen/bozuk kayıtlar kullanıcı durumuna dokunulmadan kalır.
    return { fired: events.length, remaining: remaining.length, invalid: invalid.length };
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
      try { server.send(JSON.stringify({ type: 'capabilities', approvalProtocol: APPROVAL_PROTOCOL_VERSION })); } catch { /* soket kapanmış olabilir */ }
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
        approvalProtocol: meta?.approvalProtocol ?? null,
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
      const { method, params = {}, timeoutMs = DEFAULT_TIMEOUT_MS, sessionId = '' } = body ?? {};
      const effectiveTimeout = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
      const wsTag = ws.deserializeAttachment()?.wsTag ?? '';
      const id = `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const expiresAt = Date.now() + effectiveTimeout;

      const pendingPromise = new Promise((resolve, reject) => {
        // Timer hızlı yol; alarm ise hibernasyon sonrası garanti edilen zaman aşımıdır.
        const timer = setTimeout(() => {
          // dropPending belleği senkron siler; SQLite temizliği sonra
          // tamamlanırken timeout promise'i hemen fail-closed olur.
          void this.dropPending(id)
            .catch(() => { /* kalıcı yazma hatası alarm ile sonraki temizliğe bırakılır */ });
          reject(new Error(`Telefon yanıt süresi doldu (${effectiveTimeout} ms): ${method}`));
        }, effectiveTimeout);
        this.pendingRemoved.delete(id);
        this.pending.set(id, { resolve, reject, timer, wsTag, method, sessionId: String(sessionId ?? ''), expiresAt });
        try {
          ws.send(JSON.stringify({ id, type: 'cmd', method, params }));
        } catch (sendErr) {
          clearTimeout(timer);
          this.pendingRemoved.add(id);
          this.pending.delete(id);
          reject(new Error(`Telefon soketine yazılamadı: ${sendErr?.message || sendErr}`));
        }
      });
      // Komut çıkar çıkmaz SQLite'a ve alarma yaz: arada hibernasyon olursa bilgi kaybolmaz.
      await this.persistPending(this.pendingRows());
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, expiresAt));
      try {
        const result = await pendingPromise;
        await this.persistPending(this.pendingRows());
        return Response.json({ ok: true, result });
      } catch (e) {
        await this.persistPending(this.pendingRows());
        return Response.json({ ok: false, error: e.message || String(e) }, { status: 504 });
      } finally {
        // Bekleyen komut kaldıysa alarmı o en erken bitiş zamanına kur.
        if (this.pending.size) {
          const next = Math.min(...[...this.pending.values()].map((p) => p.expiresAt));
          await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, next));
        }
      }
    }

    // 3b) Telefon proposal sonucu: yalnız aynı MCP sessionId + proposalId ile okunur.
    // Bu endpoint relay'in internal stub'udur; Worker herkese açık bir URL açmaz.
    if (url.pathname === '/internal/proposal' && request.method === 'GET') {
      const proposalId = String(url.searchParams.get('proposalId') ?? '');
      const sessionId = String(url.searchParams.get('sessionId') ?? '');
      if (!proposalId || !sessionId) return Response.json({ ok: false, error: 'proposalId ve sessionId gerekli.' }, { status: 400 });
      const rows = await this.readProposalRecords();
      const row = rows.find((item) => item.proposalId === proposalId && item.sessionId === sessionId);
      if (!row) return Response.json({ ok: false, error: 'proposal_not_found' }, { status: 404 });
      const canonical = canonicalProposalPayload(row.result);
      const statusUnconfirmed = row.statusUnconfirmed === true || row.result?.statusUnconfirmed === true
        || Boolean(canonical?.proposalError) || row.status === 'applying'
        || (row.status !== 'applied' && canonical?.mutationApplied === true);
      if (!PROPOSAL_TERMINAL_STATUSES.has(row.status)) {
        await this.scheduleProposalAlarm(row).catch(() => {});
      }
      return Response.json({
        ok: true, proposalId: row.proposalId, commandId: row.commandId,
        status: row.status, result: row.result,
        statusUnconfirmed,
        mutationApplied: row.status === 'applied' && !statusUnconfirmed
          && proposalMutationApplied(row.result, row.proposalId),
      });
    }

    // 4) Kullanıcı durumu yedeği (v7.7, P2-11): blob DO depolamasında saklanır.
    if (url.pathname === '/internal/user-state') {
      if (request.method === 'PUT') {
        const body = await request.json().catch(() => null);
        const blobError = userBlobError(body?.blob);
        if (blobError) return Response.json({ ok: false, error: blobError }, { status: 400 });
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
        ...(msg.approvalProtocol !== undefined ? { approvalProtocol: String(msg.approvalProtocol ?? '') } : {}),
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

    // Async proposal ara durumu (approved/applying); mutationApplied kesinlikle false olmalı.
    if (msg?.type === 'proposal:status' && msg.proposalId) {
      const rows = await this.readProposalRecords();
      const row = rows.find((item) => item.proposalId === msg.proposalId);
      if (!row || String(row.commandId ?? '') !== String(msg.commandId ?? '') || row.wsTag !== tag) return;
      const result = canonicalProposalPayload(msg.result);
      if (!result || result.proposalError || result.statusUnconfirmed === true) return;
      if (String(result.proposalId ?? '') !== String(msg.proposalId)) return;
      if (String(result.commandId ?? '') !== String(msg.commandId ?? '')) return;
      if (!['awaiting_approval', 'approved', 'applying'].includes(result.status) || result.mutationApplied !== false) return;
      await this.writeProposalRecord({ ...row, status: result.status, result, updatedAt: Date.now() });
      return;
    }

    // Async proposal sonucu (ilk reply zaten pending RPC'yi kapatmış olur).
    if (msg?.type === 'proposal:result' && msg.proposalId) {
      const rows = await this.readProposalRecords();
      const row = rows.find((item) => item.proposalId === msg.proposalId);
      if (!row || String(row.commandId ?? '') !== String(msg.commandId ?? '') || row.wsTag !== tag) return;
      const result = canonicalProposalPayload(msg.result);
      if (!result || result.proposalError || result.statusUnconfirmed === true) return;
      if (String(result.proposalId ?? '') !== String(msg.proposalId)) return;
      if (String(result.commandId ?? '') !== String(msg.commandId ?? '')) return;
      const status = result.status;
      if (!PROPOSAL_TERMINAL_STATUSES.has(status)) return;
      if (status === 'applied' ? result.mutationApplied !== true : result.mutationApplied !== false) return;
      await this.writeProposalRecord({ ...row, status, result, updatedAt: Date.now() });
      return;
    }

    // RPC yanıtı (yalnızca komutu gönderdiğimiz soketten gelirse geçerli)
    if (msg?.type === 'reply' && msg.id) {
      const entry = this.pending.get(msg.id);
      if (!entry || (entry.wsTag && tag && entry.wsTag !== tag)) return;
      if (entry.restored) {
        // Hibernasyon sonrası orijinal HTTP isteği geri getirilemez. Geç
        // reply'i success/error gibi tüketmek mutation sonucunu kaybeder;
        // durable kayıt TTL/alarm ile fail-closed kapanır.
        return;
      }
      if (msg.ok && isApprovalRequiredPayload(msg.result)) {
        const proposal = canonicalProposalPayload(msg.result);
        if (!proposal || proposal.proposalError || proposal.status !== 'approval_required'
          || !proposal.proposalId || String(proposal.commandId ?? '') !== String(msg.id)) {
          await this.dropPending(msg.id, entry);
          entry.reject?.(new Error('approval_required: proposal/command korelasyonu geçersiz.'));
          return;
        }
        await this.writeProposalRecord({
          proposalId: String(proposal.proposalId), commandId: String(msg.id),
          sessionId: String(entry.sessionId ?? ''), wsTag: entry.wsTag ?? tag,
          method: entry.method, status: 'approval_required', result: proposal,
          updatedAt: Date.now(), expiresAt: Date.parse(proposal.expiresAt) || entry.expiresAt,
        });
      }
      await this.dropPending(msg.id, entry);
      if (msg.ok) entry.resolve?.(msg.result);
      else entry.reject?.(new Error(msg.error || 'Telefon komutu başarısız.'));
    }
  }

  async webSocketClose(ws) {
    // Hibernasyon sonrası yeni DO örneğinde harita boş olabilir. Kapanış
    // persistPending() çağrısından önce SQLite kayıtlarını geri yükle.
    await this.hydratePending();
    const tag = ws.deserializeAttachment()?.wsTag ?? '';
    await this.closeProposalRecordsForSocket(tag);
    for (const [id, p] of this.pending.entries()) {
      // Restored kayıtların orijinal HTTP isteği yoktur; socket olayıyla
      // mutation kanıtı silinmez, yalnız DO alarmı/TTL temizler.
      if (p.restored) continue;
      // DENETİM 2027-01-01 (W9): attachment okunamazsa tag boş gelir. Eskiden boş
      // tag "hepsi benim" anlamına geliyordu ve yeni soketin bekleyen komutlarını
      // de iptal edip sahte "telefon bağlantısı kapandı" üretiyordu.
      if (!tag && p.wsTag) continue;   // sahipliği bilinen komuta dokunma
      if (tag && p.wsTag && p.wsTag !== tag) continue; // başka (yeni) soketin komutuna dokunma
      if (p.timer) clearTimeout(p.timer);
      this.pendingRemoved.add(id);
      this.pending.delete(id);
      try { p.reject(new Error('Telefon bağlantısı kapandı.')); } catch { /* yoksay */ }
    }
    await this.persistPending(this.pendingRows());
    try { ws.close(); } catch { /* kapalı */ }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
