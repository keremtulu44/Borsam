// Borsam v7 MCP Telefon Köprüsü (Cloudflare Durable Object wss://.../ws/phone istemcisi).
// Split screen / son kullanılanlarda Android Foreground Service ile canlı kalır.
//
// v7.5.2 temizliği: native `McpBridge` plugin'i de `@capacitor/core`'dan tembel yüklenir;
// bu modül Node testlerinde paketsiz import edilebilmeli (net.js ile aynı desen).
import { isApp } from './net.js';
import { APP_VERSION, APP_BUILD, SCHEMA_VERSION } from './version.js';
import {
  APPROVAL_PROTOCOL_VERSION, approvalRequiredPayload, classifyOperation, requiresApproval,
  proposalStatusPayload,
} from '../../shared/approval-contract.js';
import { AssistantActionService, ProposalStore } from './assistant-actions.js';
import { canonicalScopeKey } from './asset-scope.js';

let nativePromise = null;
let nativePlugin = null;

// Capacitor plugin proxy'leri thenable'dır: Promise, iade edilen proxy'nin `then`
// metodunu bir native plugin çağrısı gibi assimilate eder. Bu da nativeBridge()
// promise'inin çözülmemesine ve connect()'in WebSocket açmadan beklemesine yol açar.
// Promise'e yalnız then içermeyen, bilinen plugin metodlarını forward eden bir facade veririz.
function nativeBridgeFacade(plugin) {
  if (!plugin) return null;
  return {
    start: (...args) => plugin.start(...args),
    updateStatus: (...args) => plugin.updateStatus(...args),
    stop: (...args) => plugin.stop(...args),
    addListener: (...args) => plugin.addListener(...args),
  };
}

/** Native McpBridge plugin'i (yalnız APK'da; tarayıcı/Node'da null). Bir kez yüklenir. */
export function nativeBridge() {
  if (!isApp) return Promise.resolve(null);
  if (nativePlugin) return Promise.resolve(nativeBridgeFacade(nativePlugin));
  nativePromise ??= import('@capacitor/core')
    .then((m) => {
      nativePlugin = m.registerPlugin('McpBridge');
      return nativeBridgeFacade(nativePlugin);
    })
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

function settleNativeCall(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  return Promise.race([
    Promise.resolve(promise).catch(() => null),
    timeout,
  ]).finally(() => clearTimeout(timer));
}

export class McpBridgeClient {
  constructor({
    handlers, onState = () => {}, onCommand = null, onProposal = null,
    getConfig = () => ({}), getCommandContext = () => ({}), asyncApproval = false,
    requireApprovalHandshake = false, now = () => Date.now(), commandTimeoutMs = 45_000,
    connectionTimeoutMs = 15_000, nativeBridgeTimeoutMs = 3_000,
    transactionManager = null, getTransactionOptions = null, approvedOperationExecutor = null,
  } = {}) {
    this.handlers = handlers;
    this.onState = onState;
    // Ajanın grafikte yaptığı değişiklikleri kullanıcıya anında bildirmek için (v7.5.0).
    this.onCommand = typeof onCommand === 'function' ? onCommand : null;
    this.onProposal = typeof onProposal === 'function' ? onProposal : null;
    this.getConfig = getConfig;
    this.getCommandContext = typeof getCommandContext === 'function' ? getCommandContext : () => ({});
    // Async kanal açıkça etkinleştirilmedikçe mutating komut fail-closed reddedilir.
    this.asyncApproval = asyncApproval === true;
    this.approvalProtocol = this.asyncApproval ? APPROVAL_PROTOCOL_VERSION : null;
    this.requireApprovalHandshake = requireApprovalHandshake === true;
    this.transactionManager = transactionManager;
    this.getTransactionOptions = typeof getTransactionOptions === 'function' ? getTransactionOptions : null;
    this.approvedOperationExecutor = typeof approvedOperationExecutor === 'function' ? approvedOperationExecutor : null;
    this.serverApprovalProtocol = null;
    this.commandTimeoutMs = commandTimeoutMs;
    this.connectionTimeoutMs = Number.isFinite(connectionTimeoutMs) && connectionTimeoutMs > 0 ? connectionTimeoutMs : 15_000;
    this.nativeBridgeTimeoutMs = Number.isFinite(nativeBridgeTimeoutMs) && nativeBridgeTimeoutMs > 0 ? nativeBridgeTimeoutMs : 3_000;
    this.proposalCommands = new Map(); // proposalId -> { ws, commandId, method, startedAt }
    const proposalStore = new ProposalStore({ now, onChange: (proposal) => this.handleProposalStatus(proposal) });
    this.actionService = new AssistantActionService({
      store: proposalStore,
      executor: (operations, context) => this.executeApprovedOperations(operations, context),
      onResult: (proposal, result) => this.handleProposalResult(proposal, result),
    });
    this.expiryTimer = setInterval(() => {
      try { this.expireDue(); } catch { /* bir bozuk kayıt diğer proposal'ları kilitlemez */ }
    }, 30_000);
    this.expiryTimer.unref?.();
    this.ws = null;
    this.state = 'off'; // 'off' | 'connecting' | 'connected' | 'error'
    this.lastError = '';
    this.logs = []; // son 20 istek (zenginleştirilmiş: süre, hata kodu, çizim doğrulaması)
    this.logLimit = 20;
    this.stats = { calls: 0, ok: 0, fail: 0, verified: 0, rendered: 0, totalMs: 0, lastAt: null, denied: 0 };
    this.sessionStartedAt = null;
    this.pingTimer = null;
    this.retryTimer = null;
    this.connectionTimer = null;
    this.connectGeneration = 0;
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

  /** Onaylanan MCP operation'larını, ilk request'ten ayrı bir executor'da çalıştırır. */
  async executeApprovedOperations(operations, { signal = null, proposal = null, source = 'mcp' } = {}) {
    const list = Array.isArray(operations) ? operations : [operations];
    const callHandler = async (operation, { signal: callSignal = signal } = {}) => {
      const aborted = (reason) => Object.assign(new Error('Onaylanan komut iptal edildi.', { cause: reason }), { name: 'AbortError', code: 'aborted' });
      if (callSignal?.aborted) throw aborted(callSignal.reason);
      const fn = this.handlers[operation.method];
      if (typeof fn !== 'function') throw new Error(`Desteklenmeyen komut: ${operation.method}`);
      const controller = new AbortController();
      let timer = null;
      let rejectAbort = null;
      let handlerSettled = false;
      let timeoutError = null;
      const onExternalAbort = () => {
        const error = aborted(callSignal?.reason);
        controller.abort(error);
        rejectAbort?.(error);
      };
      if (callSignal?.aborted) onExternalAbort();
      else callSignal?.addEventListener('abort', onExternalAbort, { once: true });
      const abortPromise = new Promise((_, reject) => { rejectAbort = reject; });
      const handlerPromise = Promise.resolve().then(() => fn(operation.params ?? {}, { signal: controller.signal }));
      const trackedHandler = handlerPromise.then((value) => {
        handlerSettled = true;
        return value;
      }, (error) => {
        handlerSettled = true;
        throw error;
      });
      try {
        const result = await Promise.race([
          trackedHandler,
          abortPromise,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              timeoutError = Object.assign(new Error(`Onaylanan komut zaman aşımı (${this.commandTimeoutMs} ms).`), { code: 'timeout' });
              controller.abort(timeoutError);
              reject(timeoutError);
            }, this.commandTimeoutMs);
          }),
        ]);
        if (controller.signal.aborted) throw controller.signal.reason ?? aborted(callSignal?.reason);
        if (result?.ok === false) {
          const error = new Error(result.error || `${operation.method} başarısız.`);
          error.code = result.code;
          throw error;
        }
        return result;
      } catch (error) {
        // Timeout/abort sonrası handler hâlâ çalışıyorsa rollback'i hemen
        // yapmayız: geç gelen bir mutation, rollback'ten sonra state'e sızabilir.
        // Handler signal'ı desteklese bile settle olması beklenir; bu, timeout
        // yanıtını geciktirse de kalıcı state'in güvenliği timeout gecikmesinden
        // önceliklidir.
        if (!handlerSettled) {
          try { await trackedHandler; } catch { /* orijinal timeout/abort hatası korunur */ }
        }
        if (timeoutError && error !== timeoutError) error.timeoutCause = timeoutError;
        throw error;
      } finally {
        clearTimeout(timer);
        callSignal?.removeEventListener?.('abort', onExternalAbort);
      }
    };

    // Uygulama, drawing ve drawing-dışı işlemler için kendi kapsam policy'sini
    // seçebilir. Handler timeout'u aynı callHandler üzerinden korunur.
    if (this.approvedOperationExecutor) {
      return this.approvedOperationExecutor(list, { proposal, source, signal }, callHandler);
    }

    // Adapter enjekte edilmediyse eski, test edilebilir doğrudan executor korunur.
    // Uygulamada transactionManager + getTransactionOptions birlikte verilir; böylece
    // onay sonrası handler, snapshot/verify/commit/rollback kapısından geçer.
    if (!this.transactionManager) {
      const results = [];
      for (const operation of list) results.push(await callHandler(operation));
      return results.length === 1 ? results[0] : { ok: true, results };
    }
    if (!this.getTransactionOptions) {
      throw Object.assign(new Error('MCP transaction kapsam adapter’ı gerekli.'), { code: 'transaction_scope_required' });
    }
    const options = await this.getTransactionOptions(list, { proposal, source, signal });
    if (!options?.scopeKey) {
      throw Object.assign(new Error('Onaylanan işlem için hedef kapsam belirlenemedi.'), { code: 'scope_unknown' });
    }
    return this.transactionManager.execute({
      ...options,
      operations: list,
      source,
      proposal,
      signal,
      apply: async () => {
        const results = [];
        for (const operation of list) results.push(await callHandler(operation));
        return {
          ok: true,
          results,
          drawn: results.reduce((sum, item) => sum + Number(item?.drawn ?? item?.drawnNow ?? 0), 0),
          rendered: results.reduce((sum, item) => sum + Number(item?.rendered ?? 0), 0),
        };
      },
    });
  }

  currentScopeKey() {
    const context = this.getCommandContext() ?? {};
    if (context.scopeKey) return canonicalScopeKey(context.scopeKey, {
      symbol: context.symbol, timeframe: context.timeframe ?? 'D',
    });
    if (!context.symbol) return null;
    // main.js kapsamı symbol#TF biçimindedir; burada da aynı canonical biçim kullanılır.
    return canonicalScopeKey('', { symbol: context.symbol, timeframe: context.timeframe ?? 'D' });
  }

  handleProposalStatus(proposal) {
    if (!['awaiting_approval', 'approved', 'applying'].includes(proposal?.status)) return;
    const record = this.proposalCommands.get(proposal.id);
    if (!record || record.ws?.readyState !== 1) return;
    try {
      record.ws.send(JSON.stringify({
        type: 'proposal:status', id: record.commandId, commandId: record.commandId,
        proposalId: proposal.id, result: proposalStatusPayload(proposal),
      }));
    } catch { /* soket kapanmış olabilir */ }
  }

  /** Proposal sonucunu aynı soketten, ilk RPC reply'sinden bağımsız iletir. */
  handleProposalResult(proposal, payload) {
    const record = this.proposalCommands.get(proposal.id);
    if (!record) return;
    const result = proposalStatusPayload(proposal, payload?.result ?? payload);
    if (payload?.status) result.status = payload.status;
    if (payload?.ok !== undefined) result.ok = payload.ok;
    if (payload?.error) result.error = payload.error;
    if (payload?.reason) result.reason = payload.reason;
    const actual = result?.result && typeof result.result === 'object' ? result.result : {};
    const applied = proposal.status === 'applied' && result?.mutationApplied === true;
    const partial = payload?.partial === true || actual?.partial === true || result?.partial === true;
    if (partial) result.partial = true;
    if (record.ws?.readyState === 1) {
      try {
        record.ws.send(JSON.stringify({
          type: 'proposal:result', id: record.commandId, commandId: record.commandId,
          proposalId: proposal.id, ok: result?.ok !== false, result,
        }));
      } catch { /* soket kapanmış olabilir; durum serviste kalır */ }
    }
    this.pushLog({
      method: record.method, tool: record.method, ok: applied && !partial,
      ms: Math.max(0, Date.now() - record.startedAt), note: partial ? 'applied_partial' : proposal.status,
      code: partial ? 'render_partial' : (applied ? null : proposal.status), approvalResult: true,
      status: proposal.status, proposalId: proposal.id, mutationApplied: applied === true,
      ...(partial ? { partial: true } : {}),
      ...(typeof actual.verified === 'boolean' ? { verified: actual.verified } : {}),
      ...(Number.isFinite(Number(actual.rendered)) ? { rendered: Number(actual.rendered) } : {}),
      ...(Number.isFinite(Number(actual.drawn)) ? { drawn: Number(actual.drawn) } : {}),
    });
  }

  /** UI onay kartındaki butonlar bu metodu kullanır; approvalHash karttan alınmaz. */
  async approveProposal(id, options = {}) {
    const key = String(id ?? '');
    const record = this.proposalCommands.get(key);
    if (!record) throw Object.assign(new Error('Proposal bulunamadı.'), { code: 'proposal_not_found' });
    const scopeKey = options.scopeKey ?? this.currentScopeKey();
    if (!scopeKey) throw Object.assign(new Error('Onay için aktif grafik kapsamı gerekli.'), { code: 'scope_unknown' });
    record.controller = new AbortController();
    try {
      return await this.actionService.approve(key, { ...options, scopeKey, signal: record.controller.signal });
    } finally {
      record.controller = null;
    }
  }

  rejectProposal(id, reason) { return this.actionService.reject(String(id ?? ''), reason); }
  cancelProposal(id, reason) { return this.actionService.cancel(String(id ?? ''), reason); }
  getProposal(id) { return this.actionService.get(String(id ?? '')); }
  listProposals() { return this.actionService.list(); }
  expireDue() { return this.actionService.expireDue(); }

  /** Bir mutating command için proposal oluşturur; handler bu metodda çağrılmaz. */
  async requestMcpProposal(ws, msg, startedAt) {
    const pending = await this.actionService.request(
      { method: msg.method, params: msg.params ?? {} },
      { source: 'mcp', commandId: msg.id, context: this.getCommandContext() ?? {} },
    );
    const previous = this.proposalCommands.get(pending.proposalId);
    if (previous && previous.ws !== ws) {
      throw Object.assign(new Error('Proposal başka bir telefon oturumuna ait.'), { code: 'proposal_session_mismatch' });
    }
    this.proposalCommands.set(pending.proposalId, {
      ws, commandId: String(msg.id), method: msg.method, startedAt,
      scopeKey: pending.proposal?.scopeKey ?? null, controller: null,
    });
    if (pending.status === 'approval_required') {
      const payload = approvalRequiredPayload(pending.proposal);
      try { this.onProposal?.(payload, pending.proposal); } catch { /* UI hatası protokolü bozmaz */ }
      return { status: 'approval_required', payload };
    }
    return { status: pending.status, payload: proposalStatusPayload(pending.proposal, pending.result ?? null) };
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
        approvalProtocol: this.approvalProtocol,
        lastRttMs: this.lastRttMs,
        lastClockSkewMs: this.lastClockSkewMs,
      }));
    } catch { /* yoksay */ }
    this.syncNative(`Bağlı · ${fg ? 'Ön plan' : 'Arka plan'} · v${APP_VERSION}`);
  }

  clearConnectionTimer() {
    if (this.connectionTimer !== null) clearTimeout(this.connectionTimer);
    this.connectionTimer = null;
  }

  async connect() {
    if (this.connecting) return;
    const generation = ++this.connectGeneration;
    const retrying = this.wantOpen;
    const cfg = this.getConfig();
    const base = cleanBaseUrl(cfg.url);
    const token = String(cfg.token ?? '').trim();
    const url = wsUrlFromBase(base, token);
    if (!url) {
      this.wantOpen = false;
      this.state = 'error';
      this.lastError = 'Güvenli HTTPS/WSS sunucu URL ve MCP Token gerekli.';
      this.clearConnectionTimer();
      const nb = await settleNativeCall(nativeBridge(), this.nativeBridgeTimeoutMs);
      if (nb) await settleNativeCall(nb.stop(), this.nativeBridgeTimeoutMs);
      if (generation === this.connectGeneration) this.emit();
      return;
    }
    this.connecting = true;
    this.wantOpen = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.clearConnectionTimer();
    this.state = 'connecting';
    // Otomatik yeniden denemede önceki hata metni kaybolmasın; kullanıcı
    // token/URL sorununu görebilsin. Açık soket başarılı olunca temizlenir.
    if (!retrying) this.lastError = '';
    this.emit();

    let nb = null;
    try { nb = await settleNativeCall(nativeBridge(), this.nativeBridgeTimeoutMs); } catch { /* native optional */ }
    if (generation !== this.connectGeneration || !this.wantOpen) return;
    if (nb) {
      try { await settleNativeCall(nb.start({ status: 'MCP sunucusuna bağlanılıyor…' }), this.nativeBridgeTimeoutMs); } catch { /* yoksay */ }
    }
    if (generation !== this.connectGeneration || !this.wantOpen) return;

    try {
      // Eski soketin close/open olayları yeni soketin durumunu değiştirmesin.
      const previous = this.ws;
      this.ws = null;
      if (previous) { try { previous.close(1000, 'reconnect'); } catch { /* yoksay */ } }
      const ws = new WebSocket(url);
      this.ws = ws;

      const handleClose = (ev = {}) => {
        if (this.ws !== ws || generation !== this.connectGeneration) return;
        this.clearConnectionTimer();
        this.connecting = false;
        this.cancelProposalsForSocket(ws);
        clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.ws = null;
        if (!this.wantOpen) {
          this.state = 'off';
          this.emit();
          return;
        }
        this.state = 'connecting';
        if (ev.reason !== 'connection_timeout') {
          this.lastError = ev.code === 1006 ? 'Bağlantı koptu, yeniden deneniyor…' : (this.lastError || '');
        }
        this.emit();
        this.syncNative('Yeniden bağlanıyor…');
        const wait = Math.min(30_000, 2_000 * 2 ** Math.min(this.retryCount++, 4));
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (this.wantOpen && generation === this.connectGeneration) this.connect();
        }, wait);
      };

      ws.onopen = () => {
        if (this.ws !== ws || generation !== this.connectGeneration) return;
        this.clearConnectionTimer();
        this.connecting = false;
        this.retryCount = 0;
        this.state = 'connected';
        this.lastError = '';
        this.sessionStartedAt = Date.now();
        this.pushState();
        this.emit();
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws === ws && ws.readyState === 1) {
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
                approvalProtocol: this.approvalProtocol,
              }));
            } catch { /* yoksay */ }
          }
        }, 25_000);
      };

      ws.onmessage = (ev) => {
        if (this.ws === ws && generation === this.connectGeneration) this.handleMessage(ws, ev.data);
      };
      ws.onerror = () => {
        if (this.ws !== ws || generation !== this.connectGeneration) return;
        this.lastError = 'Bağlantı hatası (URL veya Token kontrol edin).';
        this.emit();
      };
      ws.onclose = handleClose;

      // Bazı WebView/network koşullarında open ve close olayı hiç gelmez.
      // Bu durumda sonsuz connecting yerine görünür hata + kontrollü retry gerekir.
      this.connectionTimer = setTimeout(() => {
        if (this.ws !== ws || generation !== this.connectGeneration || ws.readyState === 1) return;
        this.lastError = `Bağlantı zaman aşımı (${this.connectionTimeoutMs} ms). URL, tam MCP_TOKEN ve internet bağlantısını kontrol edin.`;
        try { ws.close(); } catch { /* yoksay */ }
        handleClose({ code: 1006, reason: 'connection_timeout' });
      }, this.connectionTimeoutMs);
    } catch (e) {
      if (generation !== this.connectGeneration) return;
      this.clearConnectionTimer();
      this.connecting = false;
      this.wantOpen = false;
      this.state = 'error';
      this.lastError = e.message || String(e);
      if (nb) await settleNativeCall(nb.stop(), this.nativeBridgeTimeoutMs);
      this.emit();
    }
  }

  cancelProposalsForSocket(ws) {
    for (const [id, record] of this.proposalCommands) {
      if (record.ws !== ws) continue;
      const current = this.actionService.get(id);
      if (!current) continue;
      try {
        if (['awaiting_approval', 'approved'].includes(current.status)) this.actionService.cancel(id, 'Telefon bağlantısı kapandı.');
        else if (current.status === 'applying') record.controller?.abort('Telefon bağlantısı kapandı.');
      } catch { /* terminal durum zaten güvenlik sınırını korur */ }
    }
  }

  async disconnect({ fromNotification = false } = {}) {
    this.connectGeneration += 1;
    this.wantOpen = false;
    this.connecting = false;
    this.clearConnectionTimer();
    // Bağlantı kapanırken onay bekleyen iş kesinlikle çalıştırılmaz; uygulanan işlem abort signal'ına bağlanır.
    for (const [id, record] of this.proposalCommands) {
      const current = this.actionService.get(id);
      if (!current) continue;
      try {
        if (['awaiting_approval', 'approved'].includes(current.status)) this.actionService.cancel(id, 'Telefon bağlantısı kapandı.');
        else if (current.status === 'applying') record.controller?.abort('Telefon bağlantısı kapandı.');
      } catch { /* terminal durum zaten güvenlik sınırını korur */ }
    }
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try { ws.close(1000, 'user_stop'); } catch { /* yoksay */ }
    }
    this.state = 'off';
    this.lastError = '';
    const nb3 = await settleNativeCall(nativeBridge(), this.nativeBridgeTimeoutMs);
    if (!fromNotification && nb3) {
      await settleNativeCall(nb3.stop(), this.nativeBridgeTimeoutMs);
    }
    this.emit();
  }

  async handleMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg?.type === 'capabilities') {
      this.serverApprovalProtocol = msg.approvalProtocol ? String(msg.approvalProtocol) : null;
      this.emit();
      return;
    }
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

    // Bilinmeyen metodu onay kartına dönüştürmek yerine hemen reddet.
    // `full` profilindeki genel izin, uygulamanın handler'ını var sayamaz.
    if (typeof this.handlers?.[msg.method] !== 'function') {
      const note = `Desteklenmeyen komut: ${msg.method}`;
      this.pushLog({ method: msg.method, tool: msg.method, ok: false, ms: 0, note, code: 'unsupported_method' });
      return reply(false, note);
    }

    const classification = classifyOperation({ method: msg.method, params: msg.params ?? {} });
    // İzin (profil) ile onay ayrı şeylerdir. v7.9 onay politikası:
    // - `full` (Tam Kontrol): ajan komutu doğrudan uygular (onay kartı yok).
    // - `chart_alert` / `readonly`: mutasyonlar onay ister; gezinme
    //   (open_asset / set_viewport) onay istemez.
    // Onay gerekiyorsa async kanal yoksa komut fail-closed reddedilir.
    if (requiresApproval({
      permission: perm, method: msg.method, params: msg.params ?? {}, operation: classification,
    })) {
      if (!this.asyncApproval || (this.requireApprovalHandshake && this.serverApprovalProtocol !== APPROVAL_PROTOCOL_VERSION)) {
        const note = 'approval_unsupported: Telefon async approval kanalı etkin değil veya sürüm eşleşmiyor; mutating komut çalıştırılmadı.';
        this.pushLog({ method: msg.method, tool: msg.method, ok: false, ms: 0, note, code: 'approval_unsupported' });
        return reply(false, note);
      }
      try {
        const pending = await this.requestMcpProposal(ws, msg, t0);
        return reply(true, pending.payload);
      } catch (e) {
        const note = e?.message || String(e);
        const code = e?.code || 'approval_error';
        this.pushLog({ method: msg.method, tool: msg.method, ok: false, ms: Date.now() - t0, note, code });
        return reply(false, `${code}: ${note}`);
      }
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
