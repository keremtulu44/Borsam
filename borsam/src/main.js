import { App } from '@capacitor/app';
import { humanizeError } from './user-errors.js';

/** Ortak boş durum: ne olmadığını, neden olmadığını ve bir sonraki adımı söyler. */
function emptyState(title, hint, action = null) {
  return el('div', { className: 'scan-empty', role: 'status' },
    el('strong', { textContent: title }),
    el('p', { textContent: hint }),
    ...(action ? [el('button', { type: 'button', className: 'btn main', textContent: action.label, onclick: action.onClick })] : []));
}
import { SystemBars } from '@capacitor/core';
import { isApp, proxyYahoo } from './net.js';
import { McpBridgeClient, PERMISSIONS, cleanBaseUrl, mcpConfigJson } from './mcp-bridge.js';
import { MarketProvider, findSymbol, normTf, quoteAsset, barsOf, setDataChain, isBistSessionOpen } from './yahoo.js';
import {
  cfgFrom, restHealth, restStatus, restSearch, restTool,
  restUserStateGet, restUserStatePut, restAlarmEvents, restAlarmAck, lastBudget,
} from './rest.js';
import { ALL_ASSETS, EXTRA_ASSETS, findAsset, normalizeAssetIds, storageKeyOf, fmtPrice, assetsMentioned } from './assets.js';
import { AutoDraw, tools, isTool, toolTitle, normalizeSketch } from './draw.js';
import { DrawCursor } from './cursor.js';
import { captureChartJpeg, compressImageFile } from './vision.js';
import { orchestrate, extractJson } from './orchestrator.js';
import {
  PRESETS, PRESET_CONFIG, UNIVERSES, loadScanCache, saveScanCache, scanUniverse, scanBreadth,
  filterScanRows, cloudRowsToLocal, isScannerQuery, detectUniverse, shortlistForAi, PICKER_SYSTEM,
} from './scanner.js';
import { bistStatus, computeFreshness } from './market-status.js';
import { facts, anchors, cleanTail, closedBars, barSpanMs, performance as perfStats, sparkPath, zoneSet, tradePlan } from './analysis.js';
import { APP_VERSION, APP_BUILD, SCHEMA_VERSION, RELEASE_NOTES } from './version.js';
import { scorecard } from './scorecard.js';
import { hamScorecard, hamScorecardTextFromResult } from './ham-score.js';
import { INDICATOR_GROUPS, MA_PRESETS } from './indicators.js';
import { parse, plain, INDICATORS } from './commands.js';
import { makeAlert, normalizeAlert, checkAlerts, bigMoves } from './alerts.js';
import { userBlobError } from './user-state.js';
import * as ai from './ai.js';
import { keepEditorOpen } from './keyboard.js';
import { renderActionCard } from './action-card.js';
import { AssistantActionService } from './assistant-actions.js';
import { DrawingTransactionManager } from './drawing-transaction.js';
import { DrawingPreview } from './drawing-preview.js';
import { DrawingStyleController, mountDrawingStyleUI } from './drawing-style-ui.js';
import { DrawingTemplateStore } from './drawing-template-store.js';
import { evaluateAlertHistorical, alertExecutionMode } from './alert-preview.js';
import { newDrawingIds, normalizeDrawingSpec, toVelaPayload } from './drawing-model.js';
import { duplicateSpec } from './drawing-edit.js';
import { VelaDrawingAdapter } from './drawing-runtime.js';
import { canonicalAssetId, canonicalScopeKey, storageScopeKey as toStorageScopeKey } from './asset-scope.js';
import { classifyOperation, stableStringify } from '../../shared/approval-contract.js';
import { createAutoSave } from './autosave.js';
import { captureStorage, restoreStorageSnapshot, storageFailureError, writeStorageBatch } from './storage-transaction.js';
import { $, el, load, loadList, save as saveStorage, setStorageFailureListener, STORAGE_REASONS,
  sleep, num, pct, spanPrice, TF, TAPE, TAPE_SHORT, shortCode, svg, ICONS, avIcon } from './ui-helpers.js';

// ---------- Tembel grafik motoru (Vela) ----------
// Grafik motoru + Pine yorumlayıcısı uygulamanın en ağır parçası (~3.5 MB).
// Ana ekran, Piyasalar ve AI sekmeleri bu paket olmadan açılır; grafik ilk kez
// açıldığında (veya çizim paleti istendiğinde) tek seferde yüklenir.
let vela = null;
let velaLoading = null;
async function loadVela() {
  if (vela) return vela;
  if (!velaLoading) {
    velaLoading = (async () => {
      const [workspace, plugin, locale, pinets, touch] = await Promise.all([
        import('@luxalgo/vela/workspace'),
        import('@luxalgo/vela/plugin'),
        import('@luxalgo/vela/locales/tr'),
        import('@luxalgo/vela-pinets'),
        import('./touch-drawings.js'),
      ]);
      vela = {
        VelaWorkspace: workspace.VelaWorkspace,
        registerLocale: plugin.registerLocale,
        locale: locale.default,
        PineWorkerEngine: pinets.PineWorkerEngine,
        BorsamTouchDrawings: touch.BorsamTouchDrawings,
        TOUCH_GROUP_LABELS: touch.TOUCH_GROUP_LABELS,
        touchDrawingCatalog: touch.touchDrawingCatalog,
        touchToolHint: touch.touchToolHint,
        TOOL_ANCHORS: touch.TOOL_ANCHORS,
      };
      return vela;
    })().catch((error) => { velaLoading = null; throw error; });
  }
  return velaLoading;
}


// ---------- Durum ----------
// Varsayılan bağlantı biçimi artık 'chat' (/v1/chat/completions); /v1/ask yedek olarak Ayarlar'da.
const loadedSettings = load('settings', {});
const settings = {
  url: '',
  key: '',
  model: 'auto',
  depth: 'deep',
  // İlk açılışta sistem temasına uy (kayıtlı tercih varsa o kazanır).
  theme: globalThis.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
  mcp: { url: '', token: '', permission: 'chart_alert', autoStart: false },
  // Açılışta BIST 30 radar taraması: kişisel kullanımda mobil veri/pil tüketimini
  // kontrol edebilmek için Ayarlar'dan kapatılabilir.
  autoScan: true,
  // Mıknatıs: sürüklerken çizim mum dibine/tepesine oturur (kişisel kullanımda
  // ince hizalama en çok zaman kazandıran ayar).
  drawingSnap: true,
  ...loadedSettings,
  apiMode: loadedSettings?.apiMode === 'ask' ? 'ask' : 'chat',
};
settings.mcp = { url: '', token: '', permission: 'chart_alert', autoStart: false, ...(loadedSettings?.mcp ?? {}) };
const DEFAULT_WATCH = ['BIST:XU100', 'FX:USDTRY', 'EMTIA:GRAMALTIN', 'BIST:THYAO', 'BIST:ASELS', 'BIST:GARAN'];
// Eski kayıtları canonical PIYASA:KOD kimliğine çevirir; yinelenenleri ve
// bilinmeyen varlıkları temizler. Böylece FX/emtia yıldızları ve veri istekleri
// aynı varlığı gösterir.
const migrateWatch = (w) => normalizeAssetIds(w);
const storedWatch = load('watch', null);
let watch = migrateWatch(Array.isArray(storedWatch) ? storedWatch : DEFAULT_WATCH);
const storedAlerts = loadList('alerts');
let alerts = Array.isArray(storedAlerts) ? storedAlerts : [];
const storedRecent = loadList('recent');
let recent = normalizeAssetIds(storedRecent).slice(0, 6);
const recordRecent = (id) => {
  const asset = findAsset(id);
  if (!asset) return null;
  const previous = recent;
  const next = [asset.id, ...recent.filter((x) => x !== asset.id)].slice(0, 6);
  recent = next;
  const result = save('recent', next);
  if (result?.ok === false) {
    recent = previous;
    showToast('Son varlıklar kaydedilemedi', 'Depolama hatası nedeniyle değişiklik geri alındı.');
    return null;
  }
  return asset.id;
};

let activeAssetId = findAsset(load('lastAsset', 'BIST:THYAO'))?.id ?? 'BIST:THYAO';
let activeTf = 'D';

// ---------- Worker REST / veri zinciri (v7.7, P0) ----------
// Yapılandırma yalnız Ayarlar'daki MCP adresi/token doluysa etkinleşir.
// Açılışta tek sağlık denetimi (/health + /api/status) sürüm uyumu ve seans
// durumunu sabitler; zincirin kendisi Worker → TV → Yahoo → önbellek sırasını izler.
let remoteInfo = null; // { version, build, compatOk, bistOpen, bistLabel, at }
const versionGte = (a, b) => {
  const pa = String(a ?? '').split('.').map((x) => Number(x) || 0);
  const pb = String(b ?? '').split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pa[i] > pb[i]; }
  return true;
};
function applyDataChain() { setDataChain(cfgFrom(settings)); }
async function refreshRemoteInfo() {
  const cfg = cfgFrom(settings);
  applyDataChain();
  if (!cfg) { remoteInfo = null; return; }
  const [h, s] = await Promise.allSettled([restHealth(cfg), restStatus(cfg)]);
  const health = h.status === 'fulfilled' ? h.value : null;
  const status = s.status === 'fulfilled' ? s.value : null;
  const minCompat = status?.minCompatAppVersion ?? health?.minCompatAppVersion ?? null;
  remoteInfo = {
    version: status?.version ?? health?.version ?? null,
    build: status?.build ?? health?.build ?? null,
    compatOk: minCompat ? versionGte(APP_VERSION, minCompat) : null,
    bistOpen: status?.bist?.open ?? bistStatus().open,
    bistLabel: status?.bist?.label ?? null,
    at: Date.now(),
  };
}
const remoteInfoText = () => (remoteInfo
  ? `Sunucu v${remoteInfo.version ?? '?'} (derleme ${remoteInfo.build ?? '?'}) · ${remoteInfo.compatOk === false ? 'sürüm UYUMSUZ — uygulamayı güncelleyin' : 'uyumlu'} · BIST ${remoteInfo.bistLabel ?? (remoteInfo.bistOpen ? 'açık' : 'kapalı')}`
  : '');
// v7.3.0 (P2): geçiş sürerken Vela'nın iç marketi hâlâ ESKİ dilimde olabilir. `pendingTf` hedefi tutar;
// böylece `get_phone_status` 1–2 sn "D" demez ve market:changed olayı hedefi ezmez.
let pendingTf = null;
let pendingImage = null;
let marketCtx = null;
let mtfCtx = null;
let bulkCtx = null;
const prevTape = new Map();
const lastBigNotified = {};
const sparkCache = new Map();
const tapeQuotes = new Map();

// --- Spark anlık görüntüsü (kalıcı stale-while-revalidate) ---
// Önceki oturumun son 30 günlük mumu; açılışta satırlar ağ beklemeden boyanır,
// taze veri gelince sessizce değişir. Sayılar her zaman canlı kotasyondandır.
const sparkSnap = new Map(); // id -> { at, bars:[{time,open,high,low,close}] }
const SPARK_SNAP_MAX = 150;
const SPARK_SNAP_TTL = 7 * 24 * 3600 * 1000;
try {
  const raw = JSON.parse(localStorage.getItem('borsam.sparkSnap.v1') || 'null');
  if (Array.isArray(raw?.entries)) {
    for (const [id, at, bars] of raw.entries) {
      if (typeof id === 'string' && Array.isArray(bars) && bars.length && Date.now() - at < SPARK_SNAP_TTL) {
        sparkSnap.set(id, { at, bars });
      }
    }
  }
} catch { /* depolama yok veya bozuk kayıt */ }
let snapPersistTimer = null;
function persistSparkSnap() {
  if (snapPersistTimer) return;
  snapPersistTimer = setTimeout(() => {
    snapPersistTimer = null;
    try {
      const entries = [...sparkSnap.entries()].map(([id, v]) => [id, v.at, v.bars]);
      localStorage.setItem('borsam.sparkSnap.v1', JSON.stringify({ v: 1, entries }));
    } catch { /* kota dolu: anlık görüntü yazımı atlanır */ }
  }, 800);
}
function rememberSpark(id, bars) {
  if (!id || !bars?.length) return;
  sparkCache.set(id, { at: Date.now(), bars });
  while (sparkCache.size > 240) sparkCache.delete(sparkCache.keys().next().value);
  sparkSnap.set(id, {
    at: Date.now(),
    bars: bars.slice(-30).map((b) => ({ time: b.time ?? b.t ?? 0, open: b.open, high: b.high, low: b.low, close: b.close })),
  });
  while (sparkSnap.size > SPARK_SNAP_MAX) sparkSnap.delete(sparkSnap.keys().next().value);
  persistSparkSnap();
}
const snapshotBars = (id) => sparkSnap.get(id)?.bars ?? null;
function pruneMap(map, max, keep) {
  while (map.size > max && map.size > keep) map.delete(map.keys().next().value);
}

// --- Satır işleri görünürlükle ertelenir ---
// Büyük takip listesinde açılışta tüm satırların kota+mum isteği çıkarması yerine
// yalnızca görüntü alanına yakın satırlar ağa çıkar; kalanlar kaydırdıkça dolar.
const rowJobs = new Map(); // el -> run
let rowJobFired = false;
const rowJobObserver = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        rowJobFired = true;
        const job = rowJobs.get(en.target);
        if (job) { rowJobs.delete(en.target); try { job(); } catch { /* yoksay */ } }
      }
    }, { rootMargin: '700px 0px' })
  : null;
let rowJobFlushTimer = null;
let rowScrollArmed = false;
let rowScrollRaf = 0;
function pageTopOf(el) {
  let y = 0;
  let n = el;
  while (n) { y += n.offsetTop || 0; n = n.offsetParent; }
  return y;
}
// content-visibility ile atlanan öğelerin rect'i 0 döner; yakınlık offset zinciriyle ölçülür.
function rowNearViewport(el, margin = 500) {
  if (!el?.isConnected) return false;
  const scroller = el.closest?.('.view-scroll') || el.closest?.('#sheet-body');
  if (!scroller) {
    const r = el.getBoundingClientRect();
    return r.bottom > -margin && r.top < (globalThis.innerHeight || 0) + margin;
  }
  const top = pageTopOf(el);
  const sTop = pageTopOf(scroller) + scroller.scrollTop;
  const h = el.offsetHeight || 58;
  return top + h > sTop - margin && top < sTop + scroller.clientHeight + margin;
}
function sweepRowJobs() {
  rowScrollRaf = 0;
  let ran = 0;
  // Kayıt sırası DOM sırasıdır: ilk uzak öğeden sonrakiler de uzaktadır; önden tara, kare başına en fazla 3 iş çalıştır.
  for (const [target, job] of rowJobs) {
    if (!target.isConnected) { rowJobs.delete(target); rowJobObserver?.unobserve(target); continue; }
    if (ran >= 2) break;
    if (!rowNearViewport(target)) break;
    rowJobs.delete(target);
    rowJobObserver?.unobserve(target);
    try { job(); } catch { /* yoksay */ }
    ran++;
  }
  if (rowJobs.size && ran >= 2 && !rowScrollRaf) {
    rowScrollRaf = globalThis.requestAnimationFrame?.(sweepRowJobs) ?? 0;
  } else if (!rowJobs.size && rowScrollArmed) {
    globalThis.removeEventListener?.('scroll', onRowScroll, true);
    rowScrollArmed = false;
  }
}
function onRowScroll() {
  if (!rowScrollRaf && globalThis.requestAnimationFrame) rowScrollRaf = globalThis.requestAnimationFrame(sweepRowJobs);
}
function armRowScrollCheck() {
  if (rowScrollArmed || !rowJobs.size) return;
  rowScrollArmed = true;
  // Kaydırma iç kapsayıcıda (.view-scroll) olur; capture fazı olayını pencereden de yakalar.
  globalThis.addEventListener?.('scroll', onRowScroll, { passive: true, capture: true });
}
function deferRowJob(el, run) {
  if (!el || typeof run !== 'function') return;
  if (!rowJobObserver) { run(); return; }
  rowJobs.set(el, run);
  rowJobObserver.observe(el);
  armRowScrollCheck();
  if (!rowJobFlushTimer) {
    rowJobFlushTimer = setTimeout(() => {
      rowJobFlushTimer = null;
      // Güvenlik ağı: yalnızca görüntüye yakın işleri çalıştır; uzaklar IO/kaydırma süpürmesinde kalır.
      for (const [target, job] of [...rowJobs]) {
        if (!target.isConnected) { rowJobs.delete(target); rowJobObserver.unobserve(target); continue; }
        if (rowNearViewport(target, 900)) { rowJobs.delete(target); rowJobObserver.unobserve(target); try { job(); } catch { /* yoksay */ } }
      }
    }, 3000);
  }
}
let previewProxyAvailable = null;

// Görünüm durumu: 'home' | 'markets' | 'ai' | 'chart'
let currentView = 'home';
let lastHubView = 'home';
let scanUniv = 'bist30';
let scanPreset = 'all';
let scanState = loadScanCache('bist30'); // taze cache varsa açılışta yeniden tarama yapılmaz
let scanCacheScope = 'local';
let scanAbort = null;
let scanRunning = false;
let scanError = null;
let penArmed = false;

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const paintTheme = () => {
  document.documentElement.dataset.theme = settings.theme;
  document.querySelector('meta[name=theme-color]').content = settings.theme === 'dark' ? '#0e0d0b' : '#f2eee6';
  if (isApp) SystemBars.setStyle({ style: settings.theme === 'dark' ? 'DARK' : 'LIGHT' });
};
paintTheme();

function applyTheme(theme) {
  if (!['dark', 'light'].includes(theme)) throw new Error('Desteklenen tema: dark veya light.');
  // Better Motion: tema değişiminde tüm renk geçişleri aynı anda ateşlenirse
  // arayüz bulanık bir ara renge bulaşır. Geçişi bir kareliğine kapat.
  const root = document.documentElement;
  const previous = settings.theme;
  root.classList.add('theme-switching');
  settings.theme = theme;
  const result = save('settings', settings);
  if (result?.ok === false) {
    settings.theme = previous;
    paintTheme();
    root.classList.remove('theme-switching');
    showToast('Tema kaydedilemedi', 'Depolama hatası nedeniyle değişiklik geri alındı.');
    return null;
  }
  paintTheme();
  void root.offsetWidth;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  if (ws) ws.setTheme(theme);
  return theme;
}

// ---------- Lazy Vela Grafik Motoru (ilk açılışta yüklenmez!) ----------
let ws = null;
let auto = null;
let cursor = null;
let drawingTransaction = null;
let drawingAdapter = null;
let drawingPreview = null;
let drawingStyleController = null;
let drawingStyleUI = null;
let touchDrawings = null;
let drawingPersistenceDepth = 0;
let drawingMetadata = {};

// Named styles Vela DrawingToolDefaults şeklini kullanır; geometri/props/meta
// şablona sızmaz. Native yazım doğrulanmadan localStorage yedek yazılmaz.
const drawingTemplateStore = new DrawingTemplateStore({
  loadLocal: () => loadList('drawingTemplates'),
  saveLocal: (value) => saveStorage('drawingTemplates', value),
  nativeAvailable: () => {
    const drawings = chart()?.drawings;
    // ChartDrawingsControl facade'si tek item save/remove yerine yalnız
    // setToolTemplates açığa çıkarabilir; full-map API yeterli capability'dir.
    return ['toolTemplates', 'setToolTemplates'].every((method) => typeof drawings?.[method] === 'function');
  },
  getNative: () => chart()?.drawings?.toolTemplates?.() ?? {},
  saveNative: (type, name, value) => {
    const drawings = chart()?.drawings;
    if (typeof drawings?.saveToolTemplate === 'function') return drawings.saveToolTemplate(type, name, value);
    if (typeof drawings?.setToolTemplates !== 'function') throw Object.assign(new Error('Bu çizim şablonu bu sürumde kaydedilemiyor.'), { code: 'template_save_unsupported' });
    const native = drawings.toolTemplates?.() ?? {};
    const list = Array.isArray(native[type]) ? native[type] : [];
    const entry = { name, settings: value };
    const at = list.findIndex((item) => item?.name === name);
    const next = at < 0 ? [...list, entry] : list.map((item, index) => index === at ? entry : item);
    return drawings.setToolTemplates({ ...native, [type]: next });
  },
  removeNative: (type, name) => {
    const drawings = chart()?.drawings;
    if (typeof drawings?.removeToolTemplate === 'function') return drawings.removeToolTemplate(type, name);
    if (typeof drawings?.setToolTemplates !== 'function') throw Object.assign(new Error('Bu çizim şablonu bu sürumde silinemiyor.'), { code: 'template_delete_unsupported' });
    const native = drawings.toolTemplates?.() ?? {};
    const list = Array.isArray(native[type]) ? native[type] : [];
    const nextNative = { ...native };
    const rest = list.filter((item) => item?.name !== name);
    if (rest.length) nextNative[type] = rest;
    else delete nextNative[type];
    return drawings.setToolTemplates(nextNative);
  },
  replaceNative: (value) => chart()?.drawings?.setToolTemplates?.(value),
});
const drawingTemplates = () => drawingTemplateStore.list();
async function saveDrawingTemplate(type, name, settings) {
  return drawingTemplateStore.save(type, name, settings);
}
async function deleteDrawingTemplate(type, name) {
  return drawingTemplateStore.remove(type, name);
}

// Transaction süresince main.js içindeki localStorage yazımları transaction'a
// ait bir journal'da tutulur. Commit journal'ı flush eder, rollback siler.
const writeTransactionByScope = new Map();
const writeJournals = new Map();
const currentWriteScope = () => loadedScope ?? storeKey();
const save = (key, value) => {
  const scope = currentWriteScope();
  const transactionId = writeTransactionByScope.get(scope);
  if (drawingPersistenceDepth > 0 && transactionId) {
    if (!writeJournals.has(transactionId)) writeJournals.set(transactionId, new Map());
    writeJournals.get(transactionId).set(key, value);
    return { ok: true, journaled: true };
  }
  if (drawingPersistenceDepth > 0) return { ok: false, reason: 'transaction_open' };
  // saveStorage'nin hata sonucu artık çağrıya görünmeli; takip listesi gibi
  // kullanıcıya "ekledim" diyen akışlar sessizce geri alınmasın.
  return saveStorage(key, value);
};
const saveWithRollback = (key, value, rollback, message = 'Değişiklik kaydedilemedi') => {
  try {
    const result = save(key, value);
    if (result?.ok === false) {
      rollback?.();
      showToast(message, result.reason === 'quota' ? 'Depolama kotası dolu; değişiklik geri alındı.' : 'Depolama yazımı başarısız; değişiklik geri alındı.');
      return false;
    }
    return true;
  } catch (error) {
    rollback?.();
    showToast(message, humanizeError(error));
    return false;
  }
};
const discardWriteJournal = (transactionId) => { writeJournals.delete(transactionId); };
const appPersistenceEntries = (transactionId) => {
  const journal = writeJournals.get(transactionId);
  const entries = new Map();
  // Journal'daki settings/lastAsset gibi diğer uygulama anahtarları da commit'e
  // dahil edilir. Drawing anahtarları ayrı adapter tarafından yönetilir.
  for (const [key, value] of journal ?? []) {
    if (!/^(draw|auto|drawmeta)\./.test(key)) entries.set(key, value);
  }
  // Bu dört alanın canonical in-memory state'i commit'in kaynak gerçeğidir;
  // journal'daki değerlerle aynı olması verifyAppMutationState ile kilitlenir.
  entries.set('alerts', appClone(alerts));
  entries.set('watch', [...watch]);
  entries.set('recent', [...recent]);
  entries.set('pine', [...scripts.values()]);
  // Pasif ajan kütüphaneleri active Map'lerden değil, handler'ın journal'da
  // tuttuğu exact listeden yazılır; aksi halde açılış süpürmesi geri gelebilir.
  if (journal?.has('agentIndicators')) entries.set('agentIndicators', journal.get('agentIndicators'));
  if (journal?.has('agentPine')) entries.set('agentPine', journal.get('agentPine'));
  return [...entries.entries()];
};
let chartBooting = null;
let currentChartAsset = activeAssetId;
const scripts = new Map();
const keepScripts = () => save('pine', [...scripts.values()]);

// ---------- v7.6: ajan kaynak takibi (indikatör/Pine) ----------
// Ajanın ekledikleri oturumda handle id ile izlenir; kalıcı kopyalar ayrı depolarda
// ('agentPine' kodları, 'agentIndicators' tipleri) saklanır ve açılışta KENDİLİĞİNDEN
// koşulmaz — İndikatörler sayfasında "Ajan" rozetiyle tıklanınca aktifleşir.
const agentIndicators = new Map(); // handleId -> {type, title, inputs}
const agentPineRuns = new Map(); // handleId -> {run, title, kind, code}
let pineBusy = false;
const AGENT_STORE_CAP = 25;
const r2 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null);
const safeInputValues = (h) => { try { return h?.inputValues?.() ?? {}; } catch { return {}; } };
const safeListIndicators = (ch) => { try { return ch?.indicators?.() ?? []; } catch { return []; } };
const safeDrawingsCount = () => { try { return hasChart() ? chart().drawings.all().length : 0; } catch { return 0; } };
const inputsMatchSpec = (specInputs, currentInputs) => {
  const sp = specInputs ?? {};
  const cu = currentInputs ?? {};
  return Object.entries(sp).every(([k, v]) => JSON.stringify(cu[k]) === JSON.stringify(v));
};
const storeAgentPine = (code, title, kind) => {
  const list = loadList('agentPine').filter((x) => x.code !== code);
  list.push({ code, title: title ?? null, kind: kind ?? 'indicator', addedAt: Date.now() });
  const result = save('agentPine', list.slice(-AGENT_STORE_CAP));
  if (result?.ok === false) { showToast('Ajan Pine kaydı saklanamadı', 'Depolama yazımı başarısız.'); return false; }
  return true;
};
const storeAgentIndicator = (type, inputs) => {
  const list = loadList('agentIndicators').filter((x) => !(x.type === type && JSON.stringify(x.inputs ?? {}) === JSON.stringify(inputs ?? {})));
  list.push({ type, inputs: inputs ?? {}, addedAt: Date.now() });
  const result = save('agentIndicators', list.slice(-AGENT_STORE_CAP));
  if (result?.ok === false) { showToast('Ajan indikatör kaydı saklanamadı', 'Depolama yazımı başarısız.'); return false; }
  return true;
};
const dropAgentIndicatorSpec = (type, currentInputs) => {
  const result = save('agentIndicators', loadList('agentIndicators').filter((x) => !(x.type === type && inputsMatchSpec(x.inputs, currentInputs))));
  if (result?.ok === false) { showToast('Ajan indikatör kaydı güncellenemedi', 'Depolama yazımı başarısız.'); return false; }
  return true;
};
const sourceOfHandle = (h) => (agentIndicators.has(h.id) || agentPineRuns.has(h.id) ? 'agent' : 'user');

/** Açılış süpürmesi: workspace kalıcılığı ajan native indikatörlerini geri yüklerse pasife çeker (listede rozetli dururlar). */
function sweepAgentPassive() {
  try {
    const specs = loadList('agentIndicators');
    if (!hasChart() || !specs.length) return;
    for (const sp of specs) {
      const hits = chart().indicators().filter((h) => h.nativeType === sp.type && inputsMatchSpec(sp.inputs, safeInputValues(h)));
      hits.forEach((h) => { agentIndicators.delete(h.id); h.remove(); });
    }
  } catch { /* süpürme kritik değil */ }
}

/** Görünür aralığı bar indeksi+zamanla okur (capture ile aynı hesap). */
function viewportOf() {
  try {
    if (!hasChart()) return null;
    const clean = cleanTail(bars()).bars;
    const vr = chart()?.getVisibleRange?.();
    const vis = vr && Number.isFinite(vr.from) && Number.isFinite(vr.to)
      ? clean.filter((b) => b.time >= vr.from && b.time <= vr.to) : [];
    if (!vis.length) return null;
    let min = Infinity, max = -Infinity;
    for (const b of vis) { if (b.low < min) min = b.low; if (b.high > max) max = b.high; }
    return {
      firstBarTime: vis[0].time, lastBarTime: vis.at(-1).time,
      firstBarIndex: clean.indexOf(vis[0]), lastBarIndex: clean.indexOf(vis.at(-1)),
      barsVisible: vis.length, minPrice: min, maxPrice: max, barIndexBase: 'phone',
    };
  } catch { return null; }
}

function replayStateOf() {
  try {
    const rp = chart()?.replay;
    if (!rp) return null;
    const st = rp.state ?? {};
    const clean = cleanTail(bars()).bars;
    let cursorBarIndex = null;
    if (st.cursorTime != null) {
      cursorBarIndex = clean.findIndex((b) => b.time === st.cursorTime);
      if (cursorBarIndex < 0) {
        let li = -1;
        for (let i = 0; i < clean.length; i++) { if (clean[i].time <= st.cursorTime) li = i; else break; }
        cursorBarIndex = li >= 0 ? li : null;
      }
    }
    const bnd = rp.bounds ?? null;
    return {
      active: Boolean(st.active), playing: Boolean(st.playing),
      cursorTime: st.cursorTime ?? null, cursorBarIndex,
      nextTime: st.nextTime ?? null, remaining: st.remaining ?? null,
      bounds: bnd ? { firstTime: bnd.first ?? null, lastTime: bnd.last ?? null } : null,
      barIndexBase: 'phone',
    };
  } catch { return null; }
}

async function applyViewportImpl(vp = {}) {
  if (!hasChart()) throw new Error('Grafik hazır değil.');
  const ch = chart();
  const bs = cleanTail(bars()).bars;
  if (!bs.length) throw new Error('Bar verisi yok.');
  if (vp.preset) {
    if (typeof ch.setVisibleRangePreset !== 'function') throw new Error('preset görünümü bu motorda desteklenmiyor.');
    ch.setVisibleRangePreset(vp.preset);
  } else {
    const span = barSpanMs(bs, tf());
    let from = null, to = null;
    if (vp.lastN != null) {
      const nn = Math.min(bs.length, Math.max(5, Math.round(Number(vp.lastN)) || 0));
      from = bs[bs.length - nn].time; to = bs.at(-1).time + span;
    } else if (vp.fromBar != null || vp.toBar != null) {
      const f = Math.max(0, Math.min(bs.length - 1, Math.round(Number(vp.fromBar ?? 0)) || 0));
      const t = Math.max(f, Math.min(bs.length - 1, Math.round(Number(vp.toBar ?? bs.length - 1)) || 0));
      from = bs[f].time; to = bs[t].time + span;
    } else if (vp.fromTime != null || vp.toTime != null) {
      const pf = (v) => (typeof v === 'number' ? v : Date.parse(v));
      from = vp.fromTime != null ? pf(vp.fromTime) : bs[0].time;
      to = vp.toTime != null ? pf(vp.toTime) : bs.at(-1).time + span;
    }
    if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to) || !(to > from)) {
      throw new Error('Geçerli görünüm aralığı verin: lastN, fromBar/toBar, fromTime/toTime veya preset.');
    }
    if (typeof ch.setVisibleRange !== 'function') throw new Error('setVisibleRange bu motorda desteklenmiyor.');
    ch.setVisibleRange({ from, to });
  }
  await sleep(150);
  return viewportOf();
}

const sanitizeVars = (vars) => {
  const out = {};
  if (!vars || typeof vars !== 'object') return out;
  for (const [k, v] of Object.entries(vars).slice(0, 50)) {
    if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
      out[k] = typeof v === 'number' ? r2(v) : (typeof v === 'string' ? v.slice(0, 200) : v);
    }
  }
  return out;
};

function summarizeStrategyRun(run, trades) {
  const st = run?.strategy ?? {};
  const closed = (trades ?? []).filter((t) => !t.open);
  const sumPos = closed.reduce((a, t) => a + Math.max(0, Number(t.pnl) || 0), 0);
  const sumNeg = Math.abs(closed.reduce((a, t) => a + Math.min(0, Number(t.pnl) || 0), 0));
  return {
    trades: closed.length,
    openTrades: (trades?.length ?? 0) - closed.length,
    wins: st.wins ?? closed.filter((t) => (Number(t.pnl) || 0) > 0).length,
    losses: st.losses ?? closed.filter((t) => (Number(t.pnl) || 0) < 0).length,
    even: st.even ?? 0,
    netPnl: st.netPnl != null ? r2(st.netPnl) : (closed.length ? r2(sumPos - sumNeg) : null),
    profitFactor: sumNeg > 0 ? r2(sumPos / sumNeg) : null,
    maxDrawdown: st.maxDrawdown != null ? r2(st.maxDrawdown) : null,
    initialCapital: st.initialCapital ?? null,
    equity: st.equity != null ? r2(st.equity) : null,
    position: st.position ?? 0,
    sampleTrades: closed.slice(0, 10).map((t) => ({
      side: t.side, qty: t.qty ?? null,
      entryTime: t.entry?.time ?? null, entryPrice: t.entry?.price != null ? r2(t.entry.price) : null,
      exitTime: t.exit?.time ?? null, exitPrice: t.exit?.price != null ? r2(t.exit.price) : null,
      pnl: t.pnl != null ? r2(t.pnl) : null,
    })),
  };
}

/** Ajan Pine koşumu çekirdeği: runScript ile koşar, kaynak=agent kaydeder, pasif depoya yazar. */
async function execAgentPine(code) {
  await ensureChart();
  await ready({ needChart: true });
  if (typeof chart()?.runScript !== 'function') return { ok: false, code: 'pine_failed', error: 'runScript bu grafik motorunda desteklenmiyor.' };
  // Pine koşumu grafik motorunun kendi yaşam döngüsünde tamamlanır; yapay
  // 30 saniye yarışması uzun koşumları hatalı başarısız sayıyordu.
  const r = await chart().runScript(code, { language: 'pine' });
  if (!r?.ok || !r.run) {
    return { ok: false, code: 'pine_failed', error: String(r?.error?.message ?? r?.error ?? 'Pine koşumu başarısız.').slice(0, 500) };
  }
  const run = r.run;
  agentPineRuns.set(run.id, { run, title: run.title, kind: run.kind, code });
  storeAgentPine(code, run.title, run.kind);
  return { ok: true, run };
}

const hasChart = () => Boolean(ws?.chart);
const chart = () => ws?.chart ?? null;
const rawSymbol = () => chart()?.market?.symbol ?? activeAssetId;
const assetId = () => {
  if (!hasChart()) return activeAssetId;
  const canonical = canonicalAssetId(rawSymbol());
  return findAsset(canonical)?.id ?? canonical;
};
const asset = () => findAsset(assetId());
const ticker = () => asset()?.code ?? assetId().replace(/^.*:/, '');
const tf = () => (hasChart() ? (normTf(chart().market.timeframe) ?? 'D') : activeTf);
// v7.5.0 (S6) — çizimler zaman dilimine özeldir: aynı sembolde her TF kendi çizim kümesini taşır.
// Böylece 15dk'da çizilen destek/direnç günlük grafikte "doğrulanmış" sayılmaz; her TF kendinde kalır.
const legacyStoreKey = () => storageKeyOf(assetId());
// Mantıksal transaction/proposal kapsamı her zaman canonical asset id kullanır
// (BIST:THYAO#D). localStorage ise eski THYAO#D / FX_USDTRY#D anahtarlarını
// korur; böylece AI/MCP kapsamı ile saklama anahtarı birbirine karışmaz.
const storeKey = () => canonicalScopeKey('', { symbol: assetId(), timeframe: tf() });
const canonicalScope = (scope) => canonicalScopeKey(scope, { symbol: assetId(), timeframe: tf() });
const storageScopeKey = (scope = storeKey()) => toStorageScopeKey(scope);
let loadedScope = null;
const getCursor = () => {
  if (!hasChart()) return null;
  if (!cursor) cursor = new DrawCursor(chart, $('chart'), { calm });
  return cursor;
};

/**
 * Verilen kapsamın (sembol#TF) çizimlerini yükler. Önce mevcut kapsamın çizimlerini kaydeder;
 * böylece TF değişiminde bir TF'nin çizimleri diğerine yazılmaz.
 */
function restoreScope(scope, { migrateFrom = null } = {}) {
  if (!hasChart()) return;
  const nextScope = canonicalScope(scope);
  const nextStorageScope = storageScopeKey(nextScope);
  // market:changed zaten yeni kapsamdayken önceki kapsamın store'unu YENİ grafiğin
  // içeriğiyle kaydetmek, eski TF'nin çizimlerini bozardı. Önceki state her drawing
  // olayında keep ile zaten korunur; burada yalnızca aktif kapsamın eşitliğini kontrol ederiz.
  if (loadedScope && loadedScope !== nextScope && loadedScope === storeKey()) {
    const previousStorageScope = storageScopeKey(loadedScope);
    try {
      save(`draw.${previousStorageScope}`, chart().drawings.toJSON());
      save(`auto.${previousStorageScope}`, auto?.owned ?? {});
      save(`drawmeta.${previousStorageScope}`, drawingMetadata ?? {});
    } catch { /* yoksay */ }
  }
  loadedScope = nextScope;
  auto = new AutoDraw(chart, load(`auto.${nextStorageScope}`, {}));
  const storedMetadata = load(`drawmeta.${nextStorageScope}`, {});
  drawingMetadata = storedMetadata && typeof storedMetadata === 'object' && !Array.isArray(storedMetadata) ? storedMetadata : {};
  let saved = load(`draw.${nextStorageScope}`, null);
  if (!saved && migrateFrom) {
    // Eski sürüm çizimleri sembol bazlıydı: aktif TF'ye bir kez taşınır, sonra TF'ler ayrı kalır.
    saved = load(`draw.${migrateFrom}`, null);
    if (saved) save(`draw.${nextStorageScope}`, saved);
  }
  const previousDepth = drawingPersistenceDepth;
  drawingPersistenceDepth += 1; // fromJSON/clear event'leri bu yüklemeyi keep'e çevirmez.
  try {
    if (saved) chart().drawings.fromJSON(saved);
    else if (typeof chart().drawings.clear === 'function') chart().drawings.clear();
  } catch { /* bozuk kayıt: sessizce boş başla */ }
  finally { drawingPersistenceDepth = previousDepth; }
}

/** A3 · mbar kayıt rozeti: ● kaydedildi / ○ bekliyor / ! kaydedilemedi. */
let saveStateTimer = null;
function paintSaveState(state = {}) {
  const node = $('save-state');
  if (!node) return;
  const dirty = Boolean(state.dirty);
  const failed = Number(state.consecutiveFailures) > 0;
  const st = failed ? 'failed' : dirty ? 'pending' : 'saved';
  node.dataset.state = st;
  const at = state.lastSavedAt ? new Date(state.lastSavedAt) : null;
  const hhmm = at ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
  node.textContent = failed ? 'kaydedilemedi' : dirty ? 'kaydediliyor…' : (hhmm ? `kaydetti ${hhmm}` : 'kaydedildi');
  node.title = failed
    ? 'Çizimler yerel depolamaya yazılamıyor (depolama dolu olabilir). Eski çizimleri silin veya bulut yedeğini kullanın.'
    : dirty
      ? 'Yazım bekliyor — kapsam/transaction nedeniyle ertelendi, otomatik yeniden denenecek.'
      : `Çizimler bu cihazda saklandı${hhmm ? ` · son kayıt ${hhmm}` : ''}`;
  if (st === 'saved') {
    clearTimeout(saveStateTimer);
    saveStateTimer = setTimeout(() => { const n = $('save-state'); if (n && n.dataset.state === 'saved') n.textContent = 'kaydedildi'; }, 8_000);
    saveStateTimer?.unref?.();
  }
}

/**
 * Aktif kapsamın çizimlerini yerel depolamaya yazar.
 * DENETİM 2027-01-01 (A3): eskiden `keep()` bekçiye takılınca hiçbir şey yapmadan
 * çıkıyordu — o pencerede gelen çizim olayı BİR DAHA DENENMİYORDU (kullanıcı çizimi
 * ekranda görür, kaydı yoktur). Artık bekçi sebebiyle yazılamayan kayıt "kirli"
 * sayılır ve autosave zamanlayıcısı koşul sağlanınca yeniden dener.
 * Dönen: { written, skip?, ok?, reason? }
 */
const collectDrawingState = () => {
  // Transaction/preview sırasında Vela event'leri kalıcı state yazamaz. Commit/rollback
  // yalnızca DrawingTransactionManager.persist callback'ini çağırır.
  if (!hasChart() || !auto) return { ok: false, skip: 'chart' };
  if (drawingPersistenceDepth > 0) return { ok: false, skip: 'depth' };
  if (assetId() !== currentChartAsset) return { ok: false, skip: 'asset' };
  if (loadedScope !== storeKey()) return { ok: false, skip: 'scope' };
  return {
    ok: true,
    payload: {
      scope: storageScopeKey(),
      drawings: chart().drawings.toJSON(),
      owned: auto.owned,
      metadata: drawingMetadata ?? {},
    },
  };
};

const writeDrawingState = ({ scope, drawings, owned, metadata } = {}) => {
  // Üç kayıt tek denemede yazılır. Birinci kayıt başarılı, ikinci kota nedeniyle
  // başarısız olursa autosave "kaydettim" demeyip önceki ham kayıtları geri
  // yüklemeyi dener; geri alma da başarısızsa sonuç açıkça incomplete taşır.
  const result = writeStorageBatch([
    [`draw.${scope}`, drawings],
    [`auto.${scope}`, owned],
    [`drawmeta.${scope}`, metadata ?? {}],
  ]);
  return result.ok
    ? { ok: true, written: true, scope }
    : {
      ok: false, written: false, reason: result.reason,
      key: result.key ?? null, rollbackIncomplete: Boolean(result.rollbackIncomplete),
      error: result.error ?? null,
    };
};

/** Hemen yaz: bekçi takılırsa { written:false, skip } döner (kirli kalır). */
const persistDrawings = () => {
  const taken = collectDrawingState();
  if (!taken.ok) return { written: false, skip: taken.skip };
  const r = writeDrawingState(taken.payload);
  return { ...r, written: Boolean(r.ok) };
};

// A3: kayıt sürekliliği. Kirli kalan yazım periyodik olarak + sayfa gizlenirken /
// kapanırken (Android WebView öldürülmeden önce) yeniden denenir.
const drawingAutosave = createAutoSave({
  now: () => Date.now(),
  collect: collectDrawingState,
  write: writeDrawingState,
  intervalMs: 15_000,
  debounceMs: 500,
  maxWaitMs: 3_000,
  onStatus: (state) => paintSaveState(state),
  onError: ({ reason }) => {
    // A1 depolama dinleyicisi zaten toast basıyor; burada yalnız log + rozet.
    if (reason === 'quota') console.warn('çizimler kaydedilemedi: depolama kotası dolu');
  },
  logger: (where, error) => console.warn('autosave', where, error),
});

const keep = () => {
  const r = persistDrawings();
  if (r.written) drawingAutosave.settle({ origin: 'event' });
  else drawingAutosave.mark();
  return r;
};

// ---------- Ortak drawing runtime (snapshot → apply → verify → commit/rollback) ----------
const DRAWING_METHODS = new Set(['draw_layer', 'draw_custom_sketch', 'clear_drawings', 'delete_drawings', 'undo_drawing']);
const DRAWING_ACTION_TYPES = new Set(['draw', 'sketch', 'erase', 'clear', 'level', 'style', 'visibility', 'lock', 'zorder', 'reorder', 'group', 'ungroup', 'delete']);
const isDrawingOperation = (operation = {}) => {
  const method = String(operation.method ?? '').toLowerCase();
  const type = String(operation.type ?? operation.kind ?? '').toLowerCase();
  return DRAWING_METHODS.has(method) || DRAWING_ACTION_TYPES.has(type);
};

function operationScopeKey(operation = {}) {
  if (operation.scopeKey) return canonicalScope(operation.scopeKey);
  const params = operation.params ?? operation;
  const symbol = operation.symbol ?? params.symbol ?? params.assetId ?? params.ticker ?? null;
  const timeframe = operation.timeframe ?? params.timeframe ?? params.tf ?? null;
  if (!symbol && !timeframe) return null;
  return canonicalScopeKey('', { symbol: symbol ?? assetId(), timeframe: timeframe ?? tf() });
}

function operationCreatesIndicator(operation = {}) {
  const type = String(operation.type ?? '').toLowerCase();
  const method = String(operation.method ?? '').toLowerCase();
  const action = String(operation.params?.action ?? operation.action ?? '').toLowerCase();
  return type === 'indicator' || type === 'pine' || method === 'run_pine'
    || (method === 'manage_indicators' && action === 'add');
}

function assertAppOperationAllowed(operation = {}, { source = 'manual', proposalId = null } = {}) {
  if (source === 'manual') return true;
  const type = String(operation.type ?? '').toLowerCase();
  const method = String(operation.method ?? '').toLowerCase();
  const params = operation.params ?? operation;
  const action = String(params.action ?? '').toLowerCase();
  let targets = [];
  if (type === 'remove_indicator') {
    const id = String(operation.id ?? params.id ?? '');
    targets = safeListIndicators(chart()).filter((handle) => handle.nativeType === id || handle.type === id);
  } else if (method === 'manage_indicators' && ['remove', 'set_visible', 'set_inputs'].includes(action)) {
    const all = safeListIndicators(chart());
    targets = params.indicatorId
      ? all.filter((handle) => String(handle.id) === String(params.indicatorId))
      : params.type ? all.filter((handle) => handle.nativeType === params.type || handle.type === params.type) : [];
  }
  for (const handle of targets) {
    const metadata = agentIndicators.get(handle.id) ?? agentPineRuns.get(handle.id) ?? null;
    const owner = String(metadata?.owner ?? (metadata ? 'agent' : 'user')).toLowerCase();
    if (!['ai', 'assistant', 'mcp', 'agent'].includes(owner)) {
      throw Object.assign(new Error('Bu indikatör kullanıcıya ait; AI/MCP değiştiremez.'), { code: 'forbidden_source' });
    }
    if (!proposalId || metadata?.proposalId !== proposalId) {
      throw Object.assign(new Error('İndikatör farklı bir proposal’a veya onaylanmamış kayda ait; AI/MCP değiştiremez.'), { code: 'proposal_mismatch' });
    }
  }
  return true;
}

// Drawing-dışı kalıcı işlemler için de aynı transaction manager'ın snapshot /
// restore / persist kapısını kullanan app-state adapter'ı.
const appClone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const APP_PERSISTENT_KEYS = ['alerts', 'watch', 'recent', 'pine', 'agentIndicators', 'agentPine'];
const appMapEntries = (map) => [...(map?.entries?.() ?? [])]
  .sort(([left], [right]) => String(left).localeCompare(String(right)));
const appIndicatorRows = () => hasChart() ? safeListIndicators(chart()).map((handle) => {
  const pine = agentPineRuns.get(handle.id) ?? (scripts.has(handle.id) ? { code: scripts.get(handle.id) } : null);
  const isPine = Boolean(pine || handle.source || handle.language);
  return {
    id: String(handle.id),
    type: handle.nativeType ?? handle.type ?? null,
    title: handle.title ?? null,
    inputs: appClone(safeInputValues(handle)),
    visible: handle.visible !== false,
    source: sourceOfHandle(handle),
    kind: isPine ? 'pine' : 'native',
    code: pine?.code ?? handle.source ?? null,
  };
}) : [];
const appJournalValue = (transactionId, key, fallback) => {
  const journal = writeJournals.get(transactionId);
  if (journal?.has(key)) return appClone(journal.get(key));
  return appClone(load(key, fallback));
};

function captureAppMutationState(scopeKey) {
  const indicatorRows = appIndicatorRows();
  // Parse edilmiş değerler doğrulama için yeterli değil; rollback, eski JSON
  // metnini ve "kayıt yok" durumunu da korumalı. Böylece legacy biçim veya
  // bozuk kayıt, transaction sırasında sessizce normalize edilmez.
  const storageSnapshot = captureStorage(APP_PERSISTENT_KEYS);
  return {
    scopeKey,
    kind: 'app',
    state: {
      alerts: appClone(alerts),
      watch: [...watch],
      recent: [...recent],
      scripts: new Map([...scripts.entries()]),
      agentIndicators: new Map([...agentIndicators.entries()].map(([id, value]) => [id, appClone(value)])),
      // run nesnesi referansı rollback'in in-memory compensating restore'ı için
      // korunur; persistent alanlar JSON-safe kopyalanır.
      agentPineRuns: new Map([...agentPineRuns.entries()]),
      indicators: indicatorRows,
      persistent: {
        alerts: appClone(load('alerts', [])),
        watch: appClone(load('watch', [])),
        recent: appClone(load('recent', [])),
        pine: appClone(load('pine', [])),
        agentIndicators: appClone(load('agentIndicators', [])),
        agentPine: appClone(load('agentPine', [])),
      },
      storageSnapshot,
    },
  };
}

function restoreAppScalarState(state, { idMap = new Map(), preservePineRuns = false, restorePersistence = false } = {}) {
  const mappedId = (id) => idMap.get(String(id)) ?? String(id);
  alerts = appClone(state.alerts ?? []);
  watch = [...(state.watch ?? [])];
  recent = [...(state.recent ?? [])];
  scripts.clear();
  for (const [id, code] of state.scripts ?? []) scripts.set(mappedId(id), code);
  agentIndicators.clear();
  for (const [id, value] of state.agentIndicators ?? []) agentIndicators.set(mappedId(id), appClone(value));
  const livePineRuns = new Map(agentPineRuns.entries());
  const liveIndicatorIds = new Set(safeListIndicators(chart()).map((handle) => String(handle.id)));
  agentPineRuns.clear();
  for (const [id, value] of state.agentPineRuns ?? []) {
    const nextId = mappedId(id);
    const liveEntry = livePineRuns.get(nextId);
    agentPineRuns.set(nextId, preservePineRuns ? {
      ...value,
      run: liveIndicatorIds.has(nextId) ? (liveEntry?.run ?? value.run ?? null) : null,
    } : value);
  }
  // Kalıcı depo ancak commit persistence denemesi yapıldıysa geri alınır.
  // Normal bir apply hatasında hiç yazılmadığı için snapshot'a dokunmak gereksiz
  // bir depolama hatası üretmez.
  if (restorePersistence) {
    let result;
    if (state.storageSnapshot && !state.storageSnapshot.ok) {
      throw Object.assign(new Error('Rollback için önceki ham depolama snapshot’ı alınamadı.'), {
        code: 'storage_snapshot_unavailable', reason: state.storageSnapshot.reason,
      });
    }
    if (state.storageSnapshot?.ok) {
      result = restoreStorageSnapshot(state.storageSnapshot);
    } else {
      // Eski snapshot biçimleri için güvenli fallback: tüm değerler tek batch'te
      // yazılır ve başarısızlık sonucu rollback_incomplete olarak yükseltilir.
      const persistent = state.persistent ?? {};
      result = writeStorageBatch(APP_PERSISTENT_KEYS.map((key) => [key,
        key === 'alerts' ? appClone(persistent.alerts ?? alerts)
          : key === 'watch' ? appClone(persistent.watch ?? watch)
            : key === 'recent' ? appClone(persistent.recent ?? recent)
              : key === 'pine' ? appClone(persistent.pine ?? [...scripts.values()])
                : key === 'agentIndicators' ? appClone(persistent.agentIndicators ?? [...agentIndicators.values()])
                  : appClone(persistent.agentPine ?? [])]));
    }
    if (!result.ok) throw storageFailureError(result, 'Uygulama rollback’inde kalıcı state geri alınamadı.');
  }
  syncAlarmBadge();
}

async function restoreAppMutationState(scopeKey, snapshot, context = {}) {
  const state = snapshot?.state;
  if (!state) return;
  const targetScope = snapshot.scopeKey ?? scopeKey;
  if ((loadedScope ?? storeKey()) !== targetScope) {
    // Kapsam değişmişse hedef grafiğe kör fromJSON/indicator restore yapılmaz.
    // Adapter scope restoration'ı desteklemediği sürece açık hata verir.
    throw Object.assign(new Error('Uygulama rollback’i sırasında grafik kapsamı değişti; history-safe restore doğrulanamadı.'), { code: 'rollback_scope_unsafe' });
  }
  const chartInstance = chart();
  if (!chartInstance) {
    if ((state.indicators?.length ?? 0) > 0 || (state.agentPineRuns?.size ?? 0) > 0) {
      throw Object.assign(new Error('Uygulama rollback’i için grafik hazır değil.'), { code: 'chart_not_ready' });
    }
    restoreAppScalarState(state, { restorePersistence: Boolean(context.persistenceAttempted) });
    return;
  }
  const restoreErrors = [];
  const recordError = (error, message) => restoreErrors.push({ message, error: error?.message ?? String(error) });
  const idMap = new Map();
  const beforeRows = new Map((state.indicators ?? []).map((row) => [String(row.id), row]));
  const createdIndicatorIds = context.createdIndicatorIds ?? new Set();
  const deletedIndicatorIds = context.deletedIndicatorIds ?? new Set();
  const modifiedIndicatorIds = context.modifiedIndicatorIds ?? new Set();
  // Yalnız transaction'ın oluşturduğunu kanıtladığı handle'ları kaldır. Başka
  // bir kullanıcı/event kaynaklı yeni handle sessizce silinmez; rollback açık
  // şekilde başarısız olur.
  for (const handle of safeListIndicators(chartInstance)) {
    const id = String(handle.id);
    if (beforeRows.has(id)) continue;
    if (!createdIndicatorIds.has(id)) {
      recordError(new Error('beklenmeyen indikatör'), `Rollback sırasında transaction dışı indikatör bulundu: ${id}`);
      continue;
    }
    try { handle.remove?.(); } catch (error) { recordError(error, `Yeni indikatör kaldırılamadı: ${id}`); }
  }
  for (const row of state.indicators ?? []) {
    const oldId = String(row.id);
    let handle = safeListIndicators(chartInstance).find((item) => String(item.id) === oldId) ?? null;
    const mayRecreate = !handle && deletedIndicatorIds.has(oldId) && row.source === 'agent';
    if (!handle && !mayRecreate) {
      recordError(new Error('handle bulunamadı'), `Önceki indikatör/Pine nesnesi güvenli biçimde geri yüklenemedi: ${oldId}`);
      continue;
    }
    if (handle && deletedIndicatorIds.has(oldId) && !createdIndicatorIds.has(oldId)) {
      recordError(new Error('aynı kimlikle yeni handle'), `Önceki indikatörün kimliği transaction sırasında değişti: ${oldId}`);
      continue;
    }
    if (!handle && row.kind === 'pine' && row.code && typeof chartInstance.runScript === 'function') {
      try {
        const result = await chartInstance.runScript(row.code, { language: 'pine' });
        const runId = result?.run?.id;
        if (result?.ok && runId) {
          idMap.set(oldId, String(runId));
          handle = safeListIndicators(chartInstance).find((item) => String(item.id) === String(runId)) ?? null;
        }
      } catch (error) { recordError(error, `Önceki Pine scripti yeniden çalıştırılamadı: ${oldId}`); }
    } else if (!handle && row.type && typeof chartInstance.addNativeIndicator === 'function') {
      try {
        handle = chartInstance.addNativeIndicator(row.type, { inputs: row.inputs ?? {} }) ?? null;
        if (handle) idMap.set(oldId, String(handle.id));
      } catch (error) { recordError(error, `Önceki native indikatör geri yüklenemedi: ${oldId}`); }
    }
    if (handle) {
      const inputsDiffer = row.inputs && stableStringify(safeInputValues(handle)) !== stableStringify(row.inputs);
      const visibilityDiffers = typeof row.visible === 'boolean' && handle.visible !== row.visible;
      if (!modifiedIndicatorIds.has(oldId) && !mayRecreate && (inputsDiffer || visibilityDiffers)) {
        recordError(new Error('transaction dışı input/visibility değişimi'), `Transaction dışı indikatör değişimi bulundu: ${oldId}`);
      } else {
        try {
          if (inputsDiffer && typeof handle.setInputs === 'function') handle.setInputs(row.inputs);
        } catch (error) { recordError(error, `İndikatör input'ları geri yüklenemedi: ${oldId}`); }
        try {
          if (visibilityDiffers && typeof handle.setVisible === 'function') handle.setVisible(row.visible);
        } catch (error) { recordError(error, `İndikatör görünürlüğü geri yüklenemedi: ${oldId}`); }
      }
    } else if (row.kind === 'pine' || row.type) {
      recordError(new Error('handle bulunamadı'), `Önceki indikatör/Pine nesnesi geri yüklenemedi: ${oldId}`);
    }
  }

  restoreAppScalarState(state, {
    idMap, preservePineRuns: true, restorePersistence: Boolean(context.persistenceAttempted),
  });
  const expectedRestoredRows = (state.indicators ?? []).map((row) => ({ ...row, id: idMap.get(String(row.id)) ?? String(row.id) }));
  const expectedRestoredById = new Map(expectedRestoredRows.map((row) => [String(row.id), row]));
  const restoredRows = appIndicatorRows();
  const restoredById = new Map(restoredRows.map((row) => [String(row.id), row]));
  const comparable = (row) => ({
    id: String(row.id), type: row.type ?? null, inputs: row.inputs ?? {},
    visible: row.visible !== false, kind: row.kind ?? 'native', code: row.code ?? null, source: row.source ?? 'user',
  });
  for (const row of expectedRestoredRows) {
    const actual = restoredById.get(String(row.id));
    if (!actual || stableStringify(comparable(actual)) !== stableStringify(comparable(row))) {
      recordError(new Error('rollback state mismatch'), `Rollback sonrası indikatör state'i eşleşmiyor: ${row.id}`);
    }
  }
  for (const row of restoredRows) {
    if (!expectedRestoredById.has(String(row.id))) {
      recordError(new Error('rollback extra indicator'), `Rollback sonrası beklenmeyen indikatör kaldı: ${row.id}`);
    }
  }
  // Rollback sonrası kullanıcıyı snapshot kapsamında tutar; hata anındaki
  // yanlış kapsam geri uygulanmaz.
  appReturnScopeAfterPersist = null;
  if (restoreErrors.length) {
    throw Object.assign(new Error(`Uygulama rollback’i kısmen tamamlandı: ${restoreErrors[0].message}`), {
      code: 'rollback_incomplete', restoreErrors,
    });
  }
}

function persistAppMutationState(scopeKey, payload) {
  if ((loadedScope ?? storeKey()) !== scopeKey) throw Object.assign(new Error('Uygulama persistence kapsamı değişti.'), { code: 'scope_mismatch' });
  const context = payload.context ?? {};
  if (payload.rolledBack) {
    discardWriteJournal(context.transactionId);
    const returnScope = appReturnScopeAfterPersist;
    appReturnScopeAfterPersist = null;
    if (returnScope && storeKey() === scopeKey) return activateDrawingScope(returnScope);
    return undefined;
  }
  // Handler'ların transaction sırasında çağırdığı save()'ler journal'dadır;
  // yalnızca doğrulama sonrası bu journal tek batch olarak kalıcı hale gelir.
  // Başarısızlık sonucu yutulmaz; manager rollback yoluna girer.
  const entries = appPersistenceEntries(context.transactionId);
  if (entries.length) context.persistenceAttempted = true;
  const result = writeStorageBatch(entries);
  if (!result.ok) throw storageFailureError(result, 'Uygulama state’i yerel depolamaya yazılamadı.');
  discardWriteJournal(context.transactionId);
  const returnScope = appReturnScopeAfterPersist;
  appReturnScopeAfterPersist = null;
  if (returnScope && storeKey() === scopeKey) return activateDrawingScope(returnScope);
  return undefined;
}

function verifyAppMutationState(context, report) {
  const fail = (error, extra = {}) => ({ ...report, ok: false, verified: false, error, ...extra });
  if (!report || report.ok === false) return fail(report?.error ?? 'Uygulama işlemi doğrulanamadı.');
  const state = context.snapshot?.state ?? context.snapshot?.appState;
  if (!state) return fail('Uygulama snapshot’ı bulunamadı.');
  const expected = report.appState;
  if (!expected) return fail('Uygulama sonrası state doğrulaması için snapshot gerekli.');
  const same = (left, right) => stableStringify(left) === stableStringify(right);
  const current = {
    alerts: appClone(alerts),
    watch: [...watch],
    recent: [...recent],
    scripts: appMapEntries(scripts),
    agentIndicators: appMapEntries(agentIndicators).map(([id, value]) => [id, appClone(value)]),
    agentPineRuns: appMapEntries(agentPineRuns).map(([id, value]) => [id, {
      title: value?.title ?? null, kind: value?.kind ?? null, code: value?.code ?? null,
    }]),
    indicators: appIndicatorRows(),
  };
  for (const key of ['alerts', 'watch', 'recent', 'scripts', 'agentIndicators', 'agentPineRuns', 'indicators']) {
    if (!same(current[key], expected[key])) {
      return fail(`Uygulama state doğrulaması başarısız: ${key}`, { field: key });
    }
  }
  // Commit öncesinde localStorage henüz journal'dan flush edilmedi. Journal ve
  // kalıcı depoyu ayrı ayrı karşılaştır; handler'ın doğrudan yazdığı veya
  // başka bir olayla değişen kayıt sessizce kabul edilmez.
  for (const [key, expectedValue] of Object.entries(expected.persistent ?? {})) {
    const actual = appJournalValue(context.transactionId, key, []);
    if (!same(actual, expectedValue)) return fail(`Uygulama persistence journal doğrulaması başarısız: ${key}`, { field: key });
  }
  const partial = Boolean(report.partial || report.results?.some((item) => item?.partial
    || (item?.verified === false && Number(item?.rendered ?? 0) > 0)));
  return { ...report, ok: true, verified: !partial, partial };
}

let appReturnScopeAfterPersist = null;

async function activateDrawingScope(scopeKey) {
  const canonical = canonicalScope(scopeKey);
  const index = canonical.lastIndexOf('#');
  if (index < 1) throw Object.assign(new Error('Geçersiz grafik kapsamı.'), { code: 'scope_invalid' });
  const symbol = canonical.slice(0, index);
  const timeframe = canonical.slice(index + 1);
  if (!findAsset(symbol)) throw Object.assign(new Error('Rollback kapsamındaki varlık bulunamadı.'), { code: 'asset_not_found' });
  await ensureSymbolAndTf(symbol, timeframe);
  if (loadedScope !== canonical) restoreScope(canonical);
}

function ensureDrawingRuntime() {
  if (drawingTransaction) return drawingTransaction;
  drawingAdapter = new VelaDrawingAdapter({
    getChart: () => chart(),
    getAuto: () => auto,
    getScopeKey: () => storeKey(),
    getMetadata: () => drawingMetadata,
    setMetadata: (value) => { drawingMetadata = value && typeof value === 'object' ? value : {}; },
    activateScope: activateDrawingScope,
    onPersist: ({ scopeKey, document, owned, metadata }) => {
      if (canonicalScope(storeKey()) !== canonicalScope(scopeKey)) throw Object.assign(new Error('Persistence kapsamı değişti.'), { code: 'scope_mismatch' });
      // Transaction event gate'i kapalıyken tek yetkili yazma budur.
      // Mantıksal scope canonical; fiziksel kayıt anahtarı eski biçimini korur.
      const storageScope = storageScopeKey(scopeKey);
      const result = writeStorageBatch([
        [`draw.${storageScope}`, document],
        [`auto.${storageScope}`, owned],
        [`drawmeta.${storageScope}`, metadata],
      ]);
      // A3: transaction yazdıysa kirli sayma; yazamadıysa autosave devralır.
      // Hata sonuçunu yutmak yerine transaction'a yükseltiyoruz; böylece commit
      // başarısız yazım sonrası yanlışlıkla applied raporlanmaz.
      if (!result.ok) {
        drawingAutosave.mark();
        throw storageFailureError(result, 'Çizim kayıtları yerel depolamaya yazılamadı.');
      }
      drawingAutosave.settle({ origin: 'transaction' });
    },
  });
  drawingPreview = new DrawingPreview({
    show: (specs, options) => drawingAdapter.preview(specs, options),
    hide: () => drawingAdapter.clearPreview(),
  });
  drawingTransaction = new DrawingTransactionManager({
    capture: (scopeKey, { snapshotType = 'drawing' } = {}) => {
      if (snapshotType === 'app') return captureAppMutationState(scopeKey);
      const drawing = drawingAdapter.capture(scopeKey);
      if (snapshotType === 'combined') {
        return { ...drawing, kind: 'combined', appState: captureAppMutationState(scopeKey).state };
      }
      return drawing;
    },
    restore: async (scopeKey, snapshot, context) => {
      if (snapshot?.kind === 'app') return restoreAppMutationState(scopeKey, snapshot, context);
      if (snapshot?.kind === 'combined') {
        await drawingAdapter.restore(scopeKey, snapshot, context);
        return restoreAppMutationState(scopeKey, { scopeKey, state: snapshot.appState }, context);
      }
      return drawingAdapter.restore(scopeKey, snapshot, context);
    },
    persist: async (scopeKey, payload, context) => {
      if (payload.snapshot?.kind === 'app') return persistAppMutationState(scopeKey, payload);
      if (payload.snapshot?.kind === 'combined') {
        if (payload.rolledBack) discardWriteJournal(payload.context.transactionId);
        await drawingAdapter.persist(scopeKey, payload, context);
        if (!payload.rolledBack) return persistAppMutationState(scopeKey, { ...payload, rolledBack: false });
        return persistAppMutationState(scopeKey, { ...payload, rolledBack: true });
      }
      discardWriteJournal(payload.context.transactionId);
      return drawingAdapter.persist(scopeKey, payload, context);
    },
    verify: async (context, report) => {
      if (context.snapshotType === 'app') return verifyAppMutationState(context, report);
      if (context.snapshotType === 'combined') {
        const drawing = await drawingAdapter.verify(context, report);
        const app = verifyAppMutationState(context, report);
        if (drawing?.ok === false || app?.ok === false) {
          return { ...report, ok: false, verified: false, error: drawing?.error || app?.error || 'Karma transaction doğrulanamadı.' };
        }
        return { ...report, ok: true, verified: drawing?.verified !== false && app?.verified !== false, partial: Boolean(drawing?.partial || app?.partial || report?.partial) };
      }
      return drawingAdapter.verify(context, report);
    },
    getScope: () => storeKey(),
    // App snapshot'ında Map/run referansları korunur; drawing snapshot'ı
    // adapter zaten derin kopyalanmış nesne döndürür.
    snapshotClone: (value) => value,
    onPersistenceChange: (enabled, info = {}) => {
      drawingPersistenceDepth = Math.max(0, drawingPersistenceDepth + (enabled ? -1 : 1));
      if (!enabled && info.transactionId) writeTransactionByScope.set(info.scopeKey, info.transactionId);
      if (enabled && info.transactionId) {
        writeTransactionByScope.delete(info.scopeKey);
        if (writeJournals.has(info.transactionId)) discardWriteJournal(info.transactionId);
      }
    },
  });
  return drawingTransaction;
}

async function prepareDrawingScope(operation = {}) {
  const params = operation.params ?? operation;
  const rawSymbol = operation.symbol ?? params.symbol ?? params.assetId ?? params.ticker ?? null;
  const symbol = rawSymbol ? canonicalAssetId(rawSymbol) : null;
  const timeframe = operation.timeframe ?? params.timeframe ?? params.tf ?? null;
  if (symbol && !findAsset(symbol)) {
    throw Object.assign(new Error('Hedef varlık borsam varlık listesinde bulunamadı; işlem yapılmadı.'), { code: 'asset_not_found' });
  }
  if (timeframe && !Object.hasOwn(TF, normTf(timeframe))) {
    throw Object.assign(new Error('Hedef zaman dilimi desteklenmiyor; işlem yapılmadı.'), { code: 'timeframe_unsupported' });
  }
  if (symbol || timeframe || !hasChart()) {
    await ensureSymbolAndTf(symbol ?? assetId(), timeframe ?? tf());
  } else {
    await ensureChart(assetId());
    await ready({ needChart: true });
  }
  return storeKey();
}

function unwrapDrawingExecution(transaction) {
  const results = transaction?.report?.results ?? [];
  if (results.length === 1) return results[0];
  return { ok: true, results };
}

async function executeDrawingOperations(operations, { proposal = null, source = 'manual', signal = null, call, snapshotType = 'drawing' } = {}) {
  const list = Array.isArray(operations) ? operations : [operations];
  if (!list.length) throw Object.assign(new Error('Transaction için işlem gerekli.'), { code: 'empty_operations' });
  if (typeof call !== 'function') throw Object.assign(new Error('Transaction apply executor gerekli.'), { code: 'apply_required' });
  const manager = ensureDrawingRuntime();
  let targetScope;
  let requestScope;
  let returnScopeKey = null;
  let activateScope = null;
  let scopeTransition = false;
  const operationScopes = [...new Set(list.map(operationScopeKey).filter(Boolean))];
  if (operationScopes.length > 1) {
    throw Object.assign(new Error('Tek transaction’da farklı hedef kapsamlar birleştirilemez.'), { code: 'mixed_scope' });
  }
  const currentScope = canonicalScope(loadedScope ?? storeKey());
  const proposalTargetScope = source !== 'manual' && proposal?.scopeKey
    ? canonicalScope(proposal.scopeKey) : null;
  const scopeChangeError = () => Object.assign(new Error('Farklı symbol/TF kapsamına geçiş bu transaction’da desteklenmiyor; önce grafiği hedef kapsama manuel olarak alıp tekrar deneyin.'), { code: 'scope_change_transaction_required' });
  if (source === 'manual' && operationScopes.some((scope) => scope !== currentScope)) throw scopeChangeError();
  if (source !== 'manual' && !proposal && operationScopes.some((scope) => scope !== currentScope)) throw scopeChangeError();
  if (proposalTargetScope && operationScopes.some((scope) => scope !== proposalTargetScope)) {
    throw Object.assign(new Error('Onaylanan işlem kapsamı proposal hedef kapsamıyla eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  const operationNeedsChart = list.some((operation) => (
    isDrawingOperation(operation) || operationCreatesIndicator(operation)
    || ['symbol', 'asset', 'timeframe'].includes(String(operation.type ?? '').toLowerCase())
  ));
  if (source !== 'manual' && proposal) {
    // Proposal'ın hedef scope'u request scope'undan farklı olabilir. Bu
    // açık onaylanmış hedefi reddetmek yerine, hash/scope denetimlerinden
    // sonra hedef grafiğe geçişi transaction'ın rollback sınırına al.
    targetScope = canonicalScope(proposalTargetScope ?? operationScopes[0] ?? currentScope);
    requestScope = canonicalScope(proposal.requestScopeKey ?? currentScope);
    requireCurrentTransactionScope(proposal, currentScope, targetScope, requestScope);
    if (currentScope !== targetScope) {
      // Drawing içeren çapraz kapsam isteğinde yalnız drawing snapshot'ı
      // global app state'i kapsamaz; combined snapshot kullan.
      if (snapshotType === 'drawing' && list.some(isDrawingOperation)) snapshotType = 'combined';
      returnScopeKey = currentScope;
      activateScope = async (nextScope) => {
        await activateDrawingScope(nextScope);
        if (nextScope === targetScope && snapshotType === 'combined') {
          await ensureChart(assetId());
          await ready({ needChart: true });
        }
      };
      // Manager bu geçişi per-scope lock altında ve persistence kapalıyken
      // yapar; snapshot/rollback hatası da aynı kapsam dönüşü yolunu kullanır.
      scopeTransition = true;
    }
  } else {
    const needsChart = snapshotType === 'combined' || operationNeedsChart;
    if (snapshotType === 'drawing' || needsChart) {
      targetScope = source === 'manual' || !hasChart()
        ? await prepareDrawingScope(list[0])
        : currentScope;
      requestScope = proposal?.requestScopeKey ?? (source === 'manual' ? targetScope : assistantContext().scopeKey);
    } else {
      targetScope = currentScope;
      requestScope = proposal?.requestScopeKey ?? targetScope;
    }
    targetScope = canonicalScope(targetScope);
    requestScope = canonicalScope(requestScope);
    if (source !== 'manual') requireCurrentTransactionScope(proposal, currentScope, targetScope, requestScope);
  }
  if (snapshotType === 'combined' && !scopeTransition) {
    await ensureChart(assetId());
    await ready({ needChart: true });
    targetScope = canonicalScope(loadedScope ?? storeKey());
  }
  const allowedScopeKeys = [...new Set([targetScope, requestScope, ...operationScopes]
    .filter(Boolean).map((scope) => canonicalScope(scope)))];
  const transaction = await manager.execute({
    scopeKey: targetScope,
    requestScopeKey: requestScope,
    allowedScopeKeys,
    operations: list,
    source,
    proposal: source === 'manual' ? null : proposal,
    signal,
    snapshotType,
    returnScopeKey,
    activateScope,
    apply: async (context) => {
      const results = [];
      const drawingTracked = snapshotType !== 'app';
      const initialIndicatorRows = appIndicatorRows();
      let previousIndicatorRows = initialIndicatorRows;
      context.createdIndicatorIds ??= new Set();
      context.deletedIndicatorIds ??= new Set();
      context.modifiedIndicatorIds ??= new Set();
      const trackIndicatorDiff = (beforeRows, afterRows) => {
        const beforeById = new Map(beforeRows.map((row) => [String(row.id), row]));
        const afterById = new Map(afterRows.map((row) => [String(row.id), row]));
        for (const [id, row] of afterById) {
          const before = beforeById.get(id);
          if (!before) context.createdIndicatorIds.add(id);
          else if (stableStringify(before) !== stableStringify(row)) context.modifiedIndicatorIds.add(id);
        }
        for (const id of beforeById.keys()) if (!afterById.has(id)) context.deletedIndicatorIds.add(id);
      };
      const reportedCreated = new Set();
      const reportedDeleted = new Set();
      const idSet = (drawings) => new Set((Array.isArray(drawings) ? drawings : [])
        .map((drawing) => String(typeof drawing === 'string' ? drawing : drawing?.id ?? ''))
        .filter(Boolean));
      const values = (value) => Array.isArray(value) ? value : value == null ? [] : [value];
      for (const operation of list) {
        const operationScope = operationScopeKey(operation);
        if (operationScope && operationScope !== targetScope) {
          throw Object.assign(new Error('İşlem kapsamı transaction kapsamıyla eşleşmiyor.'), { code: 'scope_mismatch' });
        }
        if ((loadedScope ?? storeKey()) !== targetScope) {
          throw Object.assign(new Error('İşlem öncesinde grafik kapsamı değişti.'), { code: 'scope_mismatch' });
        }
        assertAppOperationAllowed(operation, { source, proposalId: proposal?.id ?? null });
        if (isDrawingOperation(operation)) drawingAdapter.assertAllowed(operation, { source, proposalId: proposal?.id ?? null });
        const beforeOperation = hasChart() ? chart().drawings.all() : [];
        const beforeIds = idSet(beforeOperation);
        const beforeOperationIndicators = new Set(safeListIndicators(chart()).map((handle) => String(handle.id)));
        let result;
        try {
          result = await call(operation, { signal: context.signal });
        } finally {
          const currentIndicatorRows = appIndicatorRows();
          trackIndicatorDiff(previousIndicatorRows, currentIndicatorRows);
          previousIndicatorRows = currentIndicatorRows;
        }
        if (result == null) {
          throw Object.assign(new Error('Çizim işlemi desteklenmiyor veya sonuç üretmedi.'), { code: 'unsupported_action' });
        }
        if (result && typeof result === 'object' && result.ok === false) {
          throw Object.assign(new Error(result.error || 'Çizim işlemi başarısız.'), { code: result.code ?? 'render_failed' });
        }
        const afterOperation = hasChart() ? chart().drawings.all() : [];
        const afterIds = idSet(afterOperation);
        for (const id of newDrawingIds(beforeOperation, afterOperation)) context.createdIds.add(id);
        for (const id of beforeIds) if (!afterIds.has(id)) context.deletedIds.add(id);
        if ((loadedScope ?? storeKey()) !== targetScope) {
          throw Object.assign(new Error('İşlem sırasında grafik kapsamı değişti; transaction geçersiz.'), { code: 'scope_mismatch' });
        }
        for (const id of values(result?.newIds ?? result?.ids)) {
          const key = String(typeof id === 'string' ? id : id?.id ?? '');
          if (key && afterIds.has(key) && !beforeIds.has(key)) reportedCreated.add(key);
        }
        for (const id of values(result?.deleted)) {
          const key = String(typeof id === 'string' ? id : id?.id ?? '');
          if (key && beforeIds.has(key) && !afterIds.has(key)) reportedDeleted.add(key);
        }
        if (drawingTracked && isDrawingOperation(operation)) drawingAdapter.tagNew({ drawings: afterOperation, beforeIds }, {
          owner: source === 'manual' ? 'user' : source === 'mcp' ? 'mcp' : 'ai',
          source: proposal?.source ?? source,
          proposalId: proposal?.id ?? null,
          transactionId: context.transactionId,
          scopeKey: targetScope,
        });
        // Native Vela tool'u AutoDraw.owned'a otomatik girmez; manuel
        // nesneyi ayrıca işaretle ama AI/MCP nesnesi gibi gösterme.
        if (source === 'manual' && auto && operation.type === 'manual_native') {
          const created = [...afterIds].filter((id) => !beforeIds.has(id));
          auto.owned.manual = [...new Set([...(auto.owned.manual ?? []), ...created])];
        }
        if (source !== 'manual' && operationCreatesIndicator(operation)) {
          const afterOperationIndicators = safeListIndicators(chart());
          for (const handle of afterOperationIndicators) {
            const id = String(handle.id);
            if (beforeOperationIndicators.has(id)) continue;
            const ownership = {
              owner: source === 'mcp' ? 'mcp' : 'ai',
              source: proposal?.source ?? source,
              proposalId: proposal?.id ?? null,
              transactionId: context.transactionId,
            };
            if (agentPineRuns.has(handle.id)) {
              agentPineRuns.set(handle.id, { ...agentPineRuns.get(handle.id), ...ownership });
            } else {
              agentIndicators.set(handle.id, {
                ...(agentIndicators.get(handle.id) ?? {}),
                type: handle.nativeType ?? handle.type ?? null,
                title: handle.title ?? null,
                inputs: appClone(safeInputValues(handle)),
                ...ownership,
              });
            }
          }
        }
        results.push(result);
      }
      const current = hasChart() ? chart().drawings.all() : [];
      const finalIndicatorRows = appIndicatorRows();
      trackIndicatorDiff(previousIndicatorRows, finalIndicatorRows);
      const currentIds = idSet(current);
      const snapshotIds = idSet(context.snapshot?.drawings ?? []);
      const finalCreated = drawingTracked ? new Set([...currentIds].filter((id) => !snapshotIds.has(id))) : new Set();
      const finalDeleted = drawingTracked ? new Set([...snapshotIds].filter((id) => !currentIds.has(id))) : new Set();
      // Handler ID verdiği ölçüde onu doğrulama kaynağı yapıyoruz; string
      // dönen legacy AI executor'larında ise snapshot diff'i fallback olur.
      const createdForVerify = drawingTracked ? new Set([...reportedCreated, ...finalCreated]) : new Set();
      const deletedForVerify = drawingTracked ? new Set([...reportedDeleted, ...finalDeleted]) : new Set();
      const expectedRemaining = drawingTracked ? Math.max(0, (context.snapshot?.drawings ?? []).length
        + createdForVerify.size - deletedForVerify.size) : current.length;
      const partial = results.some((item) => item && typeof item === 'object' && (
        item.partial === true
        || (item.verified === false && Number(item.rendered ?? 0) > 0)
        || Number(item.failed ?? 0) > 0
      ));
      const appState = snapshotType === 'drawing' ? null : {
        alerts: appClone(alerts),
        watch: [...watch],
        recent: [...recent],
        scripts: appMapEntries(scripts),
        agentIndicators: appMapEntries(agentIndicators).map(([id, value]) => [id, appClone(value)]),
        agentPineRuns: appMapEntries(agentPineRuns).map(([id, value]) => [id, {
          title: value?.title ?? null, kind: value?.kind ?? null, code: value?.code ?? null,
        }]),
        indicators: appIndicatorRows(),
        persistent: {
          alerts: appJournalValue(context.transactionId, 'alerts', []),
          watch: appJournalValue(context.transactionId, 'watch', []),
          recent: appJournalValue(context.transactionId, 'recent', []),
          pine: appJournalValue(context.transactionId, 'pine', []),
          agentIndicators: appJournalValue(context.transactionId, 'agentIndicators', []),
          agentPine: appJournalValue(context.transactionId, 'agentPine', []),
        },
      };
      const createdIndicatorIds = [...context.createdIndicatorIds];
      const deletedIndicatorIds = [...context.deletedIndicatorIds];
      return {
        ok: true,
        results,
        drawn: results.reduce((sum, item) => sum + Number(item?.drawn ?? item?.drawnNow ?? 0), 0),
        rendered: results.reduce((sum, item) => sum + Number(item?.rendered ?? 0), 0),
        ...(drawingTracked ? {
          ids: [...createdForVerify],
          createdIds: [...createdForVerify],
          deletedIds: [...deletedForVerify],
        } : {
          ids: createdIndicatorIds,
          createdIds: createdIndicatorIds,
          deletedIds: deletedIndicatorIds,
        }),
        expectedRemaining,
        remaining: current.length,
        indicatorIds: createdIndicatorIds,
        removedIndicatorIds: deletedIndicatorIds,
        ...(appState ? { appState } : {}),
        partial,
      };
    },
  });
  return transaction;
}

function requireCurrentTransactionScope(proposal, currentScope, targetScope = currentScope, requestScope = currentScope) {
  const target = canonicalScope(proposal?.scopeKey ?? targetScope);
  const current = canonicalScope(currentScope);
  const requested = canonicalScope(proposal?.requestScopeKey ?? requestScope);
  const resolvedTarget = canonicalScope(targetScope);
  // Proposal hedefi transaction hedefiyle aynı olmalı; aktif grafik ya
  // özgün istek kapsamında ya da kullanıcı hedefe manuel geçtikten sonra
  // onaylanan hedef kapsamda olabilir. Üçüncü bir kapsam asla kabul edilmez.
  if (target !== resolvedTarget || (current !== target && current !== requested)) {
    throw Object.assign(new Error('Grafik kapsamı onaylanmış işlem kapsamıyla eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  // requestScopeKey hedef kapsamdan farklı olabilir; onay hash’i bunu zaten
  // korur. apply anında aktif grafiğin hedef kapsamda olması manager tarafından
  // ayrıca checkScope(scopeKey) ile doğrulanır.
  return currentScope;
}

async function executeAppOperations(operations, options = {}) {
  const transaction = await executeDrawingOperations(operations, { ...options, snapshotType: 'app' });
  return unwrapDrawingExecution(transaction);
}

async function executeMixedOperations(operations, options = {}) {
  const transaction = await executeDrawingOperations(operations, { ...options, snapshotType: 'combined' });
  return unwrapDrawingExecution(transaction);
}

async function executeApprovedMcpOperations(operations, { proposal = null, signal = null } = {}, callHandler) {
  const list = Array.isArray(operations) ? operations : [operations];
  if (list.every(isDrawingOperation)) {
    const transaction = await executeDrawingOperations(list, {
      proposal, source: 'mcp', signal, call: (operation, options) => callHandler(operation, options),
    });
    return unwrapDrawingExecution(transaction);
  }
  if (list.some(isDrawingOperation)) {
    return executeMixedOperations(list, { proposal, source: 'mcp', signal, call: (operation, options) => callHandler(operation, options) });
  }
  return executeAppOperations(list, { proposal, source: 'mcp', signal, call: (operation, options) => callHandler(operation, options) });
}

async function executeAssistantOperations(operations, { proposal = null, source = 'chat', signal = null } = {}) {
  const list = Array.isArray(operations) ? operations : [operations];
  const call = async (operation, { signal: operationSignal = signal } = {}) => {
    const result = await perform(operation, { signal: operationSignal });
    if (result == null && classifyOperation(operation).mutating) {
      throw Object.assign(new Error(`AI işlemi desteklenmiyor veya uygulanamadı: ${operation.type}`), { code: 'unsupported_action' });
    }
    if (result && typeof result === 'object' && result.ok === false) {
      throw Object.assign(new Error(result.error || 'AI işlemi başarısız.'), { code: result.code });
    }
    return result;
  };
  if (list.every((operation) => !classifyOperation(operation).mutating)) {
    const results = [];
    for (const operation of list) results.push(await call(operation, { signal }));
    return results.length === 1 ? results[0] : { ok: true, results };
  }
  const snapshotType = list.every(isDrawingOperation) ? 'drawing'
    : list.every((operation) => !isDrawingOperation(operation)) ? 'app' : 'combined';
  const transaction = await executeDrawingOperations(list, { proposal, source, signal, call, snapshotType });
  return unwrapDrawingExecution(transaction);
}

async function executeManualDrawingOperation(operation, call = null) {
  const transaction = await executeDrawingOperations([operation], {
    source: 'manual',
    call: call ?? ((item) => perform(item)),
  });
  return unwrapDrawingExecution(transaction);
}

async function addPine(code) {
  await ensureChart();
  // runIndicator da aynı Pine yaşam döngüsünü kullanır; ayrıca süre sınırı koyma.
  const r = await chart().runIndicator(code, { language: 'pine' });
  if (r.ok) { scripts.set(r.handle.id, code); keepScripts(); }
  return r;
}

let localeReady = false;
// ---------- Grafik iskeleti ----------
// Motor hazır olana kadar boş siyah alan yerine durum bilgisi gösterilir.
let chartSkeleton = null;
function showChartSkeleton(label = 'Grafik hazırlanıyor…', hint = 'Mum serisi ve çizim motoru yükleniyor.') {
  if (chartSkeleton?.isConnected) return chartSkeleton;
  const node = el('div', { className: 'chart-skeleton', role: 'status' },
    el('div', { className: 'chart-skel-grid' }),
    el('div', { className: 'chart-skel-body' },
      el('div', { className: 'chart-skel-bars' }, ...Array.from({ length: 6 }, () => el('i'))),
      el('strong', { textContent: label }),
      el('small', { textContent: hint })));
  $('chart-main')?.append(node);
  $('chart-main')?.classList.add('chart-loading');
  chartSkeleton = node;
  return node;
}
function setChartSkeletonLabel(label, hint) {
  if (!chartSkeleton) return;
  const strong = chartSkeleton.querySelector('.chart-skel-body strong');
  const small = chartSkeleton.querySelector('.chart-skel-body small');
  if (strong && label) strong.textContent = label;
  if (small && hint) small.textContent = hint;
}
function hideChartSkeleton() {
  const node = chartSkeleton;
  chartSkeleton = null;
  $('chart-main')?.classList.remove('chart-loading');
  if (!node?.isConnected) return;
  node.classList.add('fade');
  setTimeout(() => node.remove(), calm ? 0 : 240);
}

async function ensureChart(targetId = activeAssetId) {
  if (ws) return ws;
  if (chartBooting) { await chartBooting; return ws; }
  showChartSkeleton();
  chartBooting = (async () => {
    const mods = await loadVela();
    if (!localeReady) { mods.registerLocale(mods.locale); localeReady = true; }
    activeAssetId = findAsset(canonicalAssetId(targetId))?.id ?? activeAssetId;
    currentChartAsset = activeAssetId;
    ws = new mods.VelaWorkspace('#chart', {
      layout: false,
      symbol: activeAssetId,
      timeframe: { D: '1D', M: '1M' }[tf()] ?? tf(),
      bars: 500,
      maxDevicePixelRatio: 2.5,
      live: true,
      theme: settings.theme,
      locale: 'tr',
      timezone: 'exchange',
      providers: {
        bist: () => new MarketProvider('BIST'),
        emtia: () => new MarketProvider('EMTIA'),
        fx: () => new MarketProvider('FX'),
      },
      engines: { pine: () => new mods.PineWorkerEngine() },
      timeframes: ['5', '15', '30', '60', '240', '1D', 'W', '1M'],
      persist: 'borsam.workspace',
      watermark: false,
      topbar: { left: ['timeframes', 'style', 'undo-redo'], right: ['screenshot'] },
      // Borsam'ın mbar/bottom-sheet'i tek mutation sahipliğidir; Vela'nın
      // ortak/native toolbar'ı çift sahiplik oluşturmasın diye kapalıdır.
      drawingToolbar: false,
      drawings: { clearOnSymbolChange: true, toolbar: false },
      // v7.6.1: son fiyat çizgisi canlı-bar easing'i yüzünden mum kapanışından ayrılıyordu — easing kapalı.
      animations: { liveBar: 0 },
    });
    setChartSkeletonLabel('Grafik çiziliyor…', 'Mumlar, göstergeler ve çizim katmanı yerleştiriliyor.');
    // Dokunmatik çizim ve nesne düzenleme Borsam ownership'ında kalır. Vela
    // hâlâ model/boyama/kalıcılık sağlar; native pointer interaction kapatılır.
    try {
      touchDrawings?.destroy?.();
      touchDrawings = new mods.BorsamTouchDrawings({
        chart: chart(),
        host: $('chart'),
        getBars: () => bars(),
        getPriceStep: () => {
          const close = Number(bars().at(-1)?.close ?? bars().at(-1)?.price);
          if (!Number.isFinite(close) || close <= 0) return null;
          return Math.max(0.0001, Number((close * 0.0005).toPrecision(2)));
        },
        snap: settings.drawingSnap !== false,
        // Tek dokunuş artık panel açmaz (panel grafiği kapatıyordu); çift dokunuş
        // ve HUD'daki kalem düğmesi stili açar.
        onOpenStyle: (id) => showDrawingStyle(id).catch((error) => showToast('Stil paneli açılamadı', humanizeError(error))),
        onAction: (action, ids) => handleDrawingAction(action, ids).catch((error) => showToast('Çizim işlemi', humanizeError(error))),
        onNotice: (kind, message) => {
          if (kind === 'snap') { settings.drawingSnap = touchDrawings?.snapEnabled !== false; save('settings', settings); }
          showToast(kind === 'locked' ? 'Kilitli çizim' : 'Mıknatıs', message);
        },
        onSelectionChange: (ids) => {
          // Mbar'daki çizim düğmesi seçim durumunu yansıtsın.
          try { $('btn-draw')?.setAttribute('aria-label', ids.length ? `Çizim: ${ids.length} nesne seçili` : 'Çizim araçları'); } catch { /* yoksay */ }
        },
        onToolChange: (type) => { penArmed = Boolean(type); syncMbar(); },
        onCreated: (id, type, meta) => {
          if (meta?.edited) return;
          showToast('Çizim eklendi', type);
          if (['text', 'callout', 'note', 'pricenote', 'comment', 'signpost', 'pricelabel'].includes(type)) {
            showDrawingStyle(id).catch((error) => showToast('Not düzenlenemedi', humanizeError(error)));
          }
        },
        onError: (error) => showToast('Dokunmatik çizim', humanizeError(error)),
      }).attach();
    } catch (error) {
      touchDrawings = null;
      try { chart()?.renderer?.set?.('drawingsInteractive', true); } catch { /* yoksay */ }
      console.warn('Borsam touch drawing layer unavailable:', error);
    }
    keepEditorOpen($('chart'));
    loadedScope = storeKey();
    auto = new AutoDraw(chart, load(`auto.${storageScopeKey()}`, {}));
    cursor = new DrawCursor(chart, $('chart'), { calm });
    // v7.6.1: kayıtlı grafik ayarlarındaki "son fiyatı canlandır" (animLiveBar) açılışta
    // fiyat çizgisini mum kapanışından ayırıyordu (çizgi yumuşatılmış, mum gerçek değerden
    // çizilir; animator durunca fark kalıcılaşır). Açılışta deterministik kapat.
    try { chart()?.renderer?.set?.('animLiveBar', 0); } catch { /* renderer hazır değilse forceFramePaint koruması var */ }

    for (const ev of ['drawing:created', 'drawing:edited', 'drawing:removed', 'drawing:history', 'drawing:replaced', 'drawing:groups']) {
      chart().on(ev, () => { keep(); touchDrawings?.refresh(); });
    }
    // Native/manual Vela olaylarında app-side ownership index'i de güncellenir.
    // Transaction sırasında bu listener'lar persistence gate'i nedeniyle yazmaz;
    // AI/MCP nesneleri executeDrawingOperations içinde proposal metadata'sı alır.
    chart().on('drawing:created', ({ id }) => {
      if (drawingPersistenceDepth > 0 || !id || drawingMetadata[id]) return;
      drawingMetadata[id] = { owner: 'user', source: 'manual', proposalId: null };
      save(`drawmeta.${storageScopeKey()}`, drawingMetadata);
    });
    chart().on('drawing:removed', ({ id }) => {
      if (drawingPersistenceDepth > 0 || !id || !drawingMetadata[id]) return;
      delete drawingMetadata[id];
      save(`drawmeta.${storageScopeKey()}`, drawingMetadata);
    });
    chart().on('drawing:click', ({ id }) => {
      if (!id || penArmed || drawingPersistenceDepth > 0 || drawingTransaction?.active?.size) return;
      showDrawingStyle(id).catch((error) => showToast('Stil paneli açılamadı', humanizeError(error)));
    });
    chart().on('indicator:removed', ({ id }) => { if (scripts.delete(id)) keepScripts(); });
    chart().on('indicator:removed', ({ id }) => { agentPineRuns.delete(id); });
    chart().on('market:changed', () => {
      const next = assetId();
      activeAssetId = next;
      // v7.3.0: hedef zaman dilimi bekleniyorsa canlı (henüz eski) değeri yazma!
      if (pendingTf == null || tf() === pendingTf) { activeTf = tf(); pendingTf = null; }
      const nextScope = storeKey();
      if (loadedScope !== nextScope) invalidateDrawingStylePanel('Grafik kapsamı değişti; stil draft’i ve önizleme iptal edildi.');
      if (next !== currentChartAsset) {
        currentChartAsset = next;
        save('lastAsset', next);
        markTape();
        mtfCtx = null;
        syncAiAssetPill();
      }
      // S6: TF değiştiyse o TF'nin kendi çizim kümesi yüklenir (önceki TF'nin çizimleri karışmaz).
      if (nextScope !== loadedScope) restoreScope(nextScope, { migrateFrom: legacyStoreKey() });
      syncMbar();
      header();
      refreshHeaderScore();
    });

    await Promise.race([chart().ready(), sleep(15_000)]);
    hideChartSkeleton();
    // S6: açılışta yalnız aktif kapsamın (sembol#TF) çizimleri yüklenir.
    restoreScope(storeKey(), { migrateFrom: legacyStoreKey() });
    sweepAgentPassive();
    buildTape();
    markTape();
    syncMbar();
    // Eski kayıtlı Pine kodlarını arka planda geri yükle
    const oldPine = loadList('pine');
    if (oldPine.length) {
      (async () => { for (const c of oldPine) await addPine(c); })();
    }
  })();
  try { await chartBooting; }
  catch (error) {
    // Çağıran taraf kullanıcıya tek bir mesaj gösterir; burada yalnız iskeleti kapat.
    hideChartSkeleton();
    throw error;
  } finally { chartBooting = null; }
  hideChartSkeleton();
  return ws;
}

// ---------- Mum Verisi (grafik açılmadan da çalışır!) ----------
let loaded = { key: '', at: 0, bars: [] };
const bars = () => loaded.bars;
async function ready({ needChart = false, force = false } = {}) {
  const id = assetId();
  const curTf = tf();
  const key = `${id}|${curTf}`;
  if (needChart) {
    await ensureChart(id);
    await Promise.race([chart().ready(), sleep(20_000)]);
  } else if (hasChart()) {
    await Promise.race([chart().ready(), sleep(10_000)]);
  }
  if (!force && loaded.key === key && Date.now() - loaded.at < 60_000 && loaded.bars.length) return;
  const a = findAsset(id);
  let got = [];
  try { got = await new MarketProvider(a?.market ?? 'BIST').getBars(a?.code ?? ticker(), curTf, { limit: 500 }); } catch { /* aşağıda bildirilir */ }
  if (!got.length) throw new Error('Bu varlığın verisi gelmedi. İnternetini kontrol et veya biraz sonra tekrar dene.');
  loaded = { key, at: Date.now(), bars: got };
}
async function arrive(ok) { for (let i = 0; i < 300 && !ok(); i++) await sleep(50); await ready({ needChart: true, force: true }); }

// ---------- Görünüm Yönetimi (home / markets / ai / chart) ----------
function activeLogEl() { return currentView === 'ai' ? $('ai-hub-log') : $('log'); }
function scrollChatEnd() {
  const log = activeLogEl();
  if (log) log.scrollTop = log.scrollHeight;
}

function goView(next) {
  if (currentView !== 'chart' && currentView !== next) lastHubView = currentView;
  currentView = next;
  document.body.dataset.view = next;

  $('view-home').hidden = next !== 'home';
  $('view-markets').hidden = next !== 'markets';
  $('view-ai').hidden = next !== 'ai';
  $('view-chart').hidden = next !== 'chart';
  $('hub-top').hidden = next === 'chart';
  $('bnav').hidden = next === 'chart';
  $('dock').hidden = next === 'home' || next === 'markets';
  if (next === 'home' || next === 'markets') $('imgchip').hidden = true;
  else syncImageChip();

  for (const btn of document.querySelectorAll('#bnav [data-nav]')) {
    if (btn.dataset.nav === next) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }

  if (next === 'home') { renderHome(); setTimeout(paintPulseSparks, 1_500); }
  else if (next === 'markets') {
    renderMarkets();
    // Piyasalar sekmesinin açılışı: taze önbellek varsa ağ isteği oluşturmaz;
    // yoksa tek bir otomatik tarama kuyruğa alınır.
    ensureMarketsScan().catch((error) => showToast('Tarama başlatılamadı', humanizeError(error)));
  } else if (next === 'ai') {
    syncAiAssetPill();
    refreshAiStatus();
    if (!$('ai-hub-log').childElementCount) renderWelcomeInto($('ai-hub-log'));
  } else if (next === 'chart') {
    syncMbar();
    header();
    markTape();
    requestAnimationFrame(() => { try { window.dispatchEvent(new Event('resize')); } catch { /* sessiz */ } });
  }
}

for (const btn of document.querySelectorAll('#bnav [data-nav]')) {
  btn.onclick = () => goView(btn.dataset.nav);
}
$('btn-back').onclick = () => {
  $('chat').hidden = true;
  $('chat').classList.remove('low');
  goView(lastHubView || 'home');
};

// ---------- BIST Durum Rozeti & Tema ----------
function paintBistStatus() {
  const st = bistStatus();
  const pill = $('bist-pill');
  const txt = $('bist-pill-txt');
  if (!pill || !txt) return;
  pill.classList.toggle('open', st.open);
  pill.title = st.detail;
  txt.textContent = st.label;
}
paintBistStatus();
drawingAutosave.start();
drawingAutosave.attachLifecycle({ document, window });
setInterval(() => { if (!document.hidden) paintBistStatus(); }, 60_000);

$('btn-theme').onclick = () => {
  const next = settings.theme === 'dark' ? 'light' : 'dark';
  if (applyTheme(next)) showToast(next === 'dark' ? 'Koyu tema' : 'Açık tema');
};

// ---------- AI Durum Rozeti ----------
async function refreshAiStatus() {
  const hasDirect = Boolean(ai.baseUrl(settings.url) && (settings.key || !isApp));
  let txt = 'Yerel mod', cls = 'status-pill local';
  if (hasDirect) {
    txt = ai.apiModeOf(settings) === 'chat' ? 'Chat API' : 'AI Bağlı';
    cls = 'status-pill live';
  } else if (!isApp) {
    if (previewProxyAvailable == null) previewProxyAvailable = await ai.probePreviewStatus();
    if (previewProxyAvailable) { txt = 'AI Hazır'; cls = 'status-pill live'; }
  }
  for (const id of ['chat-sub', 'ai-status-pill']) {
    const elNode = $(id);
    if (elNode) { elNode.textContent = txt; elNode.className = cls; }
  }
}

// ---------- Fiyat değişim geri bildirimi & Mini Grafik Bileşeni ----------
// Görsel amaçlıdır: yalnızca gerçek fiyat değiştiğinde yön rengiyle kısa
// bir zemin vurgusu yapar; veri akışına veya değere dokunmaz.
const flashTimer = new WeakMap();
function flashQuote(node, next, prev) {
  if (!node || !Number.isFinite(next) || !Number.isFinite(prev) || next === prev) return;
  node.classList.remove('flash-up', 'flash-down');
  void node.offsetWidth;
  node.classList.add(next > prev ? 'flash-up' : 'flash-down');
  clearTimeout(flashTimer.get(node));
  flashTimer.set(node, setTimeout(() => node.classList.remove('flash-up', 'flash-down'), 640));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
let sparkGradientSeq = 0;
function makeSparkSvg(bs) {
  if (!bs?.length) return null;
  const closes = bs.map((x) => x.close);
  const W = 68, H = 26, PAD = 3;
  const d = sparkPath(closes, W, H, PAD);
  if (!d) return null;
  const up = closes.at(-1) >= closes[0];
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  // preserveAspectRatio="none" genişliği esnek tutar; çizgi kalınlığı sabit kalır.
  s.setAttribute('preserveAspectRatio', 'none');
  s.setAttribute('class', `spark-svg ${up ? 'up' : 'down'}`);
  s.setAttribute('aria-hidden', 'true');
  // Çizginin altında sınırlı alan dolgusu (renk currentColor'dan gelir).
  const gid = `spark-grad-${++sparkGradientSeq}`;
  const defs = document.createElementNS(SVG_NS, 'defs');
  const grad = document.createElementNS(SVG_NS, 'linearGradient');
  grad.setAttribute('id', gid);
  grad.setAttribute('gradientUnits', 'userSpaceOnUse');
  grad.setAttribute('x1', '0'); grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '0'); grad.setAttribute('y2', String(H));
  const stopTop = document.createElementNS(SVG_NS, 'stop');
  stopTop.setAttribute('offset', '0');
  stopTop.setAttribute('class', 'spark-stop-top');
  const stopBottom = document.createElementNS(SVG_NS, 'stop');
  stopBottom.setAttribute('offset', '1');
  stopBottom.setAttribute('class', 'spark-stop-bottom');
  grad.append(stopTop, stopBottom);
  defs.append(grad);
  const area = document.createElementNS(SVG_NS, 'polygon');
  area.setAttribute('points', `${d} ${W - PAD},${H} ${PAD},${H}`);
  area.setAttribute('fill', `url(#${gid})`);
  area.setAttribute('stroke', 'none');
  // İlk kapanış referans çizgisi: eğimin başlangıç fiyatına göre mi
  // yukarı/aşağı olduğunu renkten bağımsız okutun.
  const first = d.split(' ')[0]?.split(',');
  const ref = document.createElementNS(SVG_NS, 'line');
  if (first?.length === 2) {
    ref.setAttribute('x1', String(PAD)); ref.setAttribute('x2', String(W - PAD));
    ref.setAttribute('y1', first[1]); ref.setAttribute('y2', first[1]);
    ref.setAttribute('class', 'spark-ref');
    ref.setAttribute('stroke', 'currentColor'); ref.setAttribute('stroke-opacity', '0.32');
    ref.setAttribute('stroke-width', '1'); ref.setAttribute('stroke-dasharray', '2 3');
    ref.setAttribute('vector-effect', 'non-scaling-stroke');
  }
  const pl = document.createElementNS(SVG_NS, 'polyline');
  pl.setAttribute('points', d);
  pl.setAttribute('class', 'spark-line');
  pl.setAttribute('pathLength', '1');
  pl.setAttribute('fill', 'none');
  pl.setAttribute('stroke', 'currentColor');
  pl.setAttribute('stroke-width', '1.6');
  pl.setAttribute('stroke-linejoin', 'round');
  pl.setAttribute('stroke-linecap', 'round');
  pl.setAttribute('vector-effect', 'non-scaling-stroke');
  // Son kapanış noktası: grafiğin "şu an nerede olduğunu" tek bakışta verir.
  const last = d.split(' ').at(-1)?.split(',');
  const dot = document.createElementNS(SVG_NS, 'circle');
  const halo = document.createElementNS(SVG_NS, 'circle');
  if (last?.length === 2) {
    halo.setAttribute('cx', last[0]); halo.setAttribute('cy', last[1]);
    halo.setAttribute('class', 'spark-halo');
    halo.setAttribute('r', '2.8'); halo.setAttribute('fill', 'none');
    halo.setAttribute('stroke', 'currentColor'); halo.setAttribute('stroke-opacity', '0.3');
    halo.setAttribute('stroke-width', '1'); halo.setAttribute('vector-effect', 'non-scaling-stroke');
    dot.setAttribute('cx', last[0]); dot.setAttribute('cy', last[1]);
    dot.setAttribute('r', '1.6'); dot.setAttribute('fill', 'currentColor');
    dot.setAttribute('stroke', 'none');
  }
  s.append(defs, area, ...(first?.length === 2 ? [ref] : []), pl, halo, dot);
  return s;
}

// Mum-şerit: takip satırlarında düz çizgi yerine gövde+fitil+hacim üçlüsü.
// Son N barın OHLC'si konumla, yön gövde rengiyle ve hacim boyuyla okunur.
function makeCandleSparkSvg(bs) {
  if (!bs?.length) return null;
  const bars = bs.slice(-26);
  const W = 68, H = 26, VOL_H = 6;
  const lows = bars.map((b) => b.low), highs = bars.map((b) => b.high);
  let min = Math.min(...lows), max = Math.max(...highs);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) { min = Math.min(...bars.map((b) => b.close)); max = Math.max(...bars.map((b) => b.close)); }
  if (max <= min) return null;
  const PRICE_H = H - 4;
  const y = (v) => 2 + (1 - (v - min) / (max - min)) * PRICE_H;
  const vmax = Math.max(1, ...bars.map((b) => Number(b.volume) || 0));
  const slot = W / bars.length;
  const bodyW = Math.max(1.4, slot * 0.58);
  const svgEl = document.createElementNS(SVG_NS, 'svg');
  svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svgEl.setAttribute('preserveAspectRatio', 'none');
  svgEl.setAttribute('class', 'spark-svg candle-spark');
  svgEl.setAttribute('aria-hidden', 'true');
  bars.forEach((b, i) => {
    const cx = slot * i + slot / 2;
    const up = b.close >= b.open;
    const cls = up ? 'c-up' : 'c-down';
    const wick = document.createElementNS(SVG_NS, 'line');
    wick.setAttribute('x1', String(cx)); wick.setAttribute('x2', String(cx));
    wick.setAttribute('y1', String(y(b.high))); wick.setAttribute('y2', String(y(b.low)));
    wick.setAttribute('class', cls);
    wick.setAttribute('stroke-width', '1');
    wick.setAttribute('vector-effect', 'non-scaling-stroke');
    svgEl.append(wick);
    const body = document.createElementNS(SVG_NS, 'rect');
    const yTop = y(Math.max(b.open, b.close)), yBot = y(Math.min(b.open, b.close));
    body.setAttribute('x', String(cx - bodyW / 2));
    body.setAttribute('y', String(yTop));
    body.setAttribute('width', String(bodyW));
    body.setAttribute('height', String(Math.max(1, yBot - yTop)));
    body.setAttribute('class', cls);
    body.setAttribute('vector-effect', 'non-scaling-stroke');
    svgEl.append(body);

  });
  return svgEl;
}

function makeWatchRow(a, { live = true } = {}) {
  const priceEl = el('strong', { className: 'pending', textContent: '…' });
  const chgEl = el('span', { className: 'chg-pill pending', textContent: '–' });
  const spark = el('span', { className: 'wrow-spark' });
  const starBtn = el('button', {
    type: 'button',
    className: 'wrow-star',
    ariaLabel: watch.includes(a.id) ? `${a.name} listeden çıkar` : `${a.name} takip listesine ekle`,
    onclick: (e) => {
      e.stopPropagation();
      toggleWatch(a.id);
      starBtn.setAttribute('aria-pressed', String(watch.includes(a.id)));
      if (currentView === 'home') renderHome();
    },
  }, svg(ICONS.star));
  starBtn.setAttribute('aria-pressed', String(watch.includes(a.id)));

  const mainBtn = el('button', {
    type: 'button',
    className: 'wrow-main',
    onclick: () => openAsset(a.id, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e))),
  },
  avIcon(a),
  el('span', { className: 'wrow-id' },
    el('strong', { textContent: shortCode(a) }),
    el('small', { textContent: a.name })),
  spark,
  el('span', { className: 'wrow-num' }, priceEl, chgEl));

  const row = el('div', { className: 'wrow' }, mainBtn, starBtn);

  const paintRow = (q) => {
    if (!q || q.price == null) return;
    const prev = Number(priceEl.dataset.raw);
    const next = Number(q.price);
    if (Number.isFinite(prev) && prev !== next) flashQuote(priceEl, next, prev);
    priceEl.dataset.raw = String(q.price);
    priceEl.classList.remove('pending');
    priceEl.textContent = fmtPrice(q.price, a);
    if (q.change != null) {
      chgEl.textContent = pct(q.change);
      chgEl.className = `chg-pill ${q.change < 0 ? 'down' : 'up'}`;
    }
  };
  if (tapeQuotes.has(a.id)) paintRow(tapeQuotes.get(a.id));
  if (live) {
    if (!tapeQuotes.has(a.id)) {
      deferRowJob(row, () => {
        if (!row.isConnected) return;
        quoteAsset(a.id).then((q) => { tapeQuotes.set(a.id, q); paintRow(q); }).catch(() => { if (priceEl.textContent === '…') { priceEl.textContent = '–'; priceEl.classList.remove('pending'); } });
      });
    }
    const cached = sparkCache.get(a.id);
    if (cached && Date.now() - cached.at < 300_000) {
      const s = makeCandleSparkSvg(cached.bars);
      if (s) spark.replaceChildren(s);
    } else {
      deferRowJob(spark, () => {
        if (!spark.isConnected) return;
        const snap = snapshotBars(a.id);
        if (snap) { const s0 = makeCandleSparkSvg(snap); if (s0) spark.replaceChildren(s0); }
        barsOf(a.id, 'D', 30).then((bs) => {
          rememberSpark(a.id, bs);
          if (!spark.isConnected) return;
          const s = makeCandleSparkSvg(bs);
          if (s) spark.replaceChildren(s);
        }).catch(() => {});
      });
    }
  }
  return row;
}

function toggleWatch(id, { force = null } = {}) {
  const a = findAsset(id);
  if (!a) {
    showToast('Varlık bulunamadı', String(id ?? ''));
    return null;
  }
  const canonical = a.id;
  const currently = watch.includes(canonical);
  const added = typeof force === 'boolean' ? force : !currently;
  if (added === currently) {
    showToast(added ? 'Zaten takip listesinde' : 'Zaten listede değil', a.name);
    return added;
  }
  const previous = watch;
  watch = added ? [...watch, canonical] : watch.filter((x) => x !== canonical);
  const result = save('watch', watch);
  if (result?.ok === false) {
    // Depolama hatasında kullanıcıya başarı toast'ı göstermek yerine in-memory
    // değişikliği geri al; böylece liste ve kalıcı kayıt birbirinden ayrılmaz.
    watch = previous;
    showToast('Takip listesi kaydedilemedi', result.reason === 'quota' ? 'Depolama kotası dolu.' : 'Depolama yazımı başarısız; değişiklik geri alındı.');
    return null;
  }
  // Takip listesi değiştiğinde AI'a giden eski toplu özet kullanılmasın.
  bulkCtx = null;
  if (hasChart()) header();
  showToast(added ? 'Takip listesine eklendi' : 'Listeden çıkarıldı', a.name);
  return added;
}

// ---------- Görünüm 1: Ana Ekran ----------
// Nabız kartları bir kez kurulur; 60 sn'lik yenilemede yalnızca metin güncellenir.
// Her turda DOM'u yeniden kurmak odaklanılmış öğeyi yok edip yatay şeridin
// kaydırma konumunu sıfırlıyordu (görünür "titreme").
const pulseEls = new Map();

function paintPulseCard(id) {
  const row = pulseEls.get(id);
  if (!row) return;
  const a = findAsset(id), q = tapeQuotes.get(id);
  if (q?.price != null) {
    const prev = Number(row.price.dataset.raw);
    const next = Number(q.price);
    if (Number.isFinite(prev) && prev !== next) flashQuote(row.price, next, prev);
    row.price.dataset.raw = String(q.price);
    row.price.textContent = fmtPrice(q.price, a);
    row.price.classList.remove('pending');
  }
  if (q?.change != null) {
    const down = q.change < 0;
    row.chg.textContent = pct(q.change);
    row.chg.className = `pc-chg ${down ? 'down' : 'up'}`;
    row.card.dataset.tone = down ? 'down' : 'up';
    row.spark.className = `pc-spark ${down ? 'down' : 'up'}`;
  }
}

function renderPulse() {
  const box = $('home-pulse');
  const built = box.childElementCount === TAPE.length && TAPE.every((id) => pulseEls.has(id));
  if (built) {
    for (const id of TAPE) paintPulseCard(id);
    return;
  }
  pulseEls.clear();
  box.replaceChildren(...TAPE.map((id) => {
    const a = findAsset(id);
    const q = tapeQuotes.get(id);
    const down = q?.change != null && q.change < 0;
    const pEl = el('span', {
      className: `pc-price${q?.price == null ? ' pending' : ''}`,
      textContent: q?.price != null ? fmtPrice(q.price, a) : '…',
    });
    if (q?.price != null) pEl.dataset.raw = String(q.price);
    const cEl = el('span', { className: `pc-chg ${q?.change != null ? (down ? 'down' : 'up') : ''}`, textContent: q?.change != null ? pct(q.change) : ' ' });
    const spark = el('span', { className: `pc-spark ${q?.change != null ? (down ? 'down' : 'up') : ''}` });
    const card = el('button', {
      type: 'button',
      className: 'pulse-card',
      dataset: { tone: q?.change != null ? (down ? 'down' : 'up') : '' },
      onclick: () => openAsset(id, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e))),
    },
    el('span', { className: 'pc-top' },
      el('span', { className: 'pc-name', textContent: TAPE_SHORT[a?.code] ?? a?.code ?? id }),
      cEl),
    pEl, spark);
    pulseEls.set(id, { card, price: pEl, chg: cEl, spark });
    // Ek ağ isteği yapılmaz: takip listesinin doldurduğu sparkCache yeniden kullanılır.
    const cached = sparkCache.get(id);
    if (cached && Date.now() - cached.at < 300_000) {
      const s = makeSparkSvg(cached.bars);
      if (s) spark.replaceChildren(s);
    }
    return card;
  }));
}

// Takip satırlarının önbelleğe aldığı mini grafikleri nabız kartlarına da yansıtır.
function paintPulseSparks() {
  for (const [id, row] of pulseEls) {
    if (row.spark.childElementCount) continue;
    const cached = sparkCache.get(id);
    const bars = cached && Date.now() - cached.at < 300_000 ? cached.bars : snapshotBars(id);
    if (!bars?.length) continue;
    const s = makeSparkSvg(bars);
    if (s) row.spark.replaceChildren(s);
  }
}

// "Açık Grafik" plakası da yalnız varlık değişince yeniden kurulur;
// fiyat/değişim metinleri yerinde güncellenir (DOM yeniden kurulmaz).
let resumeState = { key: '', strong: null, price: null, chg: null };
function renderResumeCard() {
  const slot = $('home-resume-slot');
  const lastId = recent[0] ?? activeAssetId;
  const a = findAsset(lastId);
  if (!a) { slot.replaceChildren(); resumeState = { key: '', strong: null, price: null, chg: null }; return; }
  const q = tapeQuotes.get(a.id);
  const paintQuote = (priceEl, chgEl) => {
    if (priceEl) priceEl.textContent = q?.price != null ? fmtPrice(q.price, a) : '—';
    if (chgEl) {
      const down = q?.change != null && q.change < 0;
      chgEl.textContent = q?.change != null ? pct(q.change) : '';
      chgEl.className = `resume-chg ${q?.change != null ? (down ? 'down' : 'up') : ''}`;
    }
  };
  if (resumeState.key === a.id && resumeState.strong?.isConnected) {
    paintQuote(resumeState.price, resumeState.chg);
    return;
  }
  const strongEl = el('strong', { textContent: shortCode(a) });
  const priceEl = el('span', { className: 'resume-price' });
  const chgEl = el('span', { className: 'resume-chg' });
  paintQuote(priceEl, chgEl);
  slot.replaceChildren(el('div', { className: 'resume-card' },
    el('button', {
      type: 'button',
      className: 'resume-main',
      onclick: () => openAsset(a.id, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e))),
    },
    el('span', { className: 'resume-kicker', textContent: 'Açık Grafik' }),
    strongEl,
    el('span', { className: 'resume-quote' }, priceEl, chgEl)),
    el('div', { className: 'resume-acts' },
      el('button', {
        type: 'button',
        className: 'resume-btn',
        textContent: 'Grafik',
        onclick: () => openAsset(a.id, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e))),
      }),
      el('button', {
        type: 'button',
        className: 'resume-btn ai',
        textContent: 'Analiz',
        onclick: () => {
          activeAssetId = a.id;
          syncAiAssetPill();
          goView('ai');
          submit(`${a.code} grafik analizi ve çizim`);
        },
      }))));
  resumeState = { key: a.id, strong: strongEl, price: priceEl, chg: chgEl };
}

// ---------- Günün Cetveli (ana ekran hero) ----------
// BIST 100 tek baskın odak: dev fiyat + büyütülmüş eğri + gün aralığı cetveli.
// Cetvel son günlük barın düşük/açılış/yüksek değerlerini kullanır; iğne
// güncel fiyatı aralıktaki konumuna yerleştirir (renkten bağımsız okuma).
const HERO_ID = TAPE[0];
let heroSparkKey = '';
async function paintHero() {
  const box = $('home-hero');
  if (!box) return;
  const a = findAsset(HERO_ID);
  if (!a) return;
  const q = tapeQuotes.get(HERO_ID);
  const priceEl = $('hero-price'), chgEl = $('hero-chg');
  priceEl.classList.toggle('pending', q?.price == null);
  $('hero-name').textContent = a.name;
  const dateEl = $('hero-date');
  if (dateEl && !dateEl.textContent) {
    const dTxt = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
    dateEl.textContent = dTxt.charAt(0).toUpperCase() + dTxt.slice(1);
  }
  if (q?.price != null) {
    const prev = Number(priceEl.dataset.raw), next = Number(q.price);
    if (Number.isFinite(prev) && prev !== next) flashQuote(priceEl, next, prev);
    priceEl.dataset.raw = String(q.price);
    priceEl.textContent = fmtPrice(q.price, a);
    priceEl.classList.remove('pending');
  }
  if (q?.change != null) {
    chgEl.textContent = pct(q.change);
    chgEl.className = `hero-chg ${q.change < 0 ? 'down' : 'up'}`;
  }
  box.hidden = false;
  const paintBars = (bars) => {
    if (!bars?.length) return false;
    const last = bars.at(-1);
    const key = `${bars.length}:${last.close}:${last.high}:${last.low}`;
    if (key !== heroSparkKey) {
      heroSparkKey = key;
      const svgEl = makeSparkSvg(bars);
      if (svgEl) $('hero-spark').replaceChildren(svgEl);
    }
    $('hero-lo').textContent = `Düşük ${fmtPrice(last.low, a)}`;
    $('hero-hi').textContent = `Yüksek ${fmtPrice(last.high, a)}`;
    return true;
  };
  let cached = sparkCache.get(HERO_ID);
  let painted = false;
  if (!cached || Date.now() - cached.at >= 300_000) {
    painted = paintBars(snapshotBars(HERO_ID));
    try {
      const bs = await barsOf(HERO_ID, 'D', 60);
      rememberSpark(HERO_ID, bs);
      cached = sparkCache.get(HERO_ID);
    } catch { /* sessiz */ }
  }
  painted = paintBars(cached?.bars) || painted;
  box.classList.toggle('no-data', !painted);
}
$('hero-open').onclick = () => openAsset(HERO_ID, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e)));

function renderHome() {
  paintHero().catch(() => {});
  renderPulse();
  renderResumeCard();
  $('home-watch-count').textContent = String(watch.length);
  const wl = $('home-watch');
  if (!watch.length) {
    wl.replaceChildren(el('div', { className: 'scan-empty' },
      el('strong', { textContent: 'Takip listen boş' }),
      el('p', { textContent: 'Piyasalar sekmesinden bir varlık seçip yıldızla listene ekleyebilirsin.' }),
      el('button', { type: 'button', className: 'btn main', textContent: 'Varlıkları keşfet', onclick: () => goView('markets') })));
    return;
  }
  wl.replaceChildren(...watch.map((id) => findAsset(id)).filter(Boolean).map((a) => makeWatchRow(a, { live: true })));
  sweepRowJobs();
}

$('home-search-btn').onclick = () => {
  goView('markets');
  setTimeout(() => $('markets-search').focus(), 40);
};
$('home-see-all').onclick = () => goView('markets');

// ---------- Görünüm 2: Piyasalar (BIST 30 / 50 Radar & İndikatör Tarayıcı) ----------
function initRadarPresets() {
  const box = $('radar-presets');
  if (!box || box.childElementCount) return;
  for (const [id, lbl] of PRESETS) {
    const b = el('button', {
      type: 'button',
      textContent: lbl,
      onclick: () => {
        scanPreset = id;
        for (const x of box.querySelectorAll('button')) x.setAttribute('aria-selected', String(x === b));
        renderMarkets();
      },
    });
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(id === scanPreset));
    box.append(b);
  }
}

function customFilterValues() {
  return {
    minRsi: $('cf-min-rsi')?.value ?? '',
    maxRsi: $('cf-max-rsi')?.value ?? '',
    minVol: $('cf-min-vol')?.value ?? '',
    minScore: $('cf-min-score')?.value ?? '',
  };
}

function renderBreadth(rows) {
  const wrap = $('scan-breadth');
  if (!rows?.length) { wrap.hidden = true; return; }
  const b = scanBreadth(rows);
  const pctOf = (n) => `${((n / Math.max(1, b.total)) * 100).toFixed(0)}%`;
  const extra = [
    b.tavan ? `${b.tavan} tavan` : '',
    b.taban ? `${b.taban} taban` : '',
  ].filter(Boolean).join(' · ') || `${b.flat} yatay`;
  const totalN = Math.max(1, b.total);
  const upP = (b.up / totalN) * 100, flatP = (b.flat / totalN) * 100, downP = (b.down / totalN) * 100;
  wrap.replaceChildren(
    el('div', { className: 'breadth-labels' },
      el('span', { className: 'up', textContent: `↑ ${b.up} · ${pctOf(b.up)}` }),
      el('span', { className: 'hub-meta', textContent: extra }),
      el('span', { className: 'down', textContent: `↓ ${b.down} · ${pctOf(b.down)}` })),
    el('div', { className: 'breadth-segments', 'aria-hidden': 'true' },
      el('i', { className: 'b-up', style: `width:${upP.toFixed(1)}%` }),
      el('i', { className: 'b-flat', style: `width:${flatP.toFixed(1)}%` }),
      el('i', { className: 'b-down', style: `width:${downP.toFixed(1)}%` })) );
  wrap.hidden = false;
}

function makeRadarRow(r, rank = null) {
  const a = findAsset(r.id);
  const chgCls = r.gunluk == null ? '' : r.gunluk < 0 ? 'down' : 'up';
  // Etiket yığını yerine yalnızca istisna durumları rozetlenir;
  // RSI ve hacim aşağıda hizalı sayısal kolonlarda okunur.
  const tags = [];
  if (r.isTavan) tags.push(el('span', { className: 'rtag up', textContent: 'Tavan' }));
  if (r.isTaban) tags.push(el('span', { className: 'rtag down', textContent: 'Taban' }));
  if (r.emaBull === true) tags.push(el('span', { className: 'rtag up', textContent: 'EMA+' }));
  if (r.sikisma) tags.push(el('span', { className: 'rtag ai', textContent: 'Sıkışma' }));

  const scoreTone = r.skor == null ? 'mid' : r.skor >= 65 ? 'up' : r.skor <= 40 ? 'down' : 'mid';
  const score = el('div', { className: `radar-score ${scoreTone}` },
    rank != null ? el('span', { className: 'radar-rank', textContent: String(rank).padStart(2, '0') }) : null,
    el('span', { className: 'radar-score-val', textContent: r.skor != null ? String(r.skor) : '–' }),
    el('span', { className: 'radar-score-track' },
      el('i', { style: `width:${Math.max(0, Math.min(100, r.skor ?? 0))}%;background:var(--${scoreTone === 'up' ? 'up' : scoreTone === 'down' ? 'down' : 'accent'})` })));

  const rsiTone = r.rsi14 == null ? '' : r.rsi14 < 35 ? 'up' : r.rsi14 > 70 ? 'down' : '';
  const rsiMetric = el('div', { className: 'rmetric', title: '14 günlük göreli güç endeksi' },
    el('span', { textContent: 'RSI' }),
    el('strong', { className: rsiTone, textContent: r.rsi14 != null ? String(r.rsi14) : '–' }),
    el('i', {}, el('b', { style: `width:${r.rsi14 != null ? Math.max(0, Math.min(100, r.rsi14)) : 0}%;background:var(--${rsiTone || 'ai'})` })));
  const volMetric = el('div', { className: 'rmetric', title: '20 günlük ortalama hacme oran' },
    el('span', { textContent: 'HACİM' }),
    el('strong', { className: r.hacimKati != null && r.hacimKati >= 1.5 ? 'warn' : '', textContent: r.hacimKati != null ? `${num(r.hacimKati, 1)}×` : '–' }),
    el('i', {}, el('b', { style: `width:${r.hacimKati != null ? Math.max(0, Math.min(100, (r.hacimKati / 3) * 100)) : 0}%;background:var(--${r.hacimKati != null && r.hacimKati >= 1.5 ? 'accent' : 'ai'})` })));

  const starBtn = el('button', {
    type: 'button',
    className: 'wrow-star',
    ariaLabel: watch.includes(r.id) ? `${r.name} listeden çıkar` : `${r.name} takip listesine ekle`,
    onclick: (e) => {
      e.stopPropagation();
      toggleWatch(r.id);
      starBtn.setAttribute('aria-pressed', String(watch.includes(r.id)));
    },
  }, svg(ICONS.star));
  starBtn.setAttribute('aria-pressed', String(watch.includes(r.id)));

  const mainBtn = el('button', {
    type: 'button',
    className: 'wrow-main',
    onclick: () => openAsset(r.id, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e))),
  },
  score,
  el('span', { className: 'wrow-id' },
    el('strong', { textContent: r.code }),
    el('small', { textContent: r.name }),
    tags.length ? el('span', { className: 'rrow-tags' }, ...tags) : null),
  el('span', { className: 'radar-metrics' }, rsiMetric, volMetric),
  el('span', { className: 'wrow-num' },
    el('strong', { textContent: a ? fmtPrice(r.fiyat, a) : num(r.fiyat) }),
    el('span', { className: `chg-pill ${chgCls}`, textContent: r.gunluk != null ? pct(r.gunluk) : '–' })));

  return el('div', { className: 'wrow radar-row', dataset: { code: r.code } }, mainBtn, starBtn);
}

async function runRadarScan(universe = scanUniv, { force = true, notify = true } = {}) {
  if (scanRunning) return scanState;
  scanUniv = universe;
  scanError = null;
  for (const b of document.querySelectorAll('[data-univ]')) b.setAttribute('aria-pressed', String(b.dataset.univ === universe));
  scanRunning = true;
  const ac = new AbortController();
  scanAbort = ac;
  $('btn-scan-run').disabled = true;
  $('scan-progress').hidden = false;
  $('scan-prog-fill').style.width = '0%';
  $('scan-prog-txt').textContent = `${UNIVERSES[universe].label} taranıyor…`;
  // Açılıştaki arka plan taraması listede yükleme durumunu da gösterir.
  renderMarkets();
  let completed = null;
  try {
    const res = await scanUniverse(universe, {
      force,
      signal: ac.signal,
      onProgress: ({ done, total, code }) => {
        $('scan-prog-fill').style.width = `${Math.round((done / total) * 100)}%`;
        $('scan-prog-txt').textContent = `${done}/${total} · ${code} hesaplanıyor…`;
      },
    });
    if (!res.rows?.length) throw new Error('Piyasa verisi alınamadı. Bağlantınızı kontrol edip tekrar deneyin.');
    completed = res;
    scanCacheScope = 'local';
    scanState = res;
    scanError = null;
  } catch (e) {
    scanError = e?.name === 'AbortError' ? 'Tarama durduruldu.' : humanizeError(e, 'Tarama tamamlanamadı. Tekrar deneyin.');
  } finally {
    scanRunning = false;
    scanAbort = null;
    $('btn-scan-run').disabled = false;
    $('scan-progress').hidden = true;
    // Yükleme/hatayı render ederken scanRunning=false olmalıdır.
    renderMarkets();
  }
  if (notify) {
    if (scanError) showToast(scanError === 'Tarama durduruldu.' ? 'Tarama durduruldu' : 'Tarama hatası', scanError);
    else if (completed) showToast(`${completed.label} tarandı`, `${completed.rows.length} hisse analiz edildi`);
  }
  return scanState;
}

function renderMarketDashboard(rows) {
  const wrap = $('markets-dashboard');
  if (!wrap) return;
  if (!rows?.length) { wrap.replaceChildren(); wrap.hidden = true; return; }
  const rising = rows.filter((row) => Number(row.gunluk) > 0).length;
  const oversold = rows.filter((row) => row.rsi14 != null && row.rsi14 <= PRESET_CONFIG.oversoldRsi).length;
  const volume = rows.filter((row) => Number(row.hacimKati) >= PRESET_CONFIG.volumeRatio).length;
  const stat = (label, value, preset, tone = '') => {
    const button = el('button', {
      type: 'button', className: `market-stat ${tone}`,
      onclick: () => {
      scanPreset = preset;
      for (const button of document.querySelectorAll('#radar-presets button')) {
        button.setAttribute('aria-selected', String(button.textContent === (PRESETS.find(([id]) => id === preset)?.[1] ?? '')));
      }
      for (const b of document.querySelectorAll('.market-stat')) b.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-pressed', 'true');
      renderMarkets();
    },
    }, el('strong', { textContent: String(value) }), el('span', { textContent: label }));
    button.setAttribute('aria-pressed', String(scanPreset === preset));
    return button;
  };
  wrap.replaceChildren(
    el('div', { className: 'market-metrics' },
      stat('taranan hisse', rows.length, 'all'),
      stat('yükselen', rising, 'gainers', 'up'),
      stat(`RSI ≤ ${PRESET_CONFIG.oversoldRsi}`, oversold, 'oversold', 'ai'),
      stat(`hacim ≥ ${String(PRESET_CONFIG.volumeRatio).replace('.', ',')}×`, volume, 'volume')),
    el('div', { className: 'market-dashboard-note', textContent: scanState?.source === 'cloud' ? 'Bulut taraması · sunucu sonuçları' : 'Yerel tarama · kapanmış günlük barlar' }),
  );
  wrap.hidden = false;
}

async function ensureMarketsScan({ force = false, notify = false } = {}) {
  if (scanRunning) return scanState;
  const cached = loadScanCache(scanUniv, undefined, scanCacheScope);
  if (cached && !force) {
    scanState = cached;
    scanError = null;
    renderMarkets();
    return cached;
  }
  // Başarısız otomatik taramayı her sekme açılışında tekrar ağ trafiğine
  // sokma; kullanıcı açıkça "Tekrar tara" derse yeniden dener.
  if (scanError && !force) return scanState;
  // Açılıştaki tarama arka plan işlemidir; AI/home ekranında toast
  // göstermez. Kullanıcı "Yenile"/ "Tekrar tara" ile açıkça istediğinde bildirir.
  return runRadarScan(scanUniv, { force, notify });
}


// Piyasalar filtre durumu (02.01.2027): evren, ön ayar, arama ve özel filtre değerleri
// uygulama yeniden açılınca da korunur. Geçersiz/bozuk kayıtlar varsayılana düşer.
const RADAR_PREF_KEY = 'radarPrefs';
let radarPrefsRestored = false;
function restoreRadarPrefs() {
  const p = load(RADAR_PREF_KEY, null);
  if (!p || typeof p !== 'object') return;
  if (p.univ === 'bist30' || p.univ === 'bist50') {
    scanUniv = p.univ;
    for (const x of document.querySelectorAll('[data-univ]')) x.setAttribute('aria-pressed', String(x.dataset.univ === scanUniv));
  }
  if (PRESETS.some(([id]) => id === p.preset)) scanPreset = p.preset;
  if (typeof p.search === 'string') $('markets-search').value = p.search.slice(0, 60);
  const cf = p.cf && typeof p.cf === 'object' ? p.cf : {};
  for (const [id, key] of [['cf-min-rsi', 'minRsi'], ['cf-max-rsi', 'maxRsi'], ['cf-min-vol', 'minVol'], ['cf-min-score', 'minScore']]) {
    $(id).value = typeof cf[key] === 'string' ? cf[key].slice(0, 12) : '';
  }
  if (p.cfOpen === true) {
    $('custom-filter-panel').hidden = false;
    $('btn-custom-filter').setAttribute('aria-expanded', 'true');
  }
}
let lastRadarPrefJson = '';
function saveRadarPrefs() {
  const prefs = {
    univ: scanUniv, preset: scanPreset, search: $('markets-search')?.value ?? '',
    cf: customFilterValues(), cfOpen: !$('custom-filter-panel')?.hidden,
  };
  // Değişmeyen tercihler yeniden yazılmaz (arama tuşlarında gereksiz depolama yazımı önlenir).
  const json = JSON.stringify(prefs);
  if (json === lastRadarPrefJson) return;
  lastRadarPrefJson = json;
  saveStorage(RADAR_PREF_KEY, prefs);
}

function renderMarkets() {
  if (!radarPrefsRestored) { radarPrefsRestored = true; restoreRadarPrefs(); }
  saveRadarPrefs();
  initRadarPresets();
  const q = plain($('markets-search').value.trim());
  $('markets-clear').hidden = !q;
  $('radar-controls').hidden = Boolean(q);
  const box = $('markets-list');
  $('markets-dashboard').hidden = true;

  // Arama yazıldığında TÜM 630+ hisse / emtia / döviz anında listelenir
  if (q) {
    const starts = ALL_ASSETS.filter((s) => plain(s.code).startsWith(q));
    const rest = ALL_ASSETS.filter((s) => !plain(s.code).startsWith(q) && (plain(s.name).includes(q) || assetsMentioned($('markets-search').value).includes(s.id)));
    const seen = new Set();
    const hits = [...starts, ...rest].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, 50);
    if (!hits.length) {
      box.replaceChildren(emptyState('Eşleşen varlık bulunamadı', 'Kodu (ör. THYAO) veya adı (ör. altın) kontrol edin.'));
      return;
    }
    box.replaceChildren(...hits.map((a, i) => makeWatchRow(a, { live: i < 16 })));
    return;
  }

  // Radar modu: taze önbellek varsa hazır gösterilir; yoksa otomatik tarama
  // başlatılır. Yükleme ve hata, boş liste gibi görünmez.
  const cached = scanState?.universe === scanUniv
    ? scanState
    : loadScanCache(scanUniv, undefined, scanCacheScope);
  if (cached) scanState = cached;
  const hasRows = scanState?.universe === scanUniv && scanState.rows?.length;
  if (!hasRows) {
    $('markets-dashboard').hidden = true;
    $('scan-breadth').hidden = true;
    if (scanRunning) {
      $('scan-meta').textContent = `${UNIVERSES[scanUniv].label} taranıyor…`;
      $('btn-scan-run').textContent = 'Taranıyor';
      box.replaceChildren(el('div', { className: 'scan-empty scan-loading', role: 'status' },
        el('strong', { textContent: `${UNIVERSES[scanUniv].label} İndikatör Radarı` }),
        el('p', { textContent: 'Günlük barlar alınıyor ve teknik göstergeler hesaplanıyor. Lütfen bekleyin.' })));
      return;
    }
    if (scanError) {
      $('scan-meta').textContent = `${UNIVERSES[scanUniv].label} · tarama tamamlanamadı`;
      $('btn-scan-run').textContent = 'Tekrar tara';
      box.replaceChildren(el('div', { className: 'scan-empty scan-error', role: 'alert' },
        el('strong', { textContent: 'Tarama tamamlanamadı' }),
        el('p', { textContent: scanError }),
        el('button', { type: 'button', className: 'btn main', textContent: 'Tekrar tara', onclick: () => runRadarScan(scanUniv, { force: true }) })));
      return;
    }
    $('scan-meta').textContent = `${UNIVERSES[scanUniv].label} hazır · otomatik tarama bekleniyor`;
    $('btn-scan-run').textContent = 'Tara';
    box.replaceChildren(el('div', { className: 'scan-empty' },
      el('strong', { textContent: `${UNIVERSES[scanUniv].label} İndikatör Radarı` }),
      el('p', { textContent: 'Tek dokunuşla tavan/dip, hacim patlaması, RSI aşırı satım, EMA kesişimi, Bollinger sıkışması ve teknik skor taraması yapar.' }),
      el('button', { type: 'button', className: 'btn main', textContent: `${UNIVERSES[scanUniv].label} Tara`, onclick: () => runRadarScan(scanUniv) })));
    return;
  }

  $('btn-scan-run').textContent = scanRunning ? 'Yenileniyor…' : 'Yenile';
  renderMarketDashboard(scanState.rows);
  const mins = Math.max(0, Math.round((Date.now() - scanState.at) / 60_000));
  const filtered = filterScanRows(scanState.rows, scanPreset, customFilterValues());
  $('scan-meta').textContent = `${scanState.label} · ${filtered.length}/${scanState.rows.length} hisse · ${mins === 0 ? 'az önce' : `${mins} dk önce`}`;
  renderBreadth(scanState.rows);
  const errorNotice = scanError ? el('p', { className: 'note err', role: 'alert', textContent: `Yenileme hatası: ${scanError}` }) : null;

  if (!filtered.length) {
    box.replaceChildren(...(errorNotice ? [errorNotice] : []), el('p', { className: 'note', style: 'text-align:center;padding:24px 8px', textContent: 'Bu filtreye uyan hisse bulunamadı. Filtreleri gevşetebilir veya sıfırlayabilirsin.' }));
    return;
  }
  box.replaceChildren(...(errorNotice ? [errorNotice] : []), ...filtered.map((r, i) => makeRadarRow(r, i + 1)));
}

$('markets-search').oninput = renderMarkets;
$('markets-clear').onclick = () => { $('markets-search').value = ''; renderMarkets(); $('markets-search').focus(); };
for (const b of document.querySelectorAll('[data-univ]')) {
  b.onclick = () => {
    scanUniv = b.dataset.univ;
    scanCacheScope = 'local';
    scanError = null;
    for (const x of document.querySelectorAll('[data-univ]')) x.setAttribute('aria-pressed', String(x === b));
    scanState = loadScanCache(scanUniv, undefined, 'local');
    renderMarkets();
    ensureMarketsScan().catch((error) => showToast('Tarama başlatılamadı', humanizeError(error)));
  };
}
$('btn-scan-run').onclick = () => runRadarScan(scanUniv, { force: true });

// v7.7 bulut taraması (P1-6): cihaz-içi taramanın yanına worker preset taraması.
// Sonuçlar yerel tarama önbelleğine yazılır; böylece liste kalıcı görünür.
$('btn-scan-cloud')?.addEventListener('click', async (ev) => {
  const btn = ev.currentTarget;
  const cfg = cfgFrom(settings);
  if (!cfg) { showToast('Bulut taraması için önce Ayarlar → MCP Köprüsü adres/token girin.'); return; }
  const cf = customFilterValues();
  const numOrNull = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  const args = {
    universe: scanUniv, preset: scanPreset, timeframe: 'D', limit: 30,
    minRsi: numOrNull(cf.minRsi), maxRsi: numOrNull(cf.maxRsi),
    minVolumeRatio: numOrNull(cf.minVol), minScore: numOrNull(cf.minScore),
  };
  Object.keys(args).forEach((k) => { if (args[k] == null) delete args[k]; });
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Bulut taranıyor…';
  try {
    const data = await restTool(cfg, 'scan_bist', args);
    const rawRows = Array.isArray(data?.rows) ? data.rows : (Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []));
    const rows = cloudRowsToLocal(rawRows);
    if (!rows.length) {
      showToast(rawRows.length ? 'Bulut yanıtı bilinen varlık içermedi.' : 'Bu preset için sonuç yok; önceki liste korundu.');
      return;
    }
    scanCacheScope = 'cloud';
    scanState = {
      universe: scanUniv, label: `${UNIVERSES[scanUniv].label} (bulut)`, rows, at: Date.now(),
      source: 'cloud', timeframe: data?.timeframe ?? 'D', preset: scanPreset,
    };
    saveScanCache(scanUniv, scanState, 'cloud');
    scanError = null;
    renderMarkets();
    showToast('Bulut taraması tamam', `${rows.length} hisse bulut sunucusundan geldi`);
  } catch (e) {
    showToast('Bulut taraması hatası', humanizeError(e));
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
});
$('btn-scan-stop').onclick = () => scanAbort?.abort();
$('btn-custom-filter').onclick = () => {
  const p = $('custom-filter-panel');
  const open = p.hidden;
  p.hidden = !open;
  $('btn-custom-filter').setAttribute('aria-expanded', String(open));
  saveRadarPrefs();
};
for (const id of ['cf-min-rsi', 'cf-max-rsi', 'cf-min-vol', 'cf-min-score']) $(id).oninput = renderMarkets;
$('btn-cf-reset').onclick = () => {
  for (const id of ['cf-min-rsi', 'cf-max-rsi', 'cf-min-vol', 'cf-min-score']) $(id).value = '';
  scanPreset = 'all';
  for (const x of document.querySelectorAll('#radar-presets button')) x.setAttribute('aria-selected', String(x.textContent === 'Tümü'));
  renderMarkets();
};
$('btn-scan-ai').onclick = () => {
  const uLabel = UNIVERSES[scanUniv].label;
  const presetLabel = PRESETS.find(([k]) => k === scanPreset)?.[1] ?? 'Genel';
  goView('ai');
  submit(`${uLabel} hisselerini tara (${presetLabel} filtresiyle) ve en iyi 5 adayı gerekçeleriyle öner`);
};

function renderOpportunityCards(picks, rowsByCode, summary = '', meta = '') {
  const wrap = el('div', { className: 'msg card-msg' });
  wrap.append(el('div', { className: 'card-kicker', textContent: 'Radar · AI Fırsat Seçimi' }));
  if (summary) wrap.append(el('p', { style: 'margin:0 0 6px;font-size:12.5px;color:var(--text-2)', textContent: summary }));
  const list = el('div', { className: 'pick-list' });
  for (const pk of picks.slice(0, 5)) {
    const row = rowsByCode.get(String(pk.code ?? '').toUpperCase());
    if (!row) continue;
    const chgCls = row.gunluk == null ? '' : row.gunluk < 0 ? 'down' : 'up';
    list.append(el('div', { className: 'pick-card' },
      el('div', { className: 'pick-head' },
        el('strong', { textContent: `${row.code} · ${row.name}` }),
        el('span', { className: `chg-pill ${chgCls}`, textContent: `${row.gunluk != null ? pct(row.gunluk) : '–'} · Skor ${row.skor ?? '–'}` })),
      el('div', { className: 'pick-reason', textContent: pk.reason || `RSI ${row.rsi14 ?? '–'}, Hacim ${row.hacimKati != null ? `${num(row.hacimKati, 1)}×` : '–'}.` }),
      el('div', { className: 'pick-meta', textContent: [pk.level || (row.destek ? `D ${row.destek} / R ${row.direnc ?? '–'}` : ''), pk.risk ? `Risk: ${pk.risk}` : ''].filter(Boolean).join(' · ') }),
      el('button', {
        type: 'button',
        className: 'pick-cta',
        textContent: 'Grafiği Aç & Çiz →',
        onclick: async () => {
          try {
            await openAsset(row.id, { switchToChart: true });
            await submit(`${row.code} destek ve direnç çiz`);
          } catch (error) {
            showToast('Grafik açılamadı', humanizeError(error));
          }
        },
      })));
  }
  wrap.append(list);
  if (meta) wrap.append(el('div', { className: 'msg-meta' }, el('span', { textContent: meta })));
  activeLogEl().append(wrap);
  scrollChatEnd();
}

async function runAiStockPicker(query, signal = null) {
  const univ = detectUniverse(query);
  const uLabel = UNIVERSES[univ].label;
  const bar = makeOrchBar(() => currentAbort?.abort());
  const t0 = Date.now();
  try {
    // 1) Önbellek yoksa otomatik tarama başlat!
    let data = loadScanCache(univ, undefined, 'local');
    scanUniv = univ;
    scanCacheScope = 'local';
    if (!data) {
      bar.update({ step: 1, total: 3, label: `${uLabel} taranıyor…` });
      data = await scanUniverse(univ, {
        signal,
        onProgress: ({ done, total, code }) => bar.update({ step: 1, total: 3, label: `${uLabel} taranıyor (${done}/${total}) · ${code}` }),
      });
    } else {
      bar.update({ step: 1, total: 3, label: `${uLabel} önbellekten alındı (${data.rows.length} hisse)` });
    }
    scanState = data;
    scanError = null;
    if (signal?.aborted) { bar.stop(); return; }

    // 2) Kodla filtrelenmiş ilk 12 adayı çıkar
    bar.update({ step: 2, total: 3, label: 'En güçlü adaylar filtreleniyor…' });
    const filtered = filterScanRows(data.rows, 'all', customFilterValues());
    const shortlist = shortlistForAi(filtered.length ? filtered : data.rows, query, 12);
    const byCode = new Map(data.rows.map((r) => [r.code.toUpperCase(), r]));

    // 3) AI bağlıysa derin modele sor; bağlı değilse yerel ilk 5 adayı kartlarla göster
    const directConfigured = Boolean(ai.baseUrl(settings.url) && (settings.key || !isApp));
    let canUseAi = directConfigured;
    if (!canUseAi && !isApp) {
      if (previewProxyAvailable == null) previewProxyAvailable = await ai.probePreviewStatus();
      canUseAi = previewProxyAvailable;
    }

    if (!canUseAi) {
      bar.stop();
      const picks = shortlist.slice(0, 5).map((s) => ({
        code: s.kod,
        reason: `RSI ${s.rsi14 ?? '–'}, Hacim ${s.hacimKati != null ? `${num(s.hacimKati, 1)}×` : '–'}, EMA ${s.emaBull ? 'pozitif' : 'zayıf'}, yapı ${s.yapi}.`,
        level: s.destek ? `D ${s.destek} / R ${s.direnc ?? '–'}` : '',
        risk: s.rsi14 > 70 ? 'Aşırı alım bölgesinde' : s.sikisma ? 'Kırılım yönü teyidi beklenir' : 'Yatırım tavsiyesi değildir',
      }));
      renderOpportunityCards(picks, byCode, `${uLabel} içinden kodla süzülen ilk 5 aday (AI bağlı olmadığı için yerel sıralandı).`, `Yerel tarama · ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} sn`);
      return;
    }

    bar.update({ step: 3, total: 3, label: 'AI en iyi 5 adayı seçiyor…' });
    const r = await ai.ask({
      settings,
      model: 'deep',
      text: `KULLANICI İSTEĞİ: ${query}\nADAYLAR (${shortlist.length} hisse, gerçek verilerle filtrelendi):\n${JSON.stringify(shortlist)}`,
      context: { evren: uLabel, tarananSayi: data.rows.length },
      systemOverride: PICKER_SYSTEM,
      depth: settings.depth ?? 'deep',
    });
    bar.stop();
    const parsed = extractJson(r.text);
    const validPicks = (Array.isArray(parsed?.picks) ? parsed.picks : []).filter((p) => byCode.has(String(p.code ?? '').toUpperCase()));
    const summary = String(r.text ?? '').replace(/```json[\s\S]*?```/gi, '').trim();
    const meta = `${ai.modelLabel(r.model || 'deep')} · ${uLabel} · ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} sn`;
    if (validPicks.length) {
      renderOpportunityCards(validPicks, byCode, summary, meta);
    } else {
      const fallback = shortlist.slice(0, 5).map((s) => ({ code: s.kod, reason: `RSI ${s.rsi14 ?? '–'}, Skor ${s.skor ?? '–'}.` }));
      renderOpportunityCards(fallback, byCode, summary || `${uLabel} öne çıkan adaylar.`, meta);
    }
  } catch (e) {
    bar.stop();
    if (e?.name === 'AbortError') say('Tarama durduruldu.', 'note');
    else say(humanizeError(e, 'Tarama sırasında hata oluştu.'), 'err');
  }
}

// ---------- Görünüm 3: AI Asistan ----------
function syncAiAssetPill() {
  const a = findAsset(assetId());
  $('ai-asset-code').textContent = a ? shortCode(a) : ticker();
}
function showAssetPicker(onPick) {
  const box = el('input', { type: 'search', placeholder: 'Varlık seç (ör. THYAO, altın, dolar)…', ariaLabel: 'Varlık ara' });
  const list = el('div');
  const rowOf = (a, tag) => el('button', {
    type: 'button',
    className: 'row',
    onclick: () => { sheet.close(); onPick(a); },
  }, avIcon(a), el('span', { className: 'grow' }, el('strong', { textContent: shortCode(a) }), el('small', { textContent: a.name })),
    ...(tag ? [el('span', { className: 's-badge', textContent: tag })] : []), svg(ICONS.chevron));
  let remoteTimer = null;
  let remoteSeq = 0;
  const draw = () => {
    const q = plain(box.value.trim());
    const pool = q ? ALL_ASSETS.filter((a) => plain(a.code).includes(q) || plain(a.name).includes(q)).slice(0, 40) : [...new Set([...watch, ...TAPE])].map((id) => findAsset(id)).filter(Boolean);
    if (q) {
      list.replaceChildren(...pool.map((a) => rowOf(a)));
    } else {
      // Boş sorgu: önce son görüntülenen varlıklar (grafikten hızlı geçiş), sonra takip/piyasa.
      const recentRows = recent.map((id) => findAsset(id)).filter(Boolean).slice(0, 6);
      const recentIds = new Set(recentRows.map((a) => a.id));
      const rest = pool.filter((a) => !recentIds.has(a.id));
      list.replaceChildren(
        ...(recentRows.length ? [el('p', { className: 'pad note', textContent: 'Son görüntülenen' }), ...recentRows.map((a) => rowOf(a, a.id === activeAssetId ? 'Açık' : ''))] : []),
        ...(rest.length ? [el('p', { className: 'pad note', textContent: 'Takip listesi ve piyasa' }), ...rest.map((a) => rowOf(a))] : []),
      );
    }
    // v7.7 canlı arama (P0-4): yerel liste anında; worker kataloğu (630+) geriden eklenir.
    const cfg = cfgFrom(settings);
    if (q && box.value.trim().length >= 2 && cfg) {
      const seq = ++remoteSeq;
      clearTimeout(remoteTimer);
      remoteTimer = setTimeout(async () => {
        try {
          const rows = await restSearch(cfg, box.value.trim(), 20);
          if (seq !== remoteSeq || !sheet.open) return;
          const seen = new Set(pool.map((a) => a.id));
          const extra = [];
          for (const r of rows) {
            const id = r.id ?? `${r.market ?? 'BIST'}:${r.code}`;
            if (!id || seen.has(id)) continue;
            seen.add(id);
            extra.push(findAsset(id) ?? { id, code: r.code, name: r.name ?? r.code, market: r.market ?? 'BIST', kind: r.type ?? 'stock', currency: r.currency ?? 'TRY', decimals: 2 });
          }
          if (extra.length) {
            list.append(el('p', { className: 'pad note', textContent: 'Bulut sonuçları · sunucu kataloğu' }), ...extra.map((a) => rowOf(a, '☁')));
          }
        } catch { /* yerel sonuçlar kalır */ }
      }, 350);
    }
  };
  box.oninput = draw;
  draw();
  show('Varlık Seç', el('div', { className: 'find' }, box), list);
  setTimeout(() => box.focus(), 50);
}
$('ai-asset-pill').onclick = () => showAssetPicker(async (a) => {
  activeAssetId = a.id;
  save('lastAsset', a.id);
  recordRecent(a.id);
  if (hasChart()) { ws.active.setSymbol(a.id); }
  mtfCtx = null;
  syncAiAssetPill();
  showToast('Analiz varlığı değişti', a.name);
});
$('btn-ai-open-chart').onclick = () => openAsset(assetId(), { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e)));

// ---------- Grafik Üst Satır, Tape & #mbar ----------
let day = { key: null };
async function header() {
  if (!hasChart()) return;
  const id = assetId(), a = asset();
  $('t-code').textContent = a ? shortCode(a) : ticker();
  $('t-name').textContent = a?.name ?? '';
  $('btn-star').setAttribute('aria-pressed', String(watch.includes(id)));
  $('btn-star').setAttribute('aria-label', watch.includes(id) ? 'Takip listesinden çıkar' : 'Takip listesine ekle');
  if (day.key === id && Date.now() - day.at < 25_000) return;
  if (day.key !== id) { $('t-price').textContent = ''; $('t-chg').textContent = ''; $('t-score').hidden = true; const so = $('t-ohlc'); if (so) so.hidden = true; }
  day = { key: id, at: Date.now() };
  try {
    const q = await quoteAsset(id);
    tapeQuotes.set(id, q);
    if (assetId() === id) paint($('t-price'), $('t-chg'), q, a);
  } catch { /* sessiz */ }
  refreshHeaderScore();
}
// Son mum özeti şeridi: Vela legend'ının üstüne binmeden chrome'da yaşar.
function paintOhlcStrip(id) {
  const strip = $('t-ohlc');
  if (!strip) return;
  const bs = bars();
  if (!bs?.length) { strip.hidden = true; return; }
  const b = bs.at(-1);
  const a = findAsset(id);
  const vol = b.volume ? (b.volume >= 1e6 ? `${num(b.volume / 1e6, 1)}M` : b.volume >= 1e3 ? `${num(b.volume / 1e3, 1)}B` : String(Math.round(b.volume))) : '–';
  const cell = (k, full, v) => `<span title="${full}">${k} <b>${v}</b></span>`;
  strip.innerHTML = cell('A', 'Açılış', fmtPrice(b.open, a)) + cell('Y', 'Yüksek', fmtPrice(b.high, a)) + cell('D', 'Düşük', fmtPrice(b.low, a)) + cell('K', 'Kapanış', fmtPrice(b.close, a)) + cell('Hac', 'Hacim', vol);
  strip.hidden = false;
}
async function refreshHeaderScore() {
  if (!hasChart()) return;
  const id = assetId();
  try {
    await ready();
    if (assetId() !== id) return;
    paintOhlcStrip(id);
    const sc = scorecard(bars());
    const pill = $('t-score');
    if (!sc) { pill.hidden = true; return; }
    pill.replaceChildren(el('span', { className: 'sc-lbl', textContent: 'Skor ' }), el('span', { textContent: String(sc.score) }));
    pill.title = `Teknik skor: ${sc.score}/100 (${sc.label})`;
    pill.className = sc.tone;
    pill.hidden = false;
  } catch { $('t-score').hidden = true; }
}
function paint(p, c, q, a = asset()) {
  // Fiyat gelmediyse eski değeri "canlı" gibi bırakmak yanıltıcıydı.
  if (q?.price == null) {
    p.textContent = '–';
    if (c) { c.textContent = ''; c.className = ''; }
    return;
  }
  const prevPrice = Number(p.dataset.raw);
  const nextPrice = Number(q.price);
  if (Number.isFinite(prevPrice) && prevPrice !== nextPrice) flashQuote(p, nextPrice, prevPrice);
  p.dataset.raw = String(q.price);
  p.textContent = a ? fmtPrice(q.price, a) : num(q.price);
  if (q.change != null) { c.textContent = pct(q.change); c.className = q.change < 0 ? 'down' : 'up'; }
  else if (c) { c.textContent = ''; c.className = ''; }
}
$('ticker').onclick = () => showAssetPicker((a) => openAsset(a.id, { switchToChart: true }).catch((e) => showToast('Hata', humanizeError(e))));
$('t-score').onclick = () => {
  // v7.7: Worker yapılandırıldıysa zengin analiz kartı; değilse yerel skor anlatımı.
  if (cfgFrom(settings)) showAnalysis().catch((e) => showToast('Analiz hatası', humanizeError(e)));
  else submit('Teknik skorumu göster');
};
$('btn-star').onclick = () => toggleWatch(assetId());

// #mbar (Seçenek A: Vela'nın çift mobil barını gizleyip Borsam tek çubuğunu kullanır)
function syncMbar() {
  const cur = tf();
  for (const b of document.querySelectorAll('#mbar [data-tf]')) {
    b.setAttribute('aria-pressed', String(b.dataset.tf === cur));
  }
  $('btn-mbar-pen')?.setAttribute('aria-pressed', String(penArmed));
}
for (const b of document.querySelectorAll('#mbar [data-tf]')) {
  b.onclick = async () => {
    const next = b.dataset.tf;
    activeTf = next;
    if (hasChart() && next !== tf()) {
      ws.active.setTimeframe({ D: '1D', M: '1M' }[next] ?? next);
      await arrive(() => tf() === next);
    }
    syncMbar();
  };
}
$('btn-mbar-pen').onclick = () => {
  if (!hasChart()) return;
  if (touchDrawings?.activeTool) {
    touchDrawings.disarm();
    showToast('Seçim moduna dönüldü');
    return;
  }
  showDraw();
};
$('btn-mbar-undo').onclick = async () => {
  if (!hasChart()) return;
  try {
    await executeManualDrawingOperation({ method: 'undo_drawing' }, () => auto.undo());
    showToast('Son çizim geri alındı');
  } catch (error) { showToast('Geri alma başarısız', humanizeError(error)); }
};
$('btn-mbar-style')?.addEventListener('click', () => {
  showDrawingStyle().catch((error) => showToast('Stil paneli açılamadı', humanizeError(error)));
});

// ---------- İnce Piyasa Şeridi & Canlı Nabız Yenileme ----------
const tapeEls = new Map();
function buildTape() {
  const tape = $('tape');
  if (tape.childElementCount) return;
  for (const id of TAPE) {
    const a = findAsset(id);
    const q = tapeQuotes.get(id);
    const cp = el('span', { className: 'cp', textContent: q?.price != null ? fmtPrice(q.price, a) : '…' });
    const cc = el('span', { className: `cc ${q?.change != null ? (q.change < 0 ? 'down' : 'up') : ''}`, textContent: q?.change != null ? pct(q.change) : '' });
    const b = el('button', { className: 'chip', ariaLabel: `${a.name} grafiğini aç` },
      el('span', { className: 'cl', textContent: TAPE_SHORT[a.code] ?? a.code }),
      cp, cc);
    b.onclick = () => openAsset(id, { switchToChart: true }).catch((e) => { openChat(); say(humanizeError(e), 'err'); });
    tapeEls.set(id, b);
    tape.append(b);
  }
  markTape();
}
function markTape() { for (const [id, b] of tapeEls) b.classList.toggle('on', id === assetId()); }

async function refreshTape() {
  await Promise.all(TAPE.map(async (id) => {
    try {
      const q = await quoteAsset(id);
      tapeQuotes.set(id, q);
      const b = tapeEls.get(id);
      if (b) {
        b.children[1].textContent = fmtPrice(q.price, findAsset(id));
        b.children[2].textContent = q.change != null ? pct(q.change) : '';
        b.children[2].className = `cc ${q.change < 0 ? 'down' : 'up'}`;
      }
    } catch { /* sessiz */ }
  }));
  const stamp = new Date().toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
  const meta = $('hub-updated');
  if (meta) meta.textContent = `Güncellendi ${stamp} · ~15 dk gecikmeli`;
  if (currentView === 'home') { renderPulse(); renderResumeCard(); }
  paintPulseSparks();
  if (currentView === 'home') paintHero().catch(() => {});
  pruneMap(tapeQuotes, 512, 256);

  try {
    const curr = Object.fromEntries(TAPE.map((id) => [id, tapeQuotes.get(id) ?? {}]));
    const moves = bigMoves(Object.fromEntries(prevTape), curr, { lastNotified: lastBigNotified });
    for (const mv of moves) {
      lastBigNotified[mv.assetId] = Date.now();
      const a = findAsset(mv.assetId);
      showToast('Hızlı hareket', `${a?.name ?? mv.assetId}: ${pct(mv.from)} → ${pct(mv.to)}`);
    }
    for (const [id, q] of Object.entries(curr)) if (q?.change != null) prevTape.set(id, q);
    pruneMap(prevTape, 512, 256);
  } catch { /* sessiz */ }
}

// ---------- Toast (sıralı kuyruk) ----------
// Aynı anda gelen bildirimler (ör. birden çok "Hızlı hareket") birbirini
// siliyordu; artık sırayla gösterilir ve kuyruk sayacı görünür.
const TOAST_MS = 3200;
const TOAST_QUEUE_MAX = 4;
let toastTimer = null;
let toastCurrent = null;
const toastQueue = [];

function paintToast() {
  const t = $('toast');
  if (!toastCurrent) {
    t.hidden = true;
    t.removeAttribute('data-more');
    return;
  }
  const { title, sub, action } = toastCurrent;
  t.replaceChildren(
    el('strong', { textContent: title }),
    ...(sub ? [el('small', { textContent: sub })] : []),
    ...(action ? [el('button', {
      type: 'button', className: 'toast-action', textContent: action.label,
      onclick: () => {
        // Eylem tıklanınca kuyruk ilerler; aynı işlem iki kez çalışmasın.
        const run = toastCurrent?.action;
        advanceToast();
        try { run?.onClick?.(); } catch (error) { console.warn('toast action', error); }
      },
    })] : []),
  );
  if (action) t.dataset.action = '1'; else delete t.dataset.action;
  if (toastQueue.length) t.dataset.more = `+${toastQueue.length}`;
  else t.removeAttribute('data-more');
  t.hidden = false;
}

function advanceToast() {
  clearTimeout(toastTimer);
  toastCurrent = toastQueue.shift() ?? null;
  paintToast();
  if (toastCurrent) toastTimer = setTimeout(advanceToast, TOAST_MS);
}

// DENETİM 2027-01-01 (A1): depolama hatası artık kullanıcıya görünür.
// Kota dolduğunda (Capacitor WebView ~10 MB) hiçbir kayıt sessizce düşmesin: tek
// seferde bir uyarı + Ajan Konsolu/teşhis için durum sayacı.
let storageIssue = { count: 0, lastReason: null, lastKey: null, lastAt: 0 };
let storageIssueNotifiedAt = 0;
const STORAGE_NOTIFY_COOLDOWN_MS = 60_000;
const storageMessage = (reason) => (reason === STORAGE_REASONS.quota
  ? 'Depolama dolu — yeni çizimler kaydedilemiyor. Eski çizimleri silin veya Ayarlar → Bulut Yedeği ile aktarın.'
  : reason === STORAGE_REASONS.serialize
    ? 'Kayıt biçimi bozuk — bazı veriler yazılamadı (uygulama yeniden başlatıldığında geri yüklenebilir).'
    : 'Yerel depolama kullanılamıyor — değişiklikler yalnız bu oturumda geçerli.');
setStorageFailureListener(({ reason, detail }) => {
  const now = Date.now();
  storageIssue = { count: storageIssue.count + 1, lastReason: reason, lastKey: detail?.key ?? null, lastAt: now };
  if (now - storageIssueNotifiedAt < STORAGE_NOTIFY_COOLDOWN_MS) return;
  storageIssueNotifiedAt = now;
  try {
    showToast('Kaydedilemedi', storageMessage(reason), {
      label: 'Ayarlar', onClick: () => { try { showSettings(); } catch (error) { console.warn('settings', error); } },
    });
  } catch (error) { console.warn('storage toast', error); }
});

function showToast(title, sub = '', action = null) {
  const latest = toastCurrent ?? toastQueue.at(-1);
  if (latest && latest.title === title && latest.sub === sub && !action) return;
  if (toastQueue.length >= TOAST_QUEUE_MAX) toastQueue.shift();
  toastQueue.push({ title, sub, action: action && typeof action.onClick === 'function' ? action : null });
  if (!toastCurrent) advanceToast();
  else paintToast();
}

/** Seçili çizimlerde ortak işlemler; grafik HUD'u ve stil paneli aynı kapıyı kullanır. */
function chartDocsByIds(ids = []) {
  const all = chart()?.drawings?.all?.() ?? [];
  const byId = new Map(all.map((doc) => [String(doc?.id), doc]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
}

async function patchDrawings(patches = []) {
  if (!patches.length) return;
  await drawingAdapter.applyPatches(patches);
  keep();
}

/** Kopyala: geometri birkaç bar sağa, katman en öne; sahiplik kullanıcı kalır. */
function duplicateDrawings(ids = []) {
  const all = chart()?.drawings?.all?.() ?? [];
  const byId = new Map(all.map((doc) => [String(doc?.id), doc]));
  const span = Math.max(60, Number(bars().at(-1)?.time ?? 0) - Number(bars().at(-2)?.time ?? 0) || 0);
  const step = touchDrawings?.priceStep?.() ?? 0.01;
  const created = [];
  for (const id of ids) {
    const doc = byId.get(String(id));
    if (!doc) continue;
    const copy = duplicateSpec(doc, { timeStep: span, priceStep: step * 8, drawings: all });
    const init = { paneId: doc.paneId ?? 'price', anchors: copy.anchors, style: copy.style ?? {} };
    if (doc.text !== undefined) init.text = copy.text;
    if (doc.props !== undefined) init.props = copy.props;
    const made = chart()?.drawings?.add?.(doc.type, init);
    if (!made?.id) continue;
    const newId = String(made.id);
    created.push(newId);
    drawingMetadata[newId] = { owner: 'user', source: 'manual', proposalId: null };
  }
  if (created.length) {
    save(`drawmeta.${storageScopeKey()}`, drawingMetadata);
    keep();
  }
  return created;
}

async function handleDrawingAction(action, ids = []) {
  const list = [...new Set(ids.map(String).filter(Boolean))];
  if (!list.length) return;
  // HUD erken açılırsa transaction/adaptör henüz kurulmamış olabilir.
  ensureDrawingRuntime();
  const docs = chartDocsByIds(list);
  if (!docs.length) return;
  const locked = docs.some((doc) => doc.locked);
  switch (action) {
    case 'style':
      showDrawingStyle(list[0]).catch((error) => showToast('Stil paneli açılamadı', humanizeError(error)));
      return;
    case 'copy': {
      const created = duplicateDrawings(list);
      if (created.length) {
        touchDrawings?.select(created, { open: false });
        showToast(created.length > 1 ? `${created.length} çizim kopyalandı` : 'Çizim kopyalandı', 'Kopya 5 bar sağa taşındı');
      } else showToast('Kopyalanamadı', 'Çizim kaydedilemedi');
      return;
    }
    case 'lock': {
      const next = !docs.every((doc) => doc.locked);
      await patchDrawings(list.map((id) => ({ id, patch: { locked: next } })));
      showToast(next ? 'Kilitlendi' : 'Kilidi açıldı', next ? 'Taşımak için kilidi açın' : '');
      return;
    }
    case 'visibility': {
      const next = !docs.every((doc) => doc.visible === false);
      await patchDrawings(list.map((id) => ({ id, patch: { visible: next } })));
      showToast(next ? 'Gösterildi' : 'Gizlendi');
      return;
    }
    case 'front':
    case 'back': {
      const all = chart()?.drawings?.all?.() ?? [];
      const values = all.map((doc) => Number(doc?.zIndex ?? 0)).filter((value) => Number.isFinite(value));
      const base = action === 'front' ? Math.max(...values, 0) : Math.min(...values, 0);
      await patchDrawings(list.map((id, index) => ({ id, patch: { zIndex: action === 'front' ? base + 1 + index : base - 1 - index } })));
      showToast(action === 'front' ? 'Öne getirildi' : 'Arkaya gönderildi');
      return;
    }
    case 'delete': {
      if (locked) { showToast('Kilitli çizim silinemez', 'Önce kilidi açın'); return; }
      const snapshot = docs.map((doc) => String(doc.id));
      await drawingAdapter.removeMany(snapshot);
      keep();
      touchDrawings?.select([], { open: false });
      showToast(snapshot.length > 1 ? `${snapshot.length} çizim silindi` : 'Çizim silindi', '', {
        label: 'Geri al',
        onClick: () => {
          try { chart()?.drawings?.undo?.(); } catch { /* undo yoksa sessiz */ }
          touchDrawings?.refresh();
        },
      });
      return;
    }
    default:
      return;
  }
}

// ---------- Varlık Açma ----------
async function openAsset(id, { switchToChart = false } = {}) {
  const a = findAsset(canonicalAssetId(id));
  if (!a) return `${String(id).slice(0, 16)} bulunamadı.`;
  activeAssetId = a.id;
  save('lastAsset', a.id);
  recordRecent(a.id);
  syncAiAssetPill();
  if (switchToChart) goView('chart');
  await ensureChart(a.id);
  if (assetId() !== a.id) {
    ws.active.setSymbol(a.id);
    await arrive(() => assetId() === a.id && currentChartAsset === a.id);
  } else {
    await ready({ needChart: true });
  }
  syncMbar();
  header();
  return `${a.name} açıldı.`;
}

const nameOf = (id) => (id === 'moving-average' ? 'Hareketli ortalama' : INDICATORS.find((x) => x[0] === id)?.[1]);
function frame(list, text) {
  if (!hasChart()) return;
  const b = bars(), used = list.filter((p) => text.includes(`"${p.id}"`)), first = b.findIndex((x) => x.time === used[0]?.time);
  if (first < 0) return;
  const from = b[Math.max(0, Math.min(first - 8, b.length - 90))].time, end = b.at(-1).time;
  chart().setVisibleRange({ from, to: end + Math.max((end - from) * 0.16, 1) });
}
let points = { key: '', list: [] };

// ---------- Zengin Kart Üreticileri ----------
function renderHamSummaryCard(summary) {
  return el('div', { className: 'set-card sc-ham' },
    el('div', { className: 'sc-title' }, el('span', { textContent: 'Ham Dashboard · metin özeti' })),
    el('p', { className: 'note', style: 'white-space:pre-line', textContent: summary }));
}

function renderScorecardCard(sc, title) {
  const wrap = el('div', { className: 'msg card-msg' });
  // Ham, oranları belirsiz olduğu için sayısal skora karışmaz; yalnız ayrı bir
  // metin özeti olarak gösterilir. Hesaplama son 250 mumla sınırlıdır.
  let hamSummary = 'Ham Dashboard için yeterli veri yok.';
  try {
    const ham = hamScorecard(bars().slice(-250));
    hamSummary = hamScorecardTextFromResult(ham);
  } catch { hamSummary = 'Ham Dashboard özeti bu anda hesaplanamadı.'; }
  const scorePlate = el('div', { className: 'sc-score' },
    el('span', { className: `sc-val ${sc.tone}`, textContent: String(sc.score) }),
    el('small', { textContent: '/100' }));
  // Skor sayacı: cetvel dolarken sayı 0'dan hedefe çıkar (hareket azaltmada atlanır).
  const valEl = scorePlate.querySelector('.sc-val');
  if (valEl && !calm && sc.score > 0) {
    const target = sc.score, t0 = performance.now(), dur = 700;
    valEl.textContent = '0';
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur), eased = 1 - (1 - p) ** 3;
      valEl.textContent = String(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(tick);
      else valEl.textContent = String(target);
    };
    requestAnimationFrame(tick);
  }
  // Tek divergan katkı şeridi: negatifler solda, pozitifler sağda; değerler satır metninde.
  // `pts` geriye dönük uyumluluk için pozitif kaldığından görselde imzalı rawPts kullanılır.
  const viewParts = sc.parts.map((p) => ({ ...p, pts: p.rawPts ?? p.pts }));
  const posSum = viewParts.reduce((sum, p) => sum + (p.pts > 0 ? p.pts : 0), 0);
  const negSum = viewParts.reduce((sum, p) => sum + (p.pts < 0 ? -p.pts : 0), 0);
  const totPts = Math.max(1, posSum + negSum);
  const segEl = (p) => el('i', {
    className: p.pts > 0 ? 'up' : p.pts < 0 ? 'down' : 'mid',
    style: `width:${Math.max(1.2, (Math.abs(p.pts ?? 0) / totPts) * 100).toFixed(1)}%`,
  });
  const stack = el('div', { className: 'sc-stack', 'aria-hidden': 'true' },
    ...viewParts.filter((p) => (p.pts ?? 0) < 0).map(segEl),
    ...viewParts.filter((p) => (p.pts ?? 0) >= 0).map(segEl));
  const rows = el('div', { className: 'sc-rows' }, ...viewParts.map((p) => {
    const missing = p.pts == null;
    return el('div', { className: 'sc-row' },
      el('div', { className: 'sc-row-top' },
        el('span', { textContent: p.label }),
        el('span', { className: p.pts > 0 ? 'up' : p.pts < 0 ? 'down' : '', textContent: missing ? '–' : `${p.pts > 0 ? '+' : p.pts < 0 ? '−' : ''}${Math.abs(p.pts)}` })),
      el('div', { className: 'sc-row-note', textContent: p.note }));
  }));
  wrap.append(
    el('div', { className: 'card-kicker', textContent: `Teknik Skor · ${title}` }),
    el('div', { className: 'sc-head' }, scorePlate, el('div', { className: 'sc-info' }, el('strong', { textContent: sc.label }), el('small', { textContent: `Geçmiş mumlardan 0–100 arası bileşik görünüm${sc.penalty ? ` · toplam ceza −${sc.penalty}` : ''}.` }))),
    stack,
    rows,
    renderHamSummaryCard(hamSummary),
  );
  return wrap;
}

function renderMtfCard(rows, code) {
  const up = rows.filter((r) => r.yon === 'yukarı').length;
  const down = rows.filter((r) => r.yon === 'aşağı').length;
  const uyum = up >= 3 ? 'Yukarı uyumlu' : down >= 3 ? 'Aşağı uyumlu' : 'Karışık / Çelişkili';
  const wrap = el('div', { className: 'msg card-msg' });
  const bar = el('div', { className: 'mtf-bar' },
    el('div', { className: 'b-up', style: `width:${(up / rows.length) * 100}%` }),
    el('div', { className: 'b-down', style: `width:${(down / rows.length) * 100}%` }));
  const grid = el('div', { className: 'mtf-grid' }, ...rows.map((r) => {
    const cls = r.yon === 'yukarı' ? 'up' : r.yon === 'aşağı' ? 'down' : 'mid';
    const arrow = r.yon === 'yukarı' ? '↑ Yukarı' : r.yon === 'aşağı' ? '↓ Aşağı' : '→ Yatay';
    return el('div', { className: `mtf-cell ${cls}` },
      el('div', { className: 'mtf-tf', textContent: r.dilim }),
      el('div', { className: `mtf-dir ${cls}`, textContent: arrow }),
      el('div', { className: 'mtf-sub', textContent: `RSI ${r.rsi ?? '–'}${r.macd != null ? ` · MACD ${r.macd > 0 ? '+' : '−'}${num(Math.abs(r.macd))}` : ''}` }));
  }));
  wrap.append(
    el('div', { className: 'card-kicker', textContent: `Çoklu Zaman Dilimi · ${code}` }),
    el('strong', { textContent: `${uyum} (${up} yukarı · ${down} aşağı)` }),
    bar, grid,
  );
  return wrap;
}

function renderAssetTableCard(rows, kicker, { showScore = false } = {}) {
  const wrap = el('div', { className: 'msg card-msg' });
  const tbl = el('table', { className: 'mini-tbl' },
    el('thead', {}, el('tr', {},
      el('th', { textContent: 'Varlık' }),
      el('th', { textContent: 'Fiyat' }),
      el('th', { textContent: '1G' }),
      el('th', { textContent: showScore ? 'Skor' : '1A' }))),
    el('tbody', {}, ...rows.map((r) => {
      const a = findAsset(r.id ?? r.kod);
      return el('tr', { className: 'tap', onclick: () => openAsset(a?.id ?? r.id, { switchToChart: true }).catch(() => {}) },
        el('td', {}, el('strong', { textContent: TAPE_SHORT[r.kod] ?? r.kod })),
        el('td', { textContent: r.fiyat != null ? (a ? fmtPrice(r.fiyat, a) : num(r.fiyat)) : '–' }),
        el('td', { className: r.gunluk == null ? '' : r.gunluk < 0 ? 'down' : 'up', textContent: r.gunluk == null ? '–' : pct(r.gunluk) }),
        showScore
          ? el('td', {}, r.skor != null ? el('span', { className: `score-pill ${r.skor >= 65 ? 'up' : r.skor <= 40 ? 'down' : 'mid'}`, textContent: String(r.skor) }) : '–')
          : el('td', { className: r.ay == null ? '' : r.ay < 0 ? 'down' : 'up', textContent: r.ay == null ? '–' : pct(r.ay) }));
    })));
  wrap.append(el('div', { className: 'card-kicker', textContent: kicker }), tbl);
  return wrap;
}

function renderLocalBriefCard(f) {
  const a = asset();
  const wrap = el('div', { className: 'msg card-msg' });
  const sc = scorecard(bars());
  const kpi = (k, v, cls = '') => el('div', { className: 'kpi' }, el('span', { textContent: k }), el('strong', { className: cls, textContent: v }));
  const kpis = el('div', { className: 'kpi-grid' },
    kpi('50G Ort.', f.ortalama.mum50 != null ? fmtPrice(f.ortalama.mum50, a) : '–', f.ortalama.mum50 != null ? (f.fiyat >= f.ortalama.mum50 ? 'up' : 'down') : ''),
    kpi('RSI 14', f.rsi14 != null ? String(f.rsi14) : '–', f.rsi14 >= 70 ? 'down' : f.rsi14 <= 30 ? 'up' : ''),
    kpi('ATR Risk', f.atrYuzde != null ? `%${num(f.atrYuzde, 1)}` : '–'));
  const levels = el('div', { className: 'lvl-chips' });
  for (const z of f.bolgeler.slice(0, 4)) {
    const mid = (z.alt + z.ust) / 2;
    const dist = f.fiyat > 0 && Number.isFinite(mid) ? `${num(Math.abs((mid / f.fiyat - 1) * 100), 1)}%` : '';
    levels.append(el('span', {
      className: `lvl-chip ${z.tur === 'destek' ? 'sup' : 'res'}`,
      title: dist ? `Fiyata uzaklık: ${dist}` : '',
      textContent: `${z.tur === 'destek' ? 'D' : 'R'} ${spanPrice(z.alt, z.ust, a)}${dist ? ` · ${dist}` : ''}`,
    }));
  }
  const lines = [];
  lines.push(`Yapı: ${{ yukarı: 'yükselen tepeler ve dipler', aşağı: 'alçalan tepeler ve dipler', yatay: 'yatay / kararsız' }[f.yapi.yon]}.`);
  if (f.macd?.hist != null) lines.push(`MACD ${f.macd.hist > 0 ? 'pozitif' : 'negatif'} (${f.macd.hist > 0 ? '+' : '−'}${num(Math.abs(f.macd.hist))}).`);
  if (f.bollinger) lines.push(`Bollinger: ${f.bollinger.durum} (${f.bollinger.rejim}).`);
  if (f.formasyonlar?.length) lines.push(`Formasyon: ${f.formasyonlar.map((x) => `${x.ad} (${x.durum})`).join(', ')}.`);
  if (f.islemSenaryosu) lines.push(`Örnek R:R ${num(f.islemSenaryosu.riskOdul, 1)}× (Stop ${fmtPrice(f.islemSenaryosu.stop, a)} → Hedef ${fmtPrice(f.islemSenaryosu.hedef, a)}).`);
  if (a?.synthetic === 'gram') lines.push('Gram altın, ons × dolar kurundan türetilmiştir.');
  wrap.append(
    el('div', { className: 'card-kicker', textContent: `Yerel Teknik Özet · ${ticker()} · ${TF[tf()]}${sc ? ` · Skor ${sc.score}` : ''}` }),
    kpis,
    ...(levels.childElementCount ? [levels] : []),
    el('p', { style: 'margin-top:8px;color:var(--text-2);font-size:12.5px', textContent: lines.join(' ') }),
  );
  return wrap;
}

// ---------- Veri Toplayıcılar ----------
async function buildMarketSummary() {
  const rows = [];
  await Promise.all(TAPE.map(async (id) => {
    try {
      const a = findAsset(id), bs = await barsOf(id, 'D', 90);
      const q = tapeQuotes.get(id) ?? await quoteAsset(id).catch(() => ({}));
      const p = perfStats(bs);
      rows.push({ id, varlik: a.name, kod: a.code, birim: a.currency, fiyat: q.price != null ? +q.price.toFixed(a.decimals) : bs.at(-1)?.close, gunluk: q.change ?? p.gunluk, hafta: p.hafta, ay: p.ay });
    } catch { /* atlanır */ }
  }));
  rows.sort((x, y) => TAPE.indexOf(x.id) - TAPE.indexOf(y.id));
  marketCtx = { at: Date.now(), data: rows };
  if (!rows.length) { say('Piyasa verisi alınamadı. İnternetini kontrol edip tekrar dene.', 'err'); return null; }
  activeLogEl().append(renderAssetTableCard(rows, 'Bugün Piyasalar'));
  scrollChatEnd();
  return 'Piyasa tablosu eklendi.';
}

async function fetchMtfData(id = assetId()) {
  if (mtfCtx && mtfCtx.assetId === id && Date.now() - mtfCtx.at < 120_000) return mtfCtx.data;
  const a = findAsset(id);
  if (!a) return [];
  const frames = [['60', 'Saatlik'], ['240', '4 Saat'], ['D', 'Günlük'], ['W', 'Haftalık']];
  const rows = [];
  await Promise.all(frames.map(async ([f, label]) => {
    try {
      const bs = await new MarketProvider(a.market).getBars(a.code, f, { limit: 250 });
      const ff = facts(bs);
      if (!ff) return;
      rows.push({ order: frames.findIndex((x) => x[0] === f), dilim: label, yon: ff.yapi.yon, rsi: ff.rsi14, macd: ff.macd?.hist ?? null, gunluk: ff.performans?.gunluk, ay: ff.performans?.ay, ortalama50: ff.ortalama?.mum50 });
    } catch { /* atlanır */ }
  }));
  rows.sort((x, y) => x.order - y.order);
  const cleanRows = rows.map(({ order, ...rest }) => rest);
  mtfCtx = { at: Date.now(), assetId: id, data: cleanRows };
  return cleanRows;
}

async function buildMtf() {
  const rows = await fetchMtfData(assetId());
  if (!rows.length) { say('Çoklu zaman dilimi verisi alınamadı.', 'err'); return null; }
  activeLogEl().append(renderMtfCard(rows, ticker()));
  scrollChatEnd();
  return `${ticker()} çoklu zaman dilimi matrisi eklendi.`;
}

async function buildBulk() {
  // 12 ile kesmek, listenin geri kalanını sessizce yok sayıyordu. Üç paralel
  // worker ile listenin tamamını işliyoruz; tek varlık hatası diğerlerini durdurmaz.
  const ids = [...new Set(watch)];
  const rows = [], failed = [];
  let i = 0;
  const worker = async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try {
        const a = findAsset(id);
        if (!a) throw new Error('Varlık kataloğunda yok');
        const bs = await barsOf(id, 'D', 250);
        if (!Array.isArray(bs) || !bs.length) throw new Error('Mum verisi yok');
        const sc = scorecard(bs), p = perfStats(bs);
        const q = tapeQuotes.get(id) ?? await quoteAsset(id).catch(() => ({}));
        rows.push({
          id, varlik: a.name, kod: a.code, birim: a.currency,
          fiyat: q?.price ?? bs.at(-1)?.close, gunluk: q?.change ?? p.gunluk,
          ay: p.ay, skor: sc?.score ?? null, etiket: sc?.label ?? null,
        });
      } catch { failed.push(id); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  rows.sort((x, y) => (y.skor ?? -1) - (x.skor ?? -1));
  bulkCtx = { at: Date.now(), data: rows, failed: [...failed] };
  if (!rows.length) {
    say(`Toplu özet için takip listenden veri alınamadı${failed.length ? ` (${failed.length} varlık)` : ''}.`, 'err');
    return null;
  }
  const title = `Takip Listesi Özeti (${rows.length}/${ids.length} varlık${failed.length ? ` · ${failed.length} hata` : ''})`;
  activeLogEl().append(renderAssetTableCard(rows, title, { showScore: true }));
  scrollChatEnd();
  return `Takip listesi özet tablosu eklendi (${rows.length} varlık${failed.length ? `, ${failed.length} veri alınamadı` : ''}).`;
}

async function perform(a, { silent = false, signal = null } = {}) {
  switch (a.type) {
    case 'symbol': {
      const s = findSymbol(a.ticker);
      if (!s) return `${String(a.ticker).slice(0, 12)} kodlu bir hisse bulamadım.`;
      return openAsset(`BIST:${s.ticker}`, { switchToChart: true });
    }
    case 'asset': return openAsset(a.id, { switchToChart: true });
    case 'market_summary': return buildMarketSummary();
    case 'scorecard': {
      await ready();
      const sc = scorecard(bars());
      if (!sc) return 'Skor için yeterli veri yok.';
      activeLogEl().append(renderScorecardCard(sc, `${ticker()} · ${TF[tf()]}`));
      scrollChatEnd();
      return silent ? null : `${ticker()} skor kartı hazır (${sc.score}/100).`;
    }
    case 'mtf': await ready(); return buildMtf();
    case 'bulk_summary': return buildBulk();
    case 'timeframe': {
      const t = normTf(a.tf);
      if (!t) return 'Bu zaman dilimi desteklenmiyor.';
      activeTf = t;
      if (hasChart() && t !== tf()) { ws.active.setTimeframe({ D: '1D', M: '1M' }[t] ?? t); await arrive(() => tf() === t); }
      syncMbar();
      return `Grafik ${TF[t]} oldu.`;
    }
    case 'draw': {
      if (!isTool(a.tool)) return null;
      await openAsset(assetId(), { switchToChart: true });
      await ready({ needChart: true });
      const bs = bars();
      if ($('chat').hidden === false && innerWidth < 900) $('chat').classList.add('low');
      const r = await auto.runAnimated(a.tool, bs, getCursor(), { signal });
      getCursor()?.clear();
      keep();
      return `**${toolTitle(a.tool)}**\n${r}`;
    }
    case 'erase': return auto?.remove(a.tool) ? `${toolTitle(a.tool)} kaldırıldı.` : 'Kaldırılacak bir çizim yok.';
    case 'clear': auto?.clear(); keep(); showToast('Çizimler temizlendi'); return 'Tüm çizimler temizlendi.';
    case 'indicator': {
      const name = nameOf(a.id);
      if (!name) return null;
      await openAsset(assetId(), { switchToChart: true });
      await ready({ needChart: true });
      if (a.id !== 'moving-average' && chart().indicators().some((h) => h.nativeType === a.id)) return `${name} zaten grafikte.`;
      const inputs = {};
      if (a.id === 'moving-average') {
        inputs.maType = String(a.inputs?.maType).toUpperCase() === 'EMA' ? 'EMA' : 'SMA';
        inputs.length = Math.min(500, Math.max(2, Math.round(+a.inputs?.length || 50)));
      }
      chart().addNativeIndicator(a.id, { inputs });
      const lbl = `${name}${inputs.length ? ` (${inputs.maType} ${inputs.length})` : ''} eklendi`;
      if (silent) showToast(lbl);
      return `${lbl}.`;
    }
    case 'remove_indicator': {
      if (!hasChart()) return 'Grafik henüz açılmadı.';
      const hit = chart().indicators().filter((h) => h.nativeType === a.id || h.type === a.id);
      hit.forEach((h) => h.remove());
      const lbl = hit.length ? `${nameOf(a.id) ?? 'İndikatör'} kaldırıldı` : 'Bu indikatör grafikte yok';
      if (silent) showToast(lbl);
      return `${lbl}.`;
    }
    case 'sketch': {
      await openAsset(assetId(), { switchToChart: true });
      await ready({ needChart: true });
      if ($('chat').hidden === false && innerWidth < 900) $('chat').classList.add('low');
      const list = points.key === loaded.key ? points.list : anchors(cleanTail(bars()).bars);
      frame(list, JSON.stringify(a.items ?? ''));
      await sleep(calm ? 0 : 120);
      const said = await auto.sketch(a.items, list, bars(), () => sleep(calm ? 0 : 180), {
        cursor: getCursor(),
        signal,
      });
      getCursor()?.clear();
      keep();
      return said.length ? `**${toolTitle('ozel')}**\n${said.map((x) => `- ${x}`).join('\n')}` : 'Yapay zekânın tarif ettiği çizimler grafikteki noktalara oturmadı.';
    }
    case 'level': {
      await openAsset(assetId(), { switchToChart: true });
      await ready({ needChart: true });
      const p = +a.price, c = bars().at(-1)?.close;
      if (!(p > 0) || !c || Math.abs(p / c - 1) > 0.5) return null;
      auto.level(p, String(a.label ?? 'Seviye').slice(0, 30)); keep();
      return `${fmtPrice(p, asset())} seviyesi işaretlendi.`;
    }
    case 'pine': {
      if (!String(a.code ?? '').trim()) return null;
      const result = await addPine(String(a.code));
      if (!result?.ok) throw new Error(result?.error?.message ?? result?.error ?? 'Pine kodu çalıştırılamadı.');
      return 'Pine kodu grafikte çalıştırıldı.';
    }
    default: return null;
  }
}

// ---------- Sohbet & Çok Adımlı AI Orkestrasyon ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '$1');
function md(text) {
  let out = '', list = false;
  for (const raw of String(text).split('\n')) {
    const l = raw.trim(), m = l.match(/^(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) { out += (list ? '' : '<ul>') + `<li>${inline(m[1])}</li>`; list = true; continue; }
    if (list) { out += '</ul>'; list = false; }
    if (l && !/^[-|:\s]+$/.test(l)) out += `<p>${inline(l.replace(/^#+\s*/, ''))}</p>`;
  }
  return out + (list ? '</ul>' : '');
}

function renderWelcomeInto(container) {
  const sc = loaded.bars.length >= 5 && loaded.key.startsWith(`${assetId()}|`) ? scorecard(loaded.bars) : null;
  const card = (t, s, q, cls = '') => el('button', { type: 'button', className: `qcard ${cls}`, onclick: () => submit(q) },
    el('strong', { textContent: t }), el('small', { textContent: s }));
  const links = [['Teknik skor', 'Teknik skorumu göster'], ['Destek & direnç', 'Destek ve direnç çiz'], ['Altın vs Gümüş', 'Altın ve gümüşü karşılaştır']];
  // Poster: büyük varlık kodu + dev skor rakamı; komut listesi bunun altında akar.
  const poster = el('div', { className: 'ai-poster' },
    el('div', { className: 'ai-poster-main' },
      el('span', { className: 'ai-poster-title', textContent: 'Teknik değerlendirme' }),
      el('strong', { className: 'ai-poster-code', textContent: ticker() }),
      el('span', { className: 'ai-poster-tf', textContent: `${TF[tf()]} · ${asset()?.name ?? ''}` })),
    sc
      ? el('div', { className: 'ai-poster-score' },
          el('span', { className: `ai-poster-num ${sc.tone}`, textContent: String(sc.score) }),
          el('small', { textContent: `Skor · ${sc.label}` }))
      : el('div', { className: 'ai-poster-score empty' },
          el('span', { className: 'ai-poster-num', textContent: '—' }),
          el('small', { textContent: 'Skor için veri bekleniyor' })));
  const w = el('div', { className: 'welcome minimal' },
    poster,
    el('p', { textContent: 'Seçili varlık için teknik skor, çoklu zaman dilimi ve grafik çizimi için bir komut seç veya yaz.' }),
    el('div', { className: 'quick-grid' },
      card('Grafik analizi', 'Görsel + MTF + canlı çizim', `${ticker()} grafik analizi`, 'ai'),
      card('Özel çizim', 'AI tespit eder ve çizer', 'Bu grafiğe özel çiz', 'ai'),
      card('Çoklu dilim', '1S / 4S / 1G / 1H uyum', 'Çoklu zaman dilimini özetle'),
      card('Güncel haber', 'KAP, bilanço & katalizör', `${ticker()} son haberler ve etkileri`)),
    el('div', { className: 'quick-links' }, ...links.map(([lbl, q]) => el('button', { type: 'button', className: 'qlink', textContent: lbl, onclick: () => submit(q) }))));
  container.replaceChildren(w);
  // Poster skoru: grafik barları henüz yüklüyse sessizce doldur (DOM yeniden kurulmaz).
  if (!sc) {
    const aid = assetId();
    barsOf(aid, 'D', 200).then((bs) => {
      if (assetId() !== aid || !w.isConnected || !bs?.length || bs.length < 5) return;
      const s2 = scorecard(bs);
      if (!s2) return;
      const scoreEl = w.querySelector('.ai-poster-score');
      const numEl = w.querySelector('.ai-poster-num');
      const smallEl = w.querySelector('.ai-poster-score small');
      if (scoreEl && numEl && smallEl) {
        scoreEl.classList.remove('empty');
        numEl.textContent = String(s2.score);
        numEl.className = `ai-poster-num ${s2.tone}`;
        smallEl.textContent = `Skor · ${s2.label}`;
      }
    }).catch(() => {});
  }
}

let welcomed = false;
function openChat(on = true) {
  if (currentView === 'ai') return;
  $('chat').hidden = !on;
  if (on && !welcomed && !$('log').childElementCount) {
    welcomed = true;
    renderWelcomeInto($('log'));
    refreshAiStatus();
  }
  if (!on) $('chat').classList.remove('low');
}
function say(text, cls = '', meta = null) {
  const e = el('div', { className: `msg ${cls}`.trim() });
  if (cls === 'me') e.textContent = text;
  else e.innerHTML = md(text);
  if (meta) {
    const copyBtn = el('button', { type: 'button', textContent: 'Kopyala', onclick: async () => {
      try { await navigator.clipboard.writeText(text); copyBtn.textContent = 'Kopyalandı'; setTimeout(() => { copyBtn.textContent = 'Kopyala'; }, 1500); } catch { /* yok */ }
    } });
    e.append(el('div', { className: 'msg-meta' }, el('span', { textContent: meta }), copyBtn));
  }
  activeLogEl().append(e);
  scrollChatEnd();
  return e;
}

function makeOrchBar(onStop) {
  const lbl = el('span', { className: 'orch-lbl', textContent: 'Analiz başlatılıyor…' });
  const secs = el('span', { className: 'orch-secs', textContent: '0 sn' });
  const stopBtn = el('button', { type: 'button', className: 'orch-stop', textContent: 'Durdur', onclick: () => { stopBtn.disabled = true; stopBtn.textContent = 'Durduruluyor…'; onStop(); } });
  const steps = el('div', { className: 'orch-steps' }, el('span'), el('span'), el('span'), el('span'));
  const box = el('div', { className: 'orch-bar' },
    el('div', { className: 'orch-top' }, el('span', { className: 'spin', ariaHidden: 'true' }), lbl, secs, stopBtn),
    steps);
  activeLogEl().append(box);
  scrollChatEnd();
  const t0 = Date.now();
  const timer = setInterval(() => { secs.textContent = `${Math.round((Date.now() - t0) / 1000)} sn`; }, 1000);
  return {
    update({ step = 1, total = 4, label = '' }) {
      if (label) lbl.textContent = label;
      const kids = [...steps.children];
      kids.forEach((s, i) => {
        s.classList.toggle('done', i + 1 < step);
        s.classList.toggle('act', i + 1 === step && total > 1);
        if (total === 1) s.classList.toggle('act', i === 0);
      });
      scrollChatEnd();
    },
    stop() { clearInterval(timer); box.remove(); },
  };
}

let busy = false, history = [], currentAbort = null;
async function submit(text) {
  text = String(text ?? '').trim();
  if ((!text && !pendingImage) || busy) return;
  busy = true; $('btn-send').disabled = true; $('ask').value = '';
  if (currentView === 'home' || currentView === 'markets') goView('ai');
  if (currentView === 'chart') { $('chat').classList.remove('low'); openChat(); }
  const image = pendingImage; pendingImage = null; syncImageChip();
  say(text || 'Görseli incele', 'me');

  const ac = new AbortController();
  currentAbort = ac;
  try {
    // AI sekmesinde / sohbette toplu BIST tarama / fırsat seçimi algılanırsa otomatik tarayıcı çalıştır!
    if (!image && isScannerQuery(text)) {
      await runAiStockPicker(text, ac.signal);
      return;
    }
    const { actions, ask: needsAsk, sketch, scorecard: isScore, mtf: isMtf, market: isMarket, bulk: isBulk } = parse(text);
    const done = [];
    if (actions.length) {
      const actionResult = await requestAssistantActions(actions, { source: 'offline', signal: ac.signal });
      if (actionResult.status !== 'executed') {
        say('AI/offline işlemi için kullanıcı onayı bekleniyor; kalıcı değişiklik yapılmadı.', 'note');
        return;
      }
      const notes = assistantNotes(actionResult);
      for (const r of notes) {
        if (!isScore && !isMtf && !isMarket && !isBulk) { done.push(r); say(r, needsAsk ? 'note' : ''); }
      }
    }
    if (actions.length && !needsAsk && !image) return;

    const hasCardAlready = isScore || isMtf || isMarket || isBulk;
    const directConfigured = Boolean(ai.baseUrl(settings.url) && (settings.key || !isApp));
    if (!directConfigured) {
      if (!isApp) {
        if (previewProxyAvailable == null) previewProxyAvailable = await ai.probePreviewStatus();
        if (!previewProxyAvailable) {
          await offline(text || 'Görseli incele', needsAsk || !!image, sketch, !!image, { hasCardAlready, reason: 'Önizlemede AI vekili kapalı — canlı çok adımlı analiz için Ayarlar\'dan kendi anahtarını girebilirsin.' });
          refreshAiStatus();
          return;
        }
      } else {
        await offline(text || 'Görseli incele', needsAsk || !!image, sketch, !!image, { hasCardAlready });
        return;
      }
    }
    await askAi(text || 'Görseli incele', done, image, { hasCardAlready, wantSketch: sketch, signal: ac.signal });
  } catch (e) {
    if (e?.name === 'AbortError') say('İşlem durduruldu ve yarım çizimler geri alındı.', 'note');
    else say(humanizeError(e, 'Bir şey ters gitti. Tekrar dene.'), 'err');
  } finally {
    busy = false; currentAbort = null; $('btn-send').disabled = false;
    getCursor()?.clear();
  }
}

async function offline(text, needsAsk, sketch, hasImage = false, { hasCardAlready = false, reason = null } = {}) {
  if (hasImage) { say('Görsel analizi için Ayarlar üzerinden yapay zekâ bağlantısını aç.', 'note'); return; }
  if (sketch) {
    const sketchResult = await requestAssistantActions(
      ['destek', 'trend', 'formasyon'].map((tool) => ({ type: 'draw', tool })),
      { source: 'offline' },
    );
    if (sketchResult.status !== 'executed') {
      say('Çizim önerisi için kullanıcı onayı bekleniyor; kalıcı çizim yapılmadı.', 'note');
      return;
    }
    for (const note of assistantNotes(sketchResult)) say(note, 'note');
  }
  if (hasCardAlready) {
    const n = say(reason ?? 'Yukarıdaki özet yerel hesaplandı. Derin AI sentezi için Ayarlar\'dan bağlantı kur.', 'note');
    n.append(el('div', { className: 'acts' }, el('button', { className: 'btn sm gold', textContent: 'Ayarları aç', onclick: showSettings })));
    const card = activeLogEl().querySelector('.card-msg:last-of-type');
    if (card) card.scrollIntoView({ block: 'start' });
    return;
  }
  if (needsAsk) {
    await ready();
    const f = !/kod|indikator\w* (yaz|yap|olustur)|haber|strateji/.test(plain(text)) ? facts(bars()) : null;
    let cardEl = null;
    if (f) { cardEl = renderLocalBriefCard(f); activeLogEl().append(cardEl); }
    const note = say(reason ?? (f ? 'Bu özet gerçek mumlardan yerel hesaplandı. Çoklu zaman + görsel sentezi için yapay zekâyı bağla.' : 'Bu istek için yapay zekâ bağlantısı gerekiyor. "destek çiz", "RSI ekle", "altın aç" gibi komutlar bağlantısız çalışır.'), 'note');
    note.append(el('div', { className: 'acts' }, el('button', { className: 'btn sm gold', textContent: 'Yapay zekâyı bağla', onclick: showSettings })));
    if (cardEl) cardEl.scrollIntoView({ block: 'start' });
    return;
  }
  const n = say('Yerel komut olarak anlaşılmadı. "destek çiz", "RSI ekle", "gram altın aç" yazabilir veya Ayarlar\'dan AI bağlayabilirsin.', 'note');
  n.append(el('div', { className: 'acts' }, el('button', { className: 'btn sm gold', textContent: 'Ayarları aç', onclick: showSettings })));
}

async function askAi(text, done, image = null, { hasCardAlready = false, wantSketch = false, signal = null } = {}) {
  await ready();
  const a = asset();
  const clean = cleanTail(bars()).bars;
  const dayFmt = (t) => new Date(t).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', ...(/^\d/.test(tf()) ? { hour: '2-digit', minute: '2-digit' } : {}) });
  points = { key: loaded.key, list: clean.length > 30 ? anchors(clean) : [] };

  const context = {
    varlik: { kod: a?.code, ad: a?.name, tur: a?.kind, paraBirimi: a?.currency, zamanDilimi: TF[tf()], sonMum: dayFmt(bars().at(-1).time) },
    hisse: a?.code,
    zamanDilimi: TF[tf()],
    ...facts(bars()),
    noktalar: points.list.map((p) => [p.id, { high: 'tepe', low: 'dip', son: 'son kapanış' }[p.kind], dayFmt(p.time), +p.price.toFixed(a?.decimals ?? 2), p.vol].filter((x) => x != null).join(' | ')),
    grafikteCizili: auto ? auto.active().map(toolTitle) : [],
    azOnceYapilan: done,
  };
  try { const sc = scorecard(bars()); if (sc) context.teknikSkor = { score: sc.score, label: sc.label, detay: sc.parts }; } catch { /* opsiyonel */ }
  try {
    const ham = hamScorecard(bars().slice(-250));
    context.hamOzeti = hamScorecardTextFromResult(ham);
    if (ham) context.hamDashboard = {
      model: ham.model, signedScore: ham.signedScore, familyDecisionScore: ham.familyDecisionScore,
      decisionQuality: ham.decisionQuality, state: ham.stateName, ready: ham.ready,
      families: ham.families, volume: ham.volume, warnings: ham.warnings,
    };
  } catch { /* opsiyonel Ham çıktısı */ }
  if (marketCtx && Date.now() - marketCtx.at < 180_000) context.piyasaOzeti = marketCtx.data;
  if (bulkCtx && Date.now() - bulkCtx.at < 180_000) context.topluOzet = bulkCtx.data;

  const mentioned = assetsMentioned(text);
  if (mentioned.length > 1 || (mentioned[0] && mentioned[0] !== a?.id)) {
    context.karsilastirma = [];
    for (const id of mentioned.slice(0, 4)) {
      try {
        const oa = findAsset(id), bs = await barsOf(id, 'D', 250);
        context.karsilastirma.push({ kod: oa.code, ad: oa.name, birim: oa.currency, fiyat: bs.at(-1)?.close, performans: perfStats(bs), ozet: facts(bs) });
      } catch { /* atlanır */ }
    }
  }

  const bar = makeOrchBar(() => currentAbort?.abort());
  const from = loaded.key;
  let result;
  let assistantProposalPending = false;
  try {
    result = await orchestrate({
      settings,
      text,
      context,
      history,
      userImage: image,
      points: points.list,
      wantSketch,
      depth: settings.depth ?? 'deep',
      signal,
      onStep: (info) => bar.update(info),
      ensureMtf: () => fetchMtfData(assetId()),
      getSnapshot: async () => {
        // Vision için canlı grafik görüntüsü — eğer grafik henüz açılmadıysa arka planda başlat
        try {
          if (!hasChart()) {
            await ensureChart(assetId());
            await sleep(300);
          }
          return captureChartJpeg(chart(), { hostEl: $('chart'), theme: settings.theme });
        } catch { return null; }
      },
      // ÖNCE ÇİZ -> SONRA ÖZET!
      executeActions: async (acts, sig) => {
        if (!acts?.length) return null;
        if (`${assetId()}|${tf()}` !== from) return null;
        // Kullanıcı AI sekmesindeyse çizimi canlı izlemesi için grafiğe geç!
        if (currentView !== 'chart') {
          await openAsset(assetId(), { switchToChart: true });
          openChat(true);
          $('chat').classList.add('low');
          // Kullanıcıya aynı sohbet özetini grafik çekmecesinde de göster
          say(text, 'me');
        } else {
          $('chat').classList.add('low');
        }
        if (sig?.aborted) return null;
        const actionResult = await requestAssistantActions(acts, { source: 'chat', signal: sig });
        if (actionResult.status !== 'executed') {
          assistantProposalPending = true;
          return 'AI işlemi için kullanıcı onayı bekleniyor; kalıcı çizim yapılmadı.';
        }
        const notes = assistantNotes(actionResult);
        return notes.join('\n\n') || null;
      },
    });
  } catch (e) {
    bar.stop();
    if (e instanceof ai.AIProblem && e.kind === 'proxy_off') {
      previewProxyAvailable = false;
      refreshAiStatus();
    }
    if (e?.name === 'AbortError') { say('İşlem durduruldu ve yarım çizimler geri alındı.', 'note'); return; }
    if (!hasCardAlready) {
      try { const f = facts(bars()); if (f) { activeLogEl().append(renderLocalBriefCard(f)); scrollChatEnd(); } } catch { /* yok */ }
    }
    say(e?.message || String(e), e instanceof ai.AIProblem && e.kind === 'auth' ? 'err' : 'note');
    return;
  } finally {
    bar.stop();
  }

  if (result.aborted) {
    say('İşlem durduruldu ve yarım çizimler geri alındı.', 'note');
    return;
  }

  const secs = (result.elapsedMs / 1000).toFixed(1).replace('.', ',');
  const modelTxt = (result.modelsUsed ?? []).map(ai.modelLabel).join(' · ');
  const meta = [modelTxt, `${secs} sn`].filter(Boolean).join(' · ');
  // Eski line-795 bug düzeltildi: ticker() ve TF[tf()]
  const tag = `[${ticker()} · ${TF[tf()] ?? tf()}] `;
  history = [
    ...history.slice(-14),
    { role: 'user', content: tag + (image ? `${text} (görsel gönderildi)` : text) },
    { role: 'assistant', content: result.text || '(grafikte işlem yapıldı)' },
  ];

  // Tek adımlı yanıtta gelen çizimleri de aynı proposal kapısından geçir.
  if (result.actions?.length && `${assetId()}|${tf()}` === from) {
    const actionResult = await requestAssistantActions(result.actions, { source: 'chat', signal });
    if (actionResult.status !== 'executed') {
      assistantProposalPending = true;
      say('AI işlemi için kullanıcı onayı bekleniyor; kalıcı değişiklik yapılmadı.', 'note');
    } else {
      for (const note of assistantNotes(actionResult)) say(note, 'note');
    }
  }
  if (result.drawnReport) say(result.drawnReport, 'note');
  if (result.text && !assistantProposalPending) say(result.text, '', meta);
  if (assistantProposalPending && !result.drawnReport) say('AI özeti onay bekleyen işlem nedeniyle askıda; kalıcı çizim iddiası yok.', 'note');
  if (currentView === 'chart' && (result.drawnReport || result.text)) {
    openChat(true);
    if (result.drawnReport) $('chat').classList.add('low');
    else $('chat').classList.remove('low');
    scrollChatEnd();
  }
  if (result.pine) offerPine(result.pine);
  if (!result.text && !result.drawnReport && !result.pine) say('Asistan boş yanıt verdi. Soruyu biraz daha açık yazıp tekrar dener misin?', 'err');
}

function offerPine(code) {
  const e = say('', '');
  const state = el('p', { className: 'note' });
  const add = el('button', { className: 'btn main sm', textContent: 'Grafiğe ekle' });
  const copy = el('button', { className: 'btn sm', textContent: 'Kopyala' });
  copy.onclick = async () => { try { await navigator.clipboard.writeText(code); copy.textContent = 'Kopyalandı'; } catch { state.textContent = 'Kopyalanamadı, elle seç.'; } };
  add.onclick = async () => {
    add.disabled = true; state.textContent = 'Onay proposal’ı hazırlanıyor…';
    try {
      const result = await requestAssistantActions([{ type: 'pine', code }], { source: 'chat' });
      if (result.status !== 'executed') {
        state.textContent = 'Pine çalıştırmak için onay kartını bekleyin; kod henüz çalıştırılmadı.';
        return;
      }
      state.textContent = 'Grafiğe eklendi.'; add.remove(); showToast('Pine indikatör eklendi');
    } catch (e) {
      const msg = String(e?.message ?? e).slice(0, 400);
      state.textContent = `Çalışmadı: ${msg}`; state.className = 'err';
      add.disabled = false; add.textContent = 'AI ile düzelt';
      add.onclick = () => { add.disabled = true; fix(code, msg); };
    }
  };
  e.append(el('pre', { textContent: code }), el('div', { className: 'acts' }, add, copy), state);
  scrollChatEnd();
}
async function fix(code, msg) {
  if (busy) return;
  busy = true; $('btn-send').disabled = true;
  try { await askAi(`Şu Pine kodu "${msg}" hatası verdi. Kodu düzeltip tamamını yeniden yaz:\n${code}`, []); }
  catch (e) { say(humanizeError(e), 'err'); } finally { busy = false; $('btn-send').disabled = false; }
}

$('dock').onsubmit = (e) => { e.preventDefault(); submit($('ask').value); };
$('ask').onfocus = () => { if (currentView === 'chart' && $('log').childElementCount) openChat(); };
$('btn-chat-close').onclick = () => { openChat(false); $('ask').blur(); };
const clearAllChat = () => {
  history = [];
  renderWelcomeInto($('ai-hub-log'));
  renderWelcomeInto($('log'));
  showToast('Sohbet temizlendi');
};
$('btn-chat-clear').onclick = clearAllChat;
$('btn-ai-clear').onclick = clearAllChat;

// Model seçicileri senkronize et
for (const selId of ['model', 'model-hub']) {
  const s = $(selId);
  if (!s) continue;
  s.append(...ai.MODELS.map(([v, t]) => el('option', { value: v, textContent: v === 'auto' ? 'Otomatik' : t, selected: v === settings.model })));
  s.onchange = (e) => {
    settings.model = e.target.value;
    save('settings', settings);
    if ($('model')) $('model').value = settings.model;
    if ($('model-hub')) $('model-hub').value = settings.model;
  };
}

// ---------- Görsel ekleme (4 MiB base64 sınırı güvenli!) ----------
function syncImageChip() {
  const showChip = Boolean(pendingImage) && (currentView === 'ai' || currentView === 'chart');
  $('imgchip').hidden = !showChip;
  if (pendingImage) $('imgthumb').src = pendingImage;
}
$('btn-img-remove').onclick = () => { pendingImage = null; syncImageChip(); };
$('btn-attach').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files?.[0]; e.target.value = '';
  if (!f) return;
  try {
    pendingImage = await compressImageFile(f, { bgColor: settings.theme === 'light' ? '#f6f7f9' : '#080a0f' });
    if (currentView === 'home' || currentView === 'markets') goView('ai');
    else if (currentView === 'chart') openChat();
    syncImageChip();
  } catch (err) {
    if (currentView === 'chart') openChat();
    say(err?.message || 'Görsel okunamadı.', 'err');
  }
};

// ---------- Alt Pencereler ----------
const sheet = $('sheet');
function show(title, ...body) {
  let foot = null;
  if (body.length && body.at(-1)?.dataset?.foot === '1') foot = body.pop();
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(...body);
  $('sheet-body').scrollTop = 0;
  const f = $('sheet-foot');
  if (foot) { f.replaceChildren(...foot.childNodes); f.hidden = false; sheet.classList.add('has-foot'); }
  else { f.replaceChildren(); f.hidden = true; sheet.classList.remove('has-foot'); }
  if (!sheet.open) sheet.showModal();
}
$('btn-sheet-close').onclick = () => sheet.close();
sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };

// Çizim Araçları
function invalidateDrawingStylePanel(reason = 'Stil draft’i iptal edildi.') {
  drawingPreview?.cancel(reason);
  const hadPanel = Boolean(drawingStyleUI || drawingStyleController);
  drawingStyleUI?.destroy?.();
  drawingStyleUI = null;
  drawingStyleController?.destroy?.();
  drawingStyleController = null;
  if (hadPanel && sheet.open) sheet.close();
}

/** Manuel stil/object-tree paneli; kalıcı yazma yalnız transaction apply'dadır. */
async function showDrawingStyle(selectedId = null) {
  await ensureChart(assetId());
  const transaction = ensureDrawingRuntime();
  drawingStyleUI?.destroy?.();
  drawingStyleUI = null;
  drawingStyleController?.destroy?.();
  const controller = new DrawingStyleController({
    getDrawings: () => drawingAdapter?.canonicalDrawings() ?? [],
    getGroups: () => drawingAdapter?.groups() ?? [],
    transaction,
    applyPatch: (id, draft) => drawingAdapter.applyStyle(id, draft),
    applyPatches: (patches) => drawingAdapter.applyPatches(patches),
    removeDrawings: (ids) => drawingAdapter.removeMany(ids),
    setGroups: (groups) => drawingAdapter.setGroups(groups),
    duplicate: (ids) => duplicateDrawings(ids),
    selectDrawing: (ids) => {
      const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
      drawingAdapter.select(list);
      touchDrawings?.select(list, { open: false });
    },
    preview: drawingPreview,
    capabilities: drawingAdapter.capabilities?.() ?? {},
    getScopeKey: () => storeKey(),
    getTemplates: () => drawingTemplates(),
    saveTemplate: saveDrawingTemplate,
    deleteTemplate: deleteDrawingTemplate,
    getTheme: () => settings.theme,
    onTheme: applyTheme,
  });
  drawingStyleController = controller;
  const container = el('div', { className: 'drawing-style-panel' });
  show('Çizim Stili & Nesne Ağacı', container);
  drawingStyleUI = mountDrawingStyleUI(container, controller, {
    onClose: () => {
      drawingStyleUI?.destroy?.();
      drawingStyleUI = null;
      if (drawingStyleController === controller) drawingStyleController = null;
      sheet.close();
    },
    onTools: () => {
      drawingStyleUI?.destroy?.();
      drawingStyleUI = null;
      if (drawingStyleController === controller) drawingStyleController = null;
      sheet.close();
      showDraw();
    },
  });
  if (selectedId != null) {
    controller.select(selectedId);
    // Controller seçimi mount sonrasında yapılır; panelin ilk render'ını
    // ayrıca tetiklemez. Seçili nesnenin kontrolleri hemen görünmeli.
    drawingStyleUI.renderTree();
    drawingStyleUI.renderStyle();
  }
  return controller;
}

const DRAW_GROUPS = [
  { title: 'Klasik Teknik', icon: ICONS.line, cls: '', ids: ['destek', 'trend', 'kanal', 'fibonacci', 'formasyon'] },
  { title: 'Akıllı Para (ICT)', icon: ICONS.layers, cls: 'ict', ids: ['yapi', 'bosluk', 'orderblock', 'likidite'] },
  { title: 'Risk Yönetimi', icon: ICONS.shield, cls: 'risk', ids: ['plan'] },
];

// Çizim paletinden bir eyleme geçerken sohbetin grafik üzerindeki pointer
// bölgesini kapatıp kullanıcıyı doğrudan dokunmatik düzenleme yüzeyine al.
function enterDrawingSurface() {
  if (currentView !== 'chart') goView('chart');
  openChat(false);
  $('ask').blur();
}

const DRAW_RECENT_KEY = 'drawRecent';
// Son kullanılan çizim araçları (en yeni başta, en çok 8).
function rememberDrawTool(type) {
  const prev = loadList(DRAW_RECENT_KEY).filter((t) => t !== type);
  saveStorage(DRAW_RECENT_KEY, [type, ...prev].slice(0, 8));
}

async function showDraw() {
  try { await ensureChart(assetId()); } catch (error) { showToast('Grafik açılamadı', humanizeError(error)); return; }
  if (!touchDrawings || !vela) { showToast('Dokunmatik çizim katmanı hazır değil'); return; }
  const on = new Set(auto ? auto.active() : []);
  const byId = new Map(tools.map((t) => [t.id, t]));
  const catalog = vela.touchDrawingCatalog();
  const body = [];
  const styleEntry = el('button', { className: 'row lead' },
    avIcon(ICONS.layers, 'ict'),
    el('span', { className: 'grow' }, el('strong', { textContent: 'Stil ve nesne ağacı' }), el('small', { textContent: 'Renk, tipografi, katman, grup ve görünürlük' })),
    svg(ICONS.chevron));
  styleEntry.onclick = () => {
    sheet.close();
    showDrawingStyle().catch((error) => showToast('Stil paneli açılamadı', humanizeError(error)));
  };
  body.push(styleEntry);
  const smart = el('button', { className: 'row lead' },
    avIcon(ICONS.spark, 'ict'),
    el('span', { className: 'grow' }, el('strong', { textContent: 'Yapay zekâ özel çizsin' }), el('small', { textContent: 'Yapıyı inceler, tespit edip canlı çizer' })),
    svg(ICONS.chevron));
  smart.onclick = () => { sheet.close(); submit('Bu grafiğe özel çiz'); };
  body.push(smart);

  const selectMode = el('button', { type: 'button', className: 'row lead touch-mode-row plain' },
    avIcon(ICONS.line),
    el('span', { className: 'grow' }, el('strong', { textContent: 'Seç · sürükle · büyüt' }), el('small', { textContent: 'Manuel ve AI çizimleri aynı dokunmatik katmanda düzenlenir' })),
    svg(ICONS.chevron));
  selectMode.onclick = () => {
    // Sheet kapanırken odağı eski chat input'una geri verebilir; bu yüzden
    // sohbeti ancak kapanıştan sonra kapatıyoruz.
    sheet.close();
    enterDrawingSurface();
    touchDrawings.disarm();
    touchDrawings.setEnabled(true);
    showToast('Nesne düzenleme aktif', 'Nesneye dokun; sürükle veya tutamaçtan büyüt');
  };
  body.push(selectMode);

  const search = el('input', { className: 'touch-tool-search', type: 'search', placeholder: 'Çizim aracı ara…', ariaLabel: 'Çizim aracı ara' });
  const group = el('select', { className: 'touch-tool-group', ariaLabel: 'Çizim grubu' },
    el('option', { value: 'all', textContent: 'Tüm araçlar' }),
    ...[...new Set(catalog.map((tool) => tool.group))].map((id) => el('option', { value: id, textContent: vela.TOUCH_GROUP_LABELS[id] ?? id })));
  const grid = el('div', { className: 'touch-tool-grid' });
  const renderTools = () => {
    const query = search.value.trim().toLocaleLowerCase('tr');
    const items = catalog.filter((tool) => (group.value === 'all' || tool.group === group.value)
      && (!query || `${tool.label} ${tool.type} ${tool.groupLabel}`.toLocaleLowerCase('tr').includes(query)));
    const makeToolButton = (tool) => {
      const iconEl = svg(tool.icon ?? ICONS.line);
      for (const [ax, ay] of vela.TOOL_ANCHORS?.[tool.type] ?? []) {
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', String(ax)); dot.setAttribute('cy', String(ay));
        dot.setAttribute('r', '1.7'); dot.setAttribute('class', 'tool-anchor');
        iconEl.append(dot);
      }
      const button = el('button', { type: 'button', className: 'touch-tool' },
        el('span', { className: 'touch-tool-icon', ariaHidden: 'true' }, iconEl),
        el('span', { className: 'touch-tool-copy' }, el('strong', { textContent: tool.label }), el('small', { textContent: vela.touchToolHint(tool) })));
      button.dataset.tool = tool.type;
      button.title = `${tool.label} · ${tool.groupLabel}`;
      button.onclick = () => {
        try {
          rememberDrawTool(tool.type);
          sheet.close();
          enterDrawingSurface();
          touchDrawings.arm(tool.type);
          showToast(`${tool.label} aktif`, tool.hint);
        } catch (error) { showToast('Araç açılamadı', humanizeError(error)); }
      };
      return button;
    };
    // Son kullanılan araçlar (yalnız boş arama ve "Tüm araçlar" görünümünde) en üstte, hızlı erişim için.
    const recents = !query && group.value === 'all'
      ? loadList(DRAW_RECENT_KEY).map((t) => catalog.find((c) => c.type === t)).filter(Boolean).slice(0, 5)
      : [];
    const recentIds = new Set(recents.map((t) => t.type));
    grid.replaceChildren(
      ...(recents.length ? [el('div', { className: 'touch-tool-sect', textContent: 'Son kullanılanlar' }), ...recents.map(makeToolButton), el('div', { className: 'touch-tool-sect', textContent: 'Tüm araçlar' })] : []),
      ...items.filter((tool) => !recentIds.has(tool.type)).map(makeToolButton));
    if (!items.length) grid.replaceChildren(emptyState('Eşleşen araç yok', 'Farklı bir anahtar kelime deneyin ya da aramayı temizleyin.'));
  };
  search.oninput = renderTools;
  group.onchange = renderTools;
  body.push(el('div', { className: 'touch-tool-filters' }, search, group), grid);

  // Önceki hazır/AI çizim akışı korunur; manuel paletin altında sade bir detay
  // olarak açılır. Böylece 79 Vela aracı ana listeyi bozmaz.
  const aiDetails = el('details', { className: 'draw-ai-details' }, el('summary', { textContent: 'Hazır / AI çizimleri' }));
  for (const g of DRAW_GROUPS) {
    const items = g.ids.map((id) => byId.get(id)).filter(Boolean);
    if (!items.length) continue;
    const activeCount = items.filter((t) => on.has(t.id)).length;
    aiDetails.append(el('div', { className: 'sect' }, g.title, activeCount ? el('span', { className: 's-badge', textContent: `${activeCount} aktif` }) : ''));
    for (const t of items) {
      const mark = svg(ICONS.check, 'tick');
      const b = el('button', { className: 'row' },
        avIcon(g.icon, g.cls),
        el('span', { className: 'grow' }, t.title, el('small', { textContent: t.hint })), mark);
      b.setAttribute('aria-pressed', String(on.has(t.id)));
      b.onclick = async () => {
        const activeNow = b.getAttribute('aria-pressed') === 'true';
        sheet.close();
        try {
          const r = await executeManualDrawingOperation({ type: activeNow ? 'erase' : 'draw', tool: t.id });
          if (!activeNow) { openChat(); say(r); } else showToast(`${t.title} kaldırıldı`);
        } catch (e) { openChat(); say(humanizeError(e), 'err'); }
      };
      aiDetails.append(b);
    }
  }
  body.push(aiDetails);
  const count = hasChart() ? chart().drawings.all().length : 0;
  const foot = el('div', {},
    el('button', { className: `btn ${count ? 'danger' : ''}`, textContent: count ? `Tüm çizimleri temizle (${count})` : 'Grafikte çizim yok', disabled: !count, onclick: () => { executeManualDrawingOperation({ type: 'clear' }).then(() => sheet.close()).catch((e) => showToast('Çizimler temizlenemedi', humanizeError(e))); } }));
  foot.dataset.foot = '1';
  body.push(foot);
  renderTools();
  show('Çizim Araçları', ...body);
}

// İndikatörler
async function showIndicators() {
  await ensureChart(assetId());
  const activeIds = () => new Set(chart().indicators().flatMap((h) => [h.nativeType, h.type].filter(Boolean)));
  const body = [];
  const aiRow = el('button', { className: 'row lead' },
    avIcon(ICONS.spark, 'ict'),
    el('span', { className: 'grow' }, el('strong', { textContent: 'AI ile Pine indikatör yaz' }), el('small', { textContent: 'Örn. "RSI 30 altına inince ok koyan indikatör yaz"' })),
    svg(ICONS.chevron));
  aiRow.onclick = () => { sheet.close(); submit('RSI 30 altına inince işaret koyan bir indikatör yaz'); };
  body.push(aiRow);

  const maSeg = el('div', { className: 'seg' });
  for (const pr of MA_PRESETS) {
    const b = el('button', { className: 'btn sm', textContent: pr.label, type: 'button' });
    b.onclick = async () => {
      sheet.close();
      try { await perform({ type: 'indicator', id: 'moving-average', inputs: pr }, { silent: true }); }
      catch (e) { showToast('Hata', humanizeError(e)); }
    };
    maSeg.append(b);
  }
  body.push(el('div', { className: 'sect', textContent: 'Hızlı Ortalamalar' }), el('div', { className: 'pad' }, maSeg));

  for (const g of INDICATOR_GROUPS) {
    const actCount = g.items.filter((it) => it.id !== 'moving-average' && activeIds().has(it.id)).length;
    body.push(el('div', { className: 'sect' }, g.title, actCount ? el('span', { className: 's-badge', textContent: `${actCount} açık` }) : ''));
    for (const it of g.items) {
      if (it.id === 'moving-average') continue;
      const isOn = activeIds().has(it.id);
      const mark = svg(ICONS.check, 'tick');
      const row = el('button', { className: 'row' },
        el('span', { className: 'grow' }, it.name, el('small', { textContent: it.hint })), mark);
      row.setAttribute('aria-pressed', String(isOn));
      row.onclick = async () => {
        try {
          const onNow = activeIds().has(it.id);
          await perform({ type: onNow ? 'remove_indicator' : 'indicator', id: it.id }, { silent: true });
          row.setAttribute('aria-pressed', String(!onNow));
        } catch (e) { showToast('Hata', humanizeError(e)); }
      };
      body.push(row);
    }
  }
  // v7.6: ajanın ekledikleri — "Ajan" rozetli, açılışta pasif; tıklayınca aktifleşir.
  try {
    const agentNative = loadList('agentIndicators');
    const agentPine = loadList('agentPine');
    if (agentNative.length || agentPine.length) {
      body.push(el('div', { className: 'sect', textContent: 'Ajanın Ekledikleri' }));
      const badge = () => el('span', { className: 's-badge', textContent: 'Ajan' });
      for (const sp of agentNative) {
        const isOn = hasChart() && chart().indicators().some((h) => h.nativeType === sp.type && inputsMatchSpec(sp.inputs, safeInputValues(h)));
        const row = el('button', { className: 'row lead' },
          avIcon(ICONS.spark, 'ict'),
          el('span', { className: 'grow' }, el('strong', { textContent: nameOf(sp.type) ?? sp.type }), el('small', { textContent: isOn ? 'Açık · ajan ekledi' : 'Kapalı · açmak için dokunun' })),
          badge());
        row.onclick = async () => {
          sheet.close();
          try {
            await ensureChart(assetId());
            const hits = chart().indicators().filter((h) => h.nativeType === sp.type && inputsMatchSpec(sp.inputs, safeInputValues(h)));
            if (hits.length) hits.forEach((h) => { agentIndicators.delete(h.id); h.remove(); });
            else {
              const h = chart().addNativeIndicator(sp.type, { inputs: sp.inputs ?? {} });
              if (h) agentIndicators.set(h.id, { type: sp.type, title: h.title ?? null, inputs: sp.inputs ?? {} });
            }
            showToast(isOn ? 'Ajan indikatörü kaldırıldı' : 'Ajan indikatörü açıldı');
          } catch (e) { showToast('Hata', humanizeError(e)); }
        };
        body.push(row);
      }
      for (const sp of agentPine) {
        const runningHandle = hasChart() ? chart().indicators().find((h) => agentPineRuns.has(h.id) && agentPineRuns.get(h.id).code === sp.code) : null;
        const row = el('button', { className: 'row lead' },
          avIcon(ICONS.spark, 'ict'),
          el('span', { className: 'grow' }, el('strong', { textContent: sp.title || 'Ajan Pine scripti' }), el('small', { textContent: runningHandle ? 'Çalışıyor · ajan scripti' : 'Durduruldu · çalıştırmak için dokunun' })),
          badge());
        row.onclick = async () => {
          sheet.close();
          try {
            if (runningHandle) { runningHandle.remove(); showToast('Ajan scripti durduruldu'); return; }
            showToast('Ajan scripti çalıştırılıyor…');
            const r = await execAgentPine(sp.code);
            showToast(r.ok ? 'Ajan scripti çalışıyor' : 'Çalışmadı', r.ok ? undefined : r.error);
          } catch (e) { showToast('Hata', humanizeError(e)); }
        };
        body.push(row);
      }
      const cleanBtn = el('button', { type: 'button', className: 'btn danger sm', textContent: 'Ajan öğelerini toplu temizle' });
      cleanBtn.onclick = async () => {
        try {
          if (hasChart()) chart().indicators().filter((h) => sourceOfHandle(h) === 'agent').forEach((h) => h.remove());
          const previousIndicators = new Map(agentIndicators);
          const previousPineRuns = new Map(agentPineRuns);
          agentIndicators.clear();
          agentPineRuns.clear();
          const result = writeStorageBatch([['agentIndicators', []], ['agentPine', []]]);
          if (!result.ok) {
            agentIndicators.clear(); for (const [id, value] of previousIndicators) agentIndicators.set(id, value);
            agentPineRuns.clear(); for (const [id, value] of previousPineRuns) agentPineRuns.set(id, value);
            throw storageFailureError(result, 'Ajan öğeleri kalıcı olarak temizlenemedi.');
          }
          sheet.close();
          showToast('Ajan öğeleri temizlendi');
        } catch (e) { showToast('Hata', humanizeError(e)); }
      };
      body.push(el('div', { className: 'pad' }, cleanBtn));
    }
  } catch { /* ajan bölümü kritik değil */ }
  show('İndikatörler', ...body);
}
$('btn-ind').onclick = () => showIndicators().catch((error) => showToast('İndikatörler açılamadı', humanizeError(error)));
$('btn-draw').onclick = showDraw;

// ---------- Alarmlar ----------
function syncAlarmBadge() {
  for (const id of ['alarm-badge', 'hub-alarm-badge']) {
    const b = $(id);
    if (!b) continue;
    b.hidden = !alerts.length;
    b.textContent = alerts.length || '';
  }
}
function showAlarms(presetId = assetId()) {
  const a = findAsset(presetId) ?? asset();
  const cond = el('div', { className: 'seg' });
  let mode = 'above';
  const mk = (v, label) => {
    const b = el('button', { className: 'btn', textContent: label, type: 'button' });
    b.setAttribute('aria-pressed', String(mode === v));
    b.onclick = () => { mode = v; cond.replaceChildren(mk('above', '≥ Üstüne çıkınca'), mk('below', '≤ Altına inince')); };
    return b;
  };
  cond.append(mk('above', '≥ Üstüne çıkınca'), mk('below', '≤ Altına inince'));
  const curPrice = tapeQuotes.get(a.id)?.price ?? (assetId() === a.id && loaded.bars.length ? loaded.bars.at(-1)?.close : null);
  const price = el('input', { type: 'number', inputMode: 'decimal', min: '0', step: 'any', placeholder: 'Hedef seviye', ariaLabel: 'Alarm seviyesi' });
  if (curPrice != null) price.value = String(+curPrice.toFixed(a.decimals));

  const presets = curPrice != null ? el('div', { className: 'preset-row' }, ...[-5, -2, 2, 5].map((p) =>
    el('button', { type: 'button', className: 'btn sm', textContent: `${p > 0 ? '+' : '−'}%${Math.abs(p)}`, onclick: () => {
      price.value = String(+(curPrice * (1 + p / 100)).toFixed(a.decimals));
      mode = p > 0 ? 'above' : 'below';
      cond.replaceChildren(mk('above', '≥ Üstüne çıkınca'), mk('below', '≤ Altına inince'));
    } }))) : null;

  const state = el('p', { className: 'note', role: 'status' });
  const saveBtn = el('button', { className: 'btn main', textContent: 'Alarmı kur' });
  saveBtn.onclick = () => {
    const al = makeAlert({ assetId: a.id, condition: mode, price: price.value });
    if (!al) { state.textContent = 'Geçerli bir seviye yaz.'; return; }
    const previous = alerts;
    alerts = [...alerts, al];
    if (!saveWithRollback('alerts', alerts, () => { alerts = previous; }, 'Alarm kaydedilemedi')) {
      state.textContent = 'Alarm kaydedilemedi; değişiklik geri alındı.';
      return;
    }
    syncAlarmBadge();
    showToast('Alarm kuruldu', `${a.name} ${mode === 'above' ? '≥' : '≤'} ${fmtPrice(al.price, a)}`);
    showAlarms(a.id);
  };
  const testBtn = el('button', { className: 'btn', textContent: 'Test et', type: 'button', onclick: async () => {
    try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* yok */ }
    const level = price.value ? fmtPrice(Number(price.value), a) : '–';
    alarmHaptic();
    showAlarmBanner([`${a.name} ${mode === 'above' ? '≥' : '≤'} ${level} · test uyarısı`]);
    showToast('Test uyarısı gösterildi', 'Arka planda bildirim için bulut yedeği gerekir.');
  } });

  const rowOf = (x) => {
    const xa = findAsset(x.assetId);
    const del = el('button', { className: 'btn sm danger', textContent: 'Sil', onclick: () => {
      const previous = alerts;
      alerts = alerts.filter((y) => y.id !== x.id);
      if (!saveWithRollback('alerts', alerts, () => { alerts = previous; }, 'Alarm silinemedi')) return;
      syncAlarmBadge(); showAlarms(a.id);
    } });
    return el('div', { className: 'item' },
      el('button', { className: 'row', onclick: () => { sheet.close(); openAsset(x.assetId, { switchToChart: true }).catch(() => {}); } },
        el('span', { className: 'grow' }, `${TAPE_SHORT[xa?.code] ?? xa?.code ?? x.assetId} ${x.condition === 'above' ? '≥' : '≤'} ${xa ? fmtPrice(x.price, xa) : num(x.price)}`, el('small', { textContent: `${xa?.name ?? ''} · tek seferlik` }))),
      del);
  };
  // v7.7 kaçırılmış alarmlar (P2-12): uygulama kapalıyken worker'ın tetikledikleri.
  const cloudBox = el('div', { className: 'pad' }, el('p', { className: 'note', textContent: 'Buluttaki kaçırılmış alarmlar çekiliyor…' }));
  (async () => {
    const cfg = cfgFrom(settings);
    if (!cfg) { cloudBox.replaceChildren(el('p', { className: 'note', textContent: 'Kaçırılmış alarmlar için Worker yapılandırması gerekir (Ayarlar → MCP Köprüsü).' })); return; }
    try {
      const events = await restAlarmEvents(cfg);
      if (!events.length) { cloudBox.replaceChildren(el('p', { className: 'note', textContent: 'Kaçırılmış alarm yok. Uygulama kapalıyken tetiklenenler burada listelenir.' })); return; }
      const ackBtn = el('button', {
        type: 'button', className: 'btn sm', textContent: 'Görüldü işaretle',
        onclick: async () => {
          ackBtn.disabled = true;
          try {
            if (await restAlarmAck(cfg)) showAlarms(a.id);
            else {
              ackBtn.disabled = false;
              showToast('Alarm onayı başarısız', 'Sunucu onay isteğini kabul etmedi.');
            }
          } catch (error) {
            ackBtn.disabled = false;
            showToast('Alarm onayı başarısız', humanizeError(error));
          }
        },
      });
      cloudBox.replaceChildren(
        ...events.slice().reverse().map((ev) => {
          const xa = findAsset(ev.assetId);
          return el('div', { className: 'item' },
            el('div', { className: 'row' },
              el('span', { className: 'grow' }, `${xa?.code ?? ev.assetId} ${ev.condition === 'above' ? '≥' : '≤'} ${xa ? fmtPrice(ev.price, xa) : num(ev.price)}`,
                el('small', { textContent: `Görülen: ${xa ? fmtPrice(ev.seenPrice, xa) : num(ev.seenPrice)} · ${ev.at ?? ''}` }))));
        }),
        el('div', { className: 'acts' }, ackBtn));
    } catch (e) {
      cloudBox.replaceChildren(el('p', { className: 'note', textContent: `Bulut alarmları alınamadı: ${humanizeError(e)}` }));
    }
  })();

  const mine = alerts.filter((x) => x.assetId === a.id);
  const others = alerts.filter((x) => x.assetId !== a.id);
  show('Fiyat Alarmları',
    el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: `${a.name} (${a.code})` }), curPrice != null ? el('span', { className: 'note', textContent: fmtPrice(curPrice, a) }) : ''),
      el('label', { textContent: 'Koşul' }), cond,
      el('label', { textContent: 'Seviye' }), price,
      ...(presets ? [presets] : []),
      el('div', { className: 'acts' }, saveBtn, testBtn), state),
    el('div', { className: 'sect' }, 'Bu Varlık', mine.length ? el('span', { className: 's-badge', textContent: `${mine.length}` }) : ''),
    ...(mine.length ? mine.map(rowOf) : [emptyState('Bu varlık için alarm yok', 'Grafikte bir fiyat seviyesine dokunarak alarm kurabilirsin.', { label: 'Grafiğe git', onClick: () => goView('chart') })]),
    ...(others.length ? [el('div', { className: 'sect' }, 'Diğer Alarmlar', el('span', { className: 's-badge', textContent: `${others.length}` })), ...others.map(rowOf)] : []),
    el('div', { className: 'sect' }, 'Kaçırılmış Alarmlar (Bulut)'),
    cloudBox);
}
$('btn-alarm').onclick = () => showAlarms();
$('btn-hub-alarm').onclick = () => showAlarms();
syncAlarmBadge();

// ---------- Alarm bildirimi (uygulama içi) ----------
// Alarm yalnız 4 sn'lik toast ile duyuruluyordu; kullanıcı başka ekrandayken
// kaçırıyordu. Artık üstte kalıcı bir uyarı bandı + hafif titreşim var.
let alarmBannerEl = null;
let alarmBannerTimer = null;

function alarmHaptic() {
  try { navigator.vibrate?.([140, 70, 140]); } catch { /* titreşim yok */ }
}

function dismissAlarmBanner() {
  clearTimeout(alarmBannerTimer);
  const node = alarmBannerEl;
  alarmBannerEl = null;
  if (!node) return;
  node.classList.add('fade');
  setTimeout(() => node.remove(), calm ? 0 : 200);
}

function showAlarmBanner(lines) {
  const items = (Array.isArray(lines) ? lines : [lines]).filter(Boolean);
  if (!items.length) return;
  // Eski bant anında kaldırılır: aynı id'li iki düğüm aynı anda bulunmasın.
  clearTimeout(alarmBannerTimer);
  alarmBannerEl?.remove();
  alarmBannerEl = null;
  const closeBtn = el('button', {
    type: 'button', className: 'ab-close', ariaLabel: 'Alarm uyarısını kapat',
    onclick: dismissAlarmBanner, textContent: '×',
  });
  const node = el('div', { id: 'alarm-banner', role: 'alert' },
    el('span', { className: 'ab-dot', ariaHidden: 'true' }),
    el('div', { className: 'ab-body' },
      el('strong', { textContent: items.length > 1 ? `${items.length} alarm tetiklendi` : 'Alarm tetiklendi' }),
      ...items.slice(0, 3).map((line) => el('small', { textContent: line })),
      items.length > 3 ? el('small', { textContent: `+${items.length - 3} alarm daha` }) : ''),
    closeBtn);
  document.body.append(node);
  alarmBannerEl = node;
  alarmBannerTimer = setTimeout(dismissAlarmBanner, 15_000);
}

async function checkAlarmLoop() {
  if (!alerts.length || document.hidden) return;
  // v7.7 poll disiplini (P0-3): BIST seansı kapalıyken BIST alarmları yoklanmaz
  // (emtia/döviz alarmları her zaman yoklanır).
  const bistOpen = isBistSessionOpen();
  const ids = [...new Set(alerts.map((x) => x.assetId).filter((id) => bistOpen || findAsset(id)?.market !== 'BIST'))];
  if (!ids.length) return;
  const prices = {};
  await Promise.all(ids.map(async (id) => { try { const q = await quoteAsset(id); prices[id] = q.price; tapeQuotes.set(id, q); } catch { /* atlanır */ } }));
  const { fired, remaining } = checkAlerts(alerts, prices);
  if (!fired.length) return;
  const previous = alerts;
  alerts = remaining;
  if (!saveWithRollback('alerts', alerts, () => { alerts = previous; }, 'Tetiklenen alarm kaydı güncellenemedi')) return;
  syncAlarmBadge();
  const bannerLines = [];
  for (const f of fired) {
    const a = findAsset(f.assetId);
    const label = `${a?.name ?? f.assetId}: ${fmtPrice(f.seenPrice, a)} (${f.condition === 'above' ? '≥' : '≤'} ${fmtPrice(f.price, a)})`;
    showToast('Alarm tetiklendi', label);
    say(`Alarm tetiklendi: ${label}. Tek seferlik alarm listeden kaldırıldı.`, 'note');
    bannerLines.push(label);
  }
  if (bannerLines.length) { alarmHaptic(); showAlarmBanner(bannerLines); }
}
setInterval(checkAlarmLoop, 30_000);

// ---------- MCP Köprüsü (Bulut AI Ajanları için canlı telefon bağlantısı) ----------
/** MCP varlık ve zaman dilimini deterministik olarak açar, yeni TF barlarının yüklenmesini bekler. */
async function ensureSymbolAndTf(symbol, timeframe) {
  let targetId = activeAssetId;
  if (symbol) {
    const a = findAsset(canonicalAssetId(symbol));
    if (!a) throw new Error(`Varlık bulunamadı: ${symbol}`);
    targetId = a.id;
  } else if (currentView !== 'chart') {
    await goView('chart');
    await ensureChart();
  }
  if (activeAssetId !== targetId || currentView !== 'chart') {
    await openAsset(targetId, { switchToChart: true });
  } else if (!hasChart()) {
    await ensureChart(targetId);
  }
  const warnings = [];
  let timeframeApplied = false;
  let requestedTf = null;
  if (timeframe) {
    requestedTf = normTf(timeframe);
    if (requestedTf == null) {
      // v7.3.0 (sıkı doğrulama): geçersiz zaman dilimi sessizce yutulmaz.
      const err = new Error(`Geçersiz zaman dilimi: ${timeframe}. Kabul edilenler: 1, 5, 15, 30, 60, 120, 240, 1D/1G, 1W, 1M (15m, 1h, 4h, 1d gibi kısa yazımlar da geçerli).`);
      err.code = 'invalid_timeframe';
      throw err;
    }
    if (hasChart()) {
      const velaTf = { D: '1D', M: '1M' }[requestedTf] ?? requestedTf;
      try {
        const setter = ws?.active?.setTimeframe ?? chart().setTimeframe;
        if (typeof setter === 'function') {
          pendingTf = requestedTf;
          activeTf = requestedTf;
          if (ws?.active?.setTimeframe) ws.active.setTimeframe(velaTf);
          else chart().setTimeframe(velaTf);
          syncMbar();
          if (tf() !== requestedTf) await arrive(() => tf() === requestedTf);
          timeframeApplied = tf() === requestedTf;
          if (timeframeApplied) { activeTf = requestedTf; pendingTf = null; }
          else warnings.push(`Zaman dilimi ${requestedTf} henüz uygulanmadı (grafik ${tf()}).`);
        } else {
          warnings.push(`Zaman dilimi uygulanamadı (setTimeframe desteklenmiyor): ${velaTf}`);
        }
      } catch (e) {
        warnings.push(`Zaman dilimi uygulanamadı (${e?.message || String(e)}): ${velaTf}`);
        pendingTf = null;
      }
    } else {
      warnings.push('Grafik henüz hazır olmadığı için zaman dilimi uygulanamadı.');
    }
  }
  const expectedTf = tf();
  const expectedKey = `${assetId()}|${expectedTf}`;
  const needForce = loaded.key !== expectedKey || (timeframe && timeframeApplied);
  try {
    await ready({ needChart: true, force: needForce });
  } catch (e) {
    warnings.push(`Bar verisi yenilenemedi: ${e?.message || String(e)}`);
  }
  // Yeni zaman dilimi / varlık barlarının gerçekten gelmesini bekle (en fazla 6 sn)
  for (let i = 0; i < 60 && (loaded.key !== expectedKey || !loaded.bars.length); i++) {
    try { await ready({ needChart: true, force: true }); } catch { /* tekrar dene */ }
    if (loaded.key === expectedKey && loaded.bars.length) break;
    await sleep(100);
  }
  const bs = loaded.key === expectedKey && loaded.bars.length ? loaded.bars : bars();
  return { symbol: activeAssetId, timeframe: expectedTf, requestedTf, timeframeApplied, bars: bs, barsAvailable: bs.length, warnings };
}

// Grafikte gerçekten duran (Vela'ya kaydedilmiş) çizim nesnesi sayısı: görünürlük teyidi (H-01).
const countRendered = (toolKey) => {
  try {
    const live = new Set(chart().drawings.all().map((d) => d.id));
    return (auto?.owned?.[toolKey] ?? []).filter((id) => live.has(id)).length;
  } catch { return 0; }
};
let mcpUiUpdater = null;
let assistantActionService = null;
const proposalCards = new Map();

function proposalPreviewRows(proposal) {
  return (proposal?.operations ?? []).map((operation, index) => {
    const params = operation?.params ?? operation ?? {};
    const type = String(operation?.type ?? operation?.method ?? 'işlem');
    const target = operation?.symbol ?? params.symbol ?? params.assetId ?? params.ticker ?? null;
    const timeframe = operation?.timeframe ?? params.timeframe ?? params.tf ?? null;
    const detail = params.tool
      ? (isTool(params.tool) ? toolTitle(params.tool) : String(params.tool))
      : params.id && ['indicator', 'remove_indicator'].includes(type)
        ? (nameOf(params.id) ?? String(params.id))
        : type;
    const targetLabel = target ? ` · ${target}` : '';
    const timeframeLabel = timeframe ? ` · ${TF[timeframe] ?? timeframe}` : '';
    return el('div', { className: 'proposal-preview-row' },
      el('strong', { textContent: `${index + 1}. ${detail}` }),
      el('small', { textContent: `${targetLabel || ' · Aktif grafik'}${timeframeLabel}` }));
  });
}

function showProposalPreview(proposal) {
  if (!proposal) return;
  const rows = proposalPreviewRows(proposal);
  const body = el('div', { className: 'proposal-preview' },
    el('p', { className: 'note', textContent: `Hedef kapsam: ${proposal.scopeKey}` }),
    rows.length ? el('div', { className: 'proposal-preview-list' }, ...rows)
      : el('p', { className: 'note', textContent: 'Bu istek için işlem detayı bulunmuyor.' }),
    el('p', { className: 'note', textContent: 'Bu ekran yalnızca önizlemedir; kalıcı değişiklik yapılmadı. Onaylamak için karttaki uygulama düğmesini kullanın.' }));
  const foot = el('div', {}, el('button', {
    type: 'button', className: 'btn', textContent: 'Kapat', onclick: () => sheet.close(),
  }));
  foot.dataset.foot = '1';
  show('İşlem önizlemesi', body, foot);
}

function paintProposalCard(proposal, result = null, { append = false } = {}) {
  if (!proposal) return null;
  const card = renderActionCard(proposal, {
    result,
    onPreview: (p) => showProposalPreview(p),
    onApprove: async (p) => {
      try {
        if (p.source === 'mcp') await mcpBridge.approveProposal(p.id, { scopeKey: storeKey() });
        else await assistantActionService.approve(p.id, { scopeKey: storeKey() });
      } catch (e) { showToast('Onay uygulanamadı', humanizeError(e)); }
    },
    onReject: (p) => {
      try {
        if (p.source === 'mcp') mcpBridge.rejectProposal(p.id, 'Kullanıcı onay kartından reddetti.');
        else assistantActionService.reject(p.id, 'Kullanıcı onay kartından reddetti.');
      } catch (e) { showToast('Proposal reddedilemedi', humanizeError(e)); }
    },
    onCancel: (p) => {
      try {
        if (p.source === 'mcp') mcpBridge.cancelProposal(p.id, 'Kullanıcı iptal etti.');
        else assistantActionService.cancel(p.id, 'Kullanıcı iptal etti.');
      } catch (e) { showToast('Proposal iptal edilemedi', humanizeError(e)); }
    },
  });
  if (!card) return null;
  const previous = proposalCards.get(proposal.id);
  if (previous) previous.replaceWith(card);
  else if (append) activeLogEl().append(card);
  proposalCards.set(proposal.id, card);
  scrollChatEnd();
  return card;
}
function showMcpProposal(payload, proposal) {
  paintProposalCard(proposal, { status: proposal.status, summary: payload.summary }, { append: true });
  if (!document.hidden) {
    if (currentView === 'chart') openChat(true);
    showToast('MCP onayı bekleniyor', `${proposal.scopeKey} · kalıcı işlem yapılmadı`);
  }
}

// AI/offline/result.actions ve MCP aynı proposal kapısından geçer. Bütün
// mutating istekler önce önizleme/kart gösterir; executor yalnız kullanıcı
// onayından sonra transaction'a girer.
assistantActionService = new AssistantActionService({
  executor: async (operations, { proposal = null, source = 'chat', signal = null } = {}) => {
    return executeAssistantOperations(operations, { proposal, source, signal });
  },
  onProposal: (proposal) => {
    paintProposalCard(proposal, { status: proposal.status, summary: 'AI işlemi için preview ve kullanıcı onayı bekleniyor.' }, { append: true });
    if (!document.hidden) showToast('AI onayı bekleniyor', `${proposal.scopeKey} · kalıcı işlem yapılmadı`);
  },
  onResult: (proposal, payload) => {
    // Proposal kartı oluşturulmuşsa sonuç aynı kartta güncellenir; UI hatası
    // yeni bir kart oluşturarak onay akışını değiştirmez.
    if (proposalCards.has(proposal.id)) paintProposalCard(proposal, payload);
    if (!document.hidden && payload?.partial) {
      showToast('AI kısmi uygulama', 'Bazı nesneler doğrulanamadı; tam başarı olarak bildirilmedi.');
    } else if (!document.hidden && payload?.status && payload.status !== 'applied') {
      showToast(`AI işlemi: ${payload.status}`, payload.error || payload.reason || 'Kalıcı mutation uygulanmadı.');
    }
  },
});

function assistantContext(extra = {}) {
  return { symbol: assetId(), timeframe: tf(), scopeKey: storeKey(), ...extra };
}
async function requestAssistantActions(actions, { source = 'offline', signal = null, context = {} } = {}) {
  return assistantActionService.request(actions, {
    source,
    signal,
    context: assistantContext(context),
  });
}
function assistantNotes(result) {
  if (result?.status !== 'executed') return [];
  return (Array.isArray(result.results) ? result.results : [result.results]).filter((note) => note != null && note !== '');
}

const mcpBridge = new McpBridgeClient({
  getConfig: () => settings.mcp,
  asyncApproval: true,
  requireApprovalHandshake: true,
  approvedOperationExecutor: executeApprovedMcpOperations,
  getCommandContext: () => ({ symbol: assetId(), timeframe: tf(), scopeKey: storeKey() }),
  onProposal: showMcpProposal,
  onState: (st) => {
    if (typeof mcpUiUpdater === 'function') mcpUiUpdater(st);
  },
  // Ajan grafikte bir şey değiştirdiğinde kullanıcıya anlık ve kısa bildirim (manipülasyonsuz şeffaflık).
  onCommand: (e) => {
    if (e.approvalResult && e.proposalId) {
      const proposal = mcpBridge.getProposal(e.proposalId);
      if (proposal) paintProposalCard(proposal, e);
      if (document.hidden) return;
      if (e.partial) {
        showToast('MCP kısmi uygulama', 'Bazı nesneler doğrulanamadı; tam başarı olarak bildirilmedi.');
        return;
      }
      if (e.status && e.status !== 'applied') {
        showToast(`MCP işlemi: ${e.status}`, e.note || 'Kalıcı mutation uygulanmadı.');
        return;
      }
    }
    if (document.hidden) return;
    const mutating = ['draw_layer', 'draw_custom_sketch', 'clear_drawings', 'delete_drawings', 'undo_drawing', 'open_asset', 'manage_alerts', 'toggle_watchlist', 'run_pine', 'manage_indicators', 'manage_replay', 'set_viewport'];
    if (!mutating.includes(e.tool)) return;
    const okPart = e.ok ? (e.verified === true ? `doğrulandı · ${Number(e.rendered ?? 0)} nesne` : 'çizildi') : (e.code || 'hata');
    const label = e.tool === 'draw_layer' ? 'Ajan katman çizdi' : e.tool === 'draw_custom_sketch' ? 'Ajan serbest çizim yaptı'
      : e.tool === 'run_pine' ? 'Ajan Pine çalıştırdı' : e.tool === 'manage_indicators' ? 'Ajan indikatör değiştirdi'
      : e.tool === 'manage_replay' ? 'Ajan replay kontrolü yaptı' : e.tool === 'set_viewport' ? 'Ajan görünümü ayarladı'
      : `Ajan: ${e.tool}`;
    showToast(label, `${okPart} · ${e.ms} ms`);
  },
  handlers: {
    getActiveAsset: () => ({ symbol: activeAssetId, timeframe: tf(), requestedTimeframe: pendingTf, barsAvailable: loaded.bars.length }),
    get_phone_status: () => ({
      ok: true,
      connected: mcpBridge.state === 'connected',
      foreground: typeof document !== 'undefined' ? !document.hidden : true,
      appVersion: APP_VERSION,
      build: APP_BUILD,
      schemaVersion: SCHEMA_VERSION,
      releaseNotes: RELEASE_NOTES,
      symbol: activeAssetId,
      // v7.3.0 (P2): zaman dilimi KAYNAKTAN (canlı grafik) okunur; geçiş hedefi ayrıca bildirilir.
      timeframe: tf(),
      requestedTimeframe: pendingTf,
      timeframeSwitching: pendingTf != null,
      barsAvailable: loaded.bars.length,
      activeAsset: { symbol: activeAssetId, timeframe: tf(), requestedTimeframe: pendingTf, barsAvailable: loaded.bars.length },
      marketStatus: bistStatus(),
      rttMs: mcpBridge.lastRttMs,
      clockSkewMs: mcpBridge.lastClockSkewMs,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',
      deviceClock: new Date().toISOString(),
      drawingsCount: hasChart() ? chart().drawings.all().length : 0,
      activeLayers: auto?.active?.() ?? [],
    }),
    async proxy_yahoo({ path }) {
      // proxyYahoo; path traversal, kodlanmış traversal ve ek sorgu parametrelerini
      // tarayıcı önizlemesinin /yahoo vekiliyle aynı allowlist'ten reddeder.
      return proxyYahoo(path);
    },
    async open_asset({ symbol, timeframe }) {
      const a = findAsset(symbol);
      if (!a) throw new Error(`Varlık bulunamadı: ${symbol}`);
      const res = await ensureSymbolAndTf(a.id, timeframe);
      // v7.3.0: `ok` yalnız istenen zaman dilimi GERÇEKTEN uygulandıysa true (eskiden her durumda true idi).
      const ok = timeframe ? Boolean(res.timeframeApplied) : true;
      return {
        ok,
        symbol: a.id,
        timeframe: tf(),
        requestedTimeframe: res.requestedTf ?? null,
        timeframeApplied: Boolean(res.timeframeApplied),
        barsAvailable: res.barsAvailable,
        lastBarTime: res.bars.length ? res.bars.at(-1).time : null,
        appVersion: APP_VERSION,
        build: APP_BUILD,
        schemaVersion: SCHEMA_VERSION,
        warnings: res.warnings,
      };
    },
    async draw_layer({
      layer, symbol, timeframe, clipToViewport = true,
      minTouches, exclude, maxDistancePct, barsBack, barsForward, color, semantic,
      zones: sharedZones, sharedPlan, instant = false,
    } = {}) {
      const key = String(layer || '').toLowerCase();
      if (!isTool(key)) throw new Error(`Bilinmeyen çizim katmanı: ${layer}`);
      const res = await ensureSymbolAndTf(symbol, timeframe);
      const bs = res.bars;
      if (!bs.length) throw new Error('Grafik verisi henüz yüklenmedi.');
      // Anlık çizimde imleç temizlenir; animasyonlu çizimde imleç gösterilir (draw.js şekil sınırını uygular).
      if (instant) getCursor()?.clear();
      const opts = {
        minTouches, exclude, maxDistancePct, barsBack, barsForward, color, semantic,
        sharedZones: Array.isArray(sharedZones) ? sharedZones : null,
        sharedPlan: sharedPlan && typeof sharedPlan === 'object' ? sharedPlan : null,
      };
      const cleanBars = cleanTail(closedBars(bs, res.timeframe, Date.now(), findAsset(res.symbol)?.market === 'BIST')).bars;
      if (key === 'plan' && cleanBars.length < 60) {
        return {
          ok: false, verified: false, phoneRenderConfirmed: false,
          symbol: activeAssetId, timeframe: res.timeframe, layer: key,
          barsAvailable: bs.length, drawn: 0, rendered: 0,
          reason: 'no_pattern', error: null,
          warnings: res.warnings,
          summary: 'Yeterli geçmiş veri yok (en az 60 mum gerekir).',
        };
      }
      const text = await auto.runAnimated(key, bs, instant ? null : getCursor(), {
        clipToViewport: clipToViewport !== false,
        options: opts,
        instant: instant !== false,
      });
      getCursor()?.clear();
      auto.forceFramePaint();
      keep();
      const ver = auto.lastReport ?? { ok: false, drawn: 0, rendered: 0, verified: false, verification: null };
      const rendered = countRendered(key);
      const drawn = ver.drawn ?? auto.owned[key]?.length ?? 0;
      // v7.3.0 sözleşmesi: ok = (rendered > 0). Kısmi başarı başarıdır; "hepsi doğrulandı" ayrı `verified` alanındadır.
      const ok = rendered > 0;
      const verified = Boolean(ver.verified && rendered > 0);
      const noPattern = /bulamadım|yeterli mum yok|belirgin bir formasyon yok/i.test(String(text ?? '')) && drawn === 0;
      // B1: destek katmanında gerçekten çizilen bölgeleri birebir [{ side, low, high, touches, zoneId }] olarak dön!
      let outZones = null;
      if (key === 'destek' || key === 'clean') {
        const emitted = Array.isArray(opts._emittedZones) && opts._emittedZones.length
          ? opts._emittedZones
          : zoneSet(cleanBars, opts).zones;
        outZones = emitted.map((z) => ({
          side: z.side,
          low: +Number(z.low).toFixed(2),
          high: +Number(z.high).toFixed(2),
          touches: Math.round(Number(z.touches) || 0),
          zoneId: z.zoneId ?? `${z.side === 'support' ? 'D' : 'R'}-${Math.round(Number(z.low) * 100)}-${Math.round(Number(z.high) * 100)}`,
        }));
      }
      const out = {
        ok: ok && !noPattern,
        verified,
        phoneRenderConfirmed: ok,
        verification: ver.verification ?? null,
        symbol: activeAssetId,
        timeframe: tf(),
        layer: key,
        // BOR-13/14 + BOR-24: sayaçlar ve seri sınırları ayrı ayrı, bar indeksi telefon tabanlı.
        barsAvailable: bs.length,
        barsAvailableMeaning: 'phoneLoadedBars',
        barIndexBase: 'phone',
        firstBarTime: bs[0]?.time ?? null,
        lastBarTime: bs.at(-1)?.time ?? null,
        drawn,
        drawnNow: drawn,
        // BOR-07: tuvalde duran TOPLAM nesne (bu çağrıda çizilen değil).
        canvasObjects: (() => { try { return chart()?.drawings?.all?.()?.length ?? 0; } catch { return 0; } })(),
        rendered,
        failed: Math.max(0, (ver.verification?.objectsCreated ?? drawn) - drawn),
        ids: [...(auto.owned[key] ?? [])],
        objects: (ver.objects ?? []).filter((o) => !o.verified).slice(0, 8),
        reason: noPattern ? 'no_pattern' : (ok ? null : 'render_failed'),
        warnings: res.warnings,
        error: ok || noPattern ? null : 'render_failed',
        summary: text,
        appVersion: APP_VERSION,
        build: APP_BUILD,
        schemaVersion: SCHEMA_VERSION,
      };
      if (outZones) out.zones = outZones;
      if (key === 'plan') {
        const p = opts.sharedPlan ?? tradePlan(cleanBars);
        if (p?.ok) {
          out.plan = {
            direction: p.direction ?? (p.target < p.entry ? 'short' : 'long'),
            entry: +Number(p.entry).toFixed(2),
            stop: +Number(p.stop).toFixed(2),
            target: +Number(p.target).toFixed(2),
            rr: +Number(p.rr || 0).toFixed(2),
            illustrative: true,
          };
        }
      }
      return out;
    },
    /**
     * v7.3.0 — Yıkıcı olmayan serbest çizim.
     * `append` varsayılan TRUE: önceki 'ozel' çizimler SİLİNMEZ, yenileri eklenir ve yanıtta id'leri döner.
     * `replace:true` (veya `append:false`) bilinçli olarak eski katmanı temizler.
     */
    async draw_custom_sketch({ items, points, barsBack, barsForward, symbol, timeframe, append = true, replace = false, instant = false } = {}) {
      if (!Array.isArray(items) || !items.length) throw new Error('Uygulanacak çizim bulunamadı.');
      const doReplace = replace === true || append === false;
      const res = await ensureSymbolAndTf(symbol, timeframe);
      const bs = res.bars;
      if (!bs.length) throw new Error('Grafik verisi henüz yüklenmedi.');
      if (instant) getCursor()?.clear();
      const norm = normalizeSketch(items, points, bs, { barsBack, barsForward });
      const before = (auto.owned.ozel ?? []).length;
      const said = await auto.sketch(norm.items, norm.points, bs, () => sleep(0), {
        instant: instant === true, cursor: instant === true || norm.items.length > 4 ? null : getCursor(), replace: doReplace, append: !doReplace,
      });
      getCursor()?.clear();
      auto.forceFramePaint();
      keep();
      const rep = auto.lastSketch ?? { ok: false, processed: 0, skipped: 0, failures: [], drawn: 0, rendered: 0, verified: false };
      const rendered = countRendered('ozel');
      // v7.3.0 sözleşmesi: ok = (rendered > 0). "Hepsi doğrulandı" ayrı `verified` alanındadır.
      const ok = rendered > 0;
      const verified = Boolean(rep.verified && ok);
      const failures = [...(norm.skipped ?? []), ...(norm.failures ?? []), ...(rep.failures ?? [])];
      const firstFail = failures[0] ?? null;
      return {
        ok,
        verified,
        phoneRenderConfirmed: ok,
        verification: rep.verification ?? null,
        symbol: activeAssetId,
        timeframe: tf(),
        barsAvailable: bs.length,
        barsAvailableMeaning: 'phoneLoadedBars',
        barIndexBase: 'phone',
        firstBarTime: bs[0]?.time ?? null,
        lastBarTime: bs.at(-1)?.time ?? null,
        drawn: rep.drawn ?? 0,
        drawnNow: rep.drawn ?? 0,
        // BOR-07: drawn (bu çağrı) ≠ canvasObjects (tuval toplamı) — ikisi ayrı raporlanır.
        canvasObjects: (() => { try { return chart()?.drawings?.all?.()?.length ?? 0; } catch { return 0; } })(),
        rendered,
        failed: Math.max(0, (rep.verification?.objectsCreated ?? rep.drawn ?? 0) - (rep.drawn ?? 0)),
        ids: [...(auto.owned.ozel ?? [])],
        newIds: [...(auto.owned.ozel ?? [])].slice(before),
        replace: doReplace,
        appended: !doReplace,
        objects: rep.objects ?? [],
        processed: rep.processed,
        skipped: rep.skipped,
        failures,
        failedIndex: firstFail?.index ?? null,
        reason: firstFail?.reason ?? (ok ? null : 'render_failed'),
        field: firstFail?.field ?? null,
        ...(firstFail?.allowed ? { allowed: firstFail.allowed } : {}),
        ...(firstFail?.validRange ? { validRange: firstFail.validRange } : {}),
        ...(firstFail?.hint ? { hint: firstFail.hint } : {}),
        ...(firstFail?.example ? { example: firstFail.example } : {}),
        warnings: res.warnings,
        error: ok ? null : (firstFail?.reason === 'needs_from_to_through' ? 'needs_from_to_through' : 'render_failed'),
        said,
        appVersion: APP_VERSION,
        build: APP_BUILD,
        schemaVersion: SCHEMA_VERSION,
      };
    },
    /** v7.3.0 — Sahiplenilen çizimlerin listesi (id + katman). */
    list_drawings() {
      const list = hasChart() ? auto.listOwned() : { drawings: [], count: 0, tools: [] };
      return {
        ok: true,
        symbol: activeAssetId,
        timeframe: tf(),
        ...list,
        allCount: hasChart() ? chart().drawings.all().length : 0,
      };
    },
    /** v7.3.0 — Tek öğe / seçili öğe silme. `all:true` hepsini siler (yıkıcı, açıkça istenmeli). */
    delete_drawings({ ids, all = false } = {}) {
      if (!hasChart()) return { ok: false, deleted: [], deletedCount: 0, error: 'Grafik hazır değil.' };
      if (all === true) {
        const cleared = chart().drawings.all().length;
        getCursor()?.clear();
        auto.clear();
        keep();
        return { ok: true, all: true, deleted: [], deletedCount: cleared, missing: [], symbol: activeAssetId, timeframe: tf() };
      }
      let list = Array.isArray(ids) ? ids : (ids != null ? [ids] : []);
      list = list.map((x) => String(x ?? '').trim()).filter(Boolean);
      if (!list.length) {
        // ids verilmediyse son 'ozel' katmanını sil (yıkıcı olmayan tek adım).
        list = [...(auto.owned.ozel ?? [])];
        const r = auto.deleteByIds(list);
        keep();
        return { ok: true, deleted: r.deleted, deletedCount: r.deletedCount, missing: r.missing, scope: 'ozel', symbol: activeAssetId, timeframe: tf() };
      }
      const r = auto.deleteByIds(list);
      keep();
      return { ok: true, ...r, symbol: activeAssetId, timeframe: tf() };
    },
    /** v7.3.0 — Son çizim işlemini geri al. */
    undo_drawing() {
      if (!hasChart()) return { ok: false, undo: false, error: 'Grafik hazır değil.' };
      const r = auto.undo();
      if (r?.ok !== false) keep();
      return { ...r, symbol: activeAssetId, timeframe: tf(), drawingsCount: chart().drawings.all().length };
    },
    async clear_drawings({ ids = null } = {}) {
      if (Array.isArray(ids) && ids.length) {
        const r = hasChart() ? auto.deleteByIds(ids) : { deleted: [], deletedCount: 0, missing: [] };
        keep();
        return {
          ok: true, partial: true, ...r,
          symbol: activeAssetId, timeframe: tf(),
          barsAvailable: loaded.bars.length, drawn: 0, rendered: 0, warnings: [],
        };
      }
      const before = hasChart() ? chart().drawings.all().length : 0;
      getCursor()?.clear();
      if (hasChart()) { if (auto) auto.clear(); keep(); }
      const remaining = hasChart() ? chart().drawings.all().length : 0;
      // v7.5.1: sayaç = SİLİNEN nesne sayısı (eskiden kalan sayı raporlanıyordu → "count:0").
      const cleared = Math.max(0, before - remaining);
      return {
        ok: true, verified: true, phoneRenderConfirmed: true,
        symbol: activeAssetId, timeframe: tf(),
        barsAvailable: loaded.bars.length,
        count: cleared, cleared, remaining,
        drawn: 0, rendered: 0, warnings: [],
        summary: `${cleared} çizim temizlendi; tuvalde ${remaining} nesne kaldı.`,
      };
    },
    async capture_chart_image({ size = 'full', applyViewport = null } = {}) {
      if (document.hidden) throw new Error("Uygulama arka planda. Ekran görüntüsü için Borsam'ı ön planda veya split screen açık tutun.");
      if (currentView !== 'chart') { await goView('chart'); await ensureChart(); await sleep(500); }
      if (!hasChart()) throw new Error('Grafik hazır değil.');
      if (applyViewport) { await ready({ needChart: true }); await applyViewportImpl(applyViewport); }
      getCursor()?.clear();
      auto?.forceFramePaint?.();
      const dataUrl = captureChartJpeg(chart(), { hostEl: $('chart'), theme: settings.theme, maxWidth: size === 'thumb' ? 720 : undefined });
      if (!dataUrl || typeof dataUrl !== 'string') throw new Error('Ekran görüntüsü alınamadı.');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const cleanTailBars = cleanTail(bars()).bars;
      const lastBar = cleanTailBars.at(-1);
      // D2 + Audit: Hafta sonu/seans boşluğunda bozulmayan gerçek medyan barSpanMs kullan!
      const spanMs = barSpanMs(cleanTailBars, tf());
      // D2: chartClock = son kapalı barın kapanış anı (gerçek cihaz saati deviceClock).
      const chartClock = lastBar ? new Date(lastBar.time + spanMs).toISOString() : null;
      const mkt = bistStatus(new Date(nowMs));
      const fresh = computeFreshness({
        now: nowMs, deviceClock: now, chartClock, barSpanMs: spanMs,
        timeframe: tf(), isBist: activeAssetId.startsWith('BIST:'), marketStatus: mkt,
      });
      let frameHash = null;
      try {
        if (globalThis.crypto?.subtle) {
          const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64));
          frameHash = [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
        }
      } catch { /* hash opsiyonel */ }
      // BOR-26: kare metasına GÖRÜNÜR ARALIK — çizim/temizleme sonrası pan-zoom kayması ölçülebilir.
      let viewport = null;
      try {
        const vr = chart()?.getVisibleRange?.();
        const vis = vr && Number.isFinite(vr.from) && Number.isFinite(vr.to)
          ? cleanTailBars.filter((b) => b.time >= vr.from && b.time <= vr.to)
          : [];
        if (vis.length) {
          let min = Infinity, max = -Infinity;
          for (const b of vis) { if (b.low < min) min = b.low; if (b.high > max) max = b.high; }
          viewport = {
            firstBarTime: vis[0].time, lastBarTime: vis.at(-1).time,
            firstBarIndex: cleanTailBars.indexOf(vis[0]), lastBarIndex: cleanTailBars.indexOf(vis.at(-1)),
            barsVisible: vis.length, minPrice: min, maxPrice: max,
            barIndexBase: 'phone',
          };
        }
      } catch { viewport = null; }
      return {
        base64, mimeType: 'image/jpeg', symbol: activeAssetId, timeframe: tf(),
        // BOR-13/14: barsAvailable'ın anlamı açık alanlarla ayrılır (telefon tarafı).
        barsAvailable: cleanTailBars.length,
        barsAvailableMeaning: 'phoneLoadedBars',
        seriesLength: cleanTailBars.length,
        loadedBars: bars().length,
        returned: cleanTailBars.length,
        barIndexBase: 'phone',
        viewport,
        bytes: Math.floor((base64.length * 3) / 4),
        capturedAt: now, deviceClock: now, chartClock, barSpanMs: spanMs,
        ageMs: fresh.ageMs, stale: fresh.stale, staleReason: fresh.staleReason,
        marketStatus: mkt,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',
        appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION,
        rttMs: mcpBridge.lastRttMs, clockSkewMs: mcpBridge.lastClockSkewMs,
        frameHash,
      };
    },
    // ---------- v7.6: göz / görünüm / replay / indikatör / Pine ----------
    async get_chart_state() {
      const base = {
        ok: true, chartReady: hasChart(), symbol: assetId(), timeframe: tf(),
        requestedTimeframe: pendingTf, barsAvailable: bars().length,
      };
      if (!hasChart()) {
        return { ...base, viewport: null, replay: null, indicators: [], pineScripts: [], guidance: 'Grafik henüz açılmadı; önce open_asset çağırın.' };
      }
      const handles = safeListIndicators(chart());
      const describe = (h) => ({
        id: h.id, title: h.title ?? null, nativeType: h.nativeType ?? null,
        source: sourceOfHandle(h), visible: h.visible !== false, inputs: safeInputValues(h),
      });
      const clean = cleanTail(bars()).bars;
      const last = clean.at(-1) ?? null;
      return {
        ...base, barsAvailable: clean.length,
        viewport: viewportOf(),
        lastBar: last ? { time: last.time, close: last.close } : null,
        replay: replayStateOf(),
        indicators: handles.map(describe),
        pineScripts: handles.filter((h) => h.source || agentPineRuns.has(h.id)).map((h) => ({
          id: h.id, title: h.title ?? null, kind: agentPineRuns.get(h.id)?.kind ?? 'indicator',
          source: sourceOfHandle(h), visible: h.visible !== false,
        })),
        agentLayers: auto?.active?.() ?? [],
        drawingsCount: safeDrawingsCount(),
      };
    },
    async set_viewport({ symbol, timeframe, ...vp } = {}) {
      if (symbol || timeframe) {
        const a = findAsset(symbol ?? assetId());
        if (a) await ensureSymbolAndTf(a.id, timeframe);
      }
      await ensureChart();
      await ready({ needChart: true });
      const viewport = await applyViewportImpl(vp);
      const replay = replayStateOf();
      return {
        ok: true, action: 'set_viewport', symbol: assetId(), timeframe: tf(),
        barsAvailable: bars().length, viewport, replayActive: Boolean(replay?.active),
        ...(replay?.active ? { note: 'Replay sürüyor: görünüm imleçte kalabilir; manage_replay stop sonrası tekrar ayarlayın.' } : {}),
      };
    },
    async manage_replay({ action, fromBar, fromTime, count = 1, intervalMs } = {}) {
      await ensureChart();
      await ready({ needChart: true });
      const rp = chart()?.replay;
      if (!rp) throw new Error('Replay bu grafik motorunda desteklenmiyor.');
      const act = String(action ?? '').toLowerCase();
      let stepped = null;
      if (act === 'start') {
        const bs = cleanTail(bars()).bars;
        if (!bs.length) throw new Error('Bar verisi yok.');
        let from = null;
        if (fromBar != null) {
          const bi = Math.max(0, Math.min(bs.length - 1, Math.round(Number(fromBar)) || 0));
          from = bs[bi].time;
        } else if (fromTime != null) {
          from = typeof fromTime === 'number' ? fromTime : Date.parse(fromTime);
          if (!Number.isFinite(from)) throw new Error('fromTime geçersiz (ISO tarih veya epoch ms verin).');
        } else throw new Error('start için fromBar veya fromTime verin.');
        await rp.start({ from });
        await sleep(200);
      } else if (act === 'step') {
        const nn = Math.min(200, Math.max(1, Math.round(Number(count)) || 1));
        stepped = 0;
        for (let i = 0; i < nn; i++) { if (!rp.step()) break; stepped++; }
        await sleep(150);
      } else if (act === 'play') {
        rp.play(Number.isFinite(Number(intervalMs)) && Number(intervalMs) > 0 ? Math.round(Number(intervalMs)) : 1000);
      } else if (act === 'pause') {
        rp.pause();
      } else if (act === 'stop') {
        rp.stop();
        await sleep(150);
      } else if (act === 'state') {
        // yalnız durum okunur
      } else {
        throw new Error(`Bilinmeyen replay aksiyonu: ${action} (start|step|play|pause|stop|state)`);
      }
      return {
        ok: true, action: act, symbol: assetId(), timeframe: tf(),
        barsAvailable: bars().length, ...(stepped != null ? { stepped } : {}),
        replay: replayStateOf(),
      };
    },
    async manage_indicators({ action, type, indicatorId, inputs, visible } = {}) {
      await ensureChart();
      await ready({ needChart: true });
      const ch = chart();
      const describe = (h) => ({
        id: h.id, title: h.title ?? null, nativeType: h.nativeType ?? null,
        source: sourceOfHandle(h), visible: h.visible !== false, inputs: safeInputValues(h),
      });
      const findHandle = () => {
        const all = safeListIndicators(ch);
        if (indicatorId) return all.find((h) => h.id === indicatorId) ?? null;
        if (type) {
          return all.find((h) => h.nativeType === type && sourceOfHandle(h) === 'agent')
            ?? all.find((h) => h.nativeType === type) ?? null;
        }
        return null;
      };
      const act = String(action ?? '').toLowerCase();
      if (act === 'list') {
        let catalog = [];
        try { catalog = await ch.availableNativeIndicators(); } catch { catalog = []; }
        return {
          ok: true, action: act, symbol: assetId(), timeframe: tf(),
          catalog: catalog.map((c) => ({ type: c.type, title: c.title, supported: Boolean(c.supported), present: Boolean(c.present), multiInstance: Boolean(c.multiInstance) })),
          indicators: safeListIndicators(ch).map(describe),
          agentStored: { native: loadList('agentIndicators').length, pine: loadList('agentPine').length },
          storage: { ...storageIssue, message: storageIssue.lastReason ? storageMessage(storageIssue.lastReason) : null },
          guidance: 'Native indikatörlerin sayı değeri okunamaz; değer için get_indicator_series kullanın.',
        };
      }
      if (act === 'add') {
        const t = String(type ?? '').trim();
        if (!t) return { ok: false, code: 'invalid_value', error: 'add için type gerekli (katalog için list çağırın).' };
        let catalog = [];
        try { catalog = await ch.availableNativeIndicators(); } catch { catalog = []; }
        const info = catalog.find((c) => c.type === t);
        if (info && !info.supported) return { ok: false, code: 'invalid_value', error: `${t} bu sembolde desteklenmiyor.` };
        if (info?.present && !info.multiInstance) {
          const existing = safeListIndicators(ch).find((h) => h.nativeType === t) ?? null;
          if (existing) {
            return { ok: true, action: act, alreadyPresent: true, indicator: describe(existing), note: sourceOfHandle(existing) === 'agent' ? 'Zaten açık (ajan eklemişti).' : 'Zaten açık; sahiplik kullanıcıda kaldı.' };
          }
        }
        const h = ch.addNativeIndicator(t, { inputs: inputs ?? {} });
        const live = h ? safeListIndicators(ch).some((x) => x.id === h.id) : false;
        if (!h || !live) return { ok: false, code: 'invalid_value', error: `İndikatör eklenemedi: ${t} (katalogda var mı?)` };
        agentIndicators.set(h.id, { type: t, title: h.title ?? null, inputs: inputs ?? {} });
        storeAgentIndicator(t, inputs ?? {});
        return { ok: true, action: act, indicator: describe(h) };
      }
      if (act === 'remove' || act === 'set_visible' || act === 'set_inputs') {
        const h = findHandle();
        if (!h) return { ok: false, code: 'invalid_value', error: 'İndikatör bulunamadı (indicatorId veya type ile deneyin).' };
        if (sourceOfHandle(h) !== 'agent') {
          return { ok: false, code: 'forbidden_source', error: 'Bu indikatör kullanıcıya ait; ajan yalnız kendi eklediklerine dokunabilir.' };
        }
        if (act === 'remove') {
          const before = describe(h);
          const wasNative = h.nativeType ?? null;
          const wasInputs = safeInputValues(h);
          h.remove();
          agentIndicators.delete(h.id);
          agentPineRuns.delete(h.id);
          if (wasNative) dropAgentIndicatorSpec(wasNative, wasInputs);
          return { ok: true, action: act, removed: before };
        }
        if (act === 'set_visible') {
          h.setVisible(Boolean(visible));
          return { ok: true, action: act, indicator: describe(h) };
        }
        h.setInputs(inputs ?? {});
        if (h.nativeType && agentIndicators.has(h.id)) {
          const merged = { ...(agentIndicators.get(h.id).inputs ?? {}), ...(inputs ?? {}) };
          agentIndicators.set(h.id, { ...agentIndicators.get(h.id), inputs: merged });
          storeAgentIndicator(h.nativeType, merged);
        }
        return { ok: true, action: act, indicator: describe(h) };
      }
      return { ok: false, code: 'invalid_value', error: `Bilinmeyen aksiyon: ${action} (list|add|remove|set_visible|set_inputs)` };
    },
    async run_pine({ code, capture = true, seriesKeys } = {}) {
      const src = String(code ?? '');
      if (!src.trim()) return { ok: false, code: 'invalid_value', error: 'code gerekli (tam Pine Script kodu).' };
      if (pineBusy) return { ok: false, code: 'pine_busy', error: 'Önceki Pine koşumu sürüyor; bitince tekrar deneyin.' };
      pineBusy = true;
      try {
        const r = await execAgentPine(src);
        if (!r.ok) return { ...r, symbol: assetId(), timeframe: tf() };
        const run = r.run;
        let seriesSummary = null;
        const keys = (Array.isArray(seriesKeys) && seriesKeys.length ? seriesKeys.map(String) : Object.keys(run.plots ?? {}).slice(0, 3));
        if (keys.length && typeof run.series === 'function') {
          seriesSummary = {};
          for (const k of keys.slice(0, 5)) {
            try {
              const s = await run.series(k);
              const vals = (s ?? []).filter((pt) => pt.value != null && Number.isFinite(Number(pt.value)));
              seriesSummary[k] = {
                points: s?.length ?? 0,
                last: vals.at(-1)?.value ?? null,
                tail: vals.slice(-10).map((pt) => ({ time: pt.time, value: r2(pt.value) })),
              };
            } catch { seriesSummary[k] = { error: 'seri okunamadı' }; }
          }
        }
        let strategySummary = null;
        if (run.kind === 'strategy' && typeof run.trades === 'function') {
          try { strategySummary = summarizeStrategyRun(run, await run.trades()); } catch { strategySummary = null; }
        }
        let captureImg = null;
        if (capture !== false) {
          try {
            await sleep(300);
            const url = captureChartJpeg(chart(), { hostEl: $('chart'), theme: settings.theme, maxWidth: 720 });
            if (typeof url === 'string' && url.length) captureImg = { base64: url.includes(',') ? url.split(',')[1] : url, mimeType: 'image/jpeg' };
          } catch { captureImg = null; }
        }
        return {
          ok: true, scriptId: run.id, title: run.title ?? null, kind: run.kind ?? null,
          bar: run.bar ?? null, time: run.time ?? null, complete: run.complete ?? null,
          plots: run.plots ?? {}, vars: sanitizeVars(run.vars),
          outputsAvailable: Boolean(Object.keys(run.plots ?? {}).length || Object.keys(run.vars ?? {}).length),
          warnings: (run.warnings ?? []).slice(0, 10).map((w) => ({ message: String(w?.message ?? w).slice(0, 300), bar: w?.bar ?? null })),
          series: seriesSummary, strategy: strategySummary,
          capture: captureImg, symbol: assetId(), timeframe: tf(), barsAvailable: bars().length,
        };
      } finally {
        pineBusy = false;
      }
    },
    async get_pine_output({ scriptId, seriesKey, tail, trades } = {}) {
      await ensureChart();
      const id = String(scriptId ?? '');
      const entry = agentPineRuns.get(id) ?? null;
      const handle = safeListIndicators(chart()).find((h) => h.id === id) ?? null;
      if (!entry && !handle) return { ok: false, code: 'pine_failed', error: 'Script bulunamadı: bu oturumda koşulmamış veya kaldırılmış.' };
      const out = { ok: true, scriptId: id, title: entry?.title ?? handle?.title ?? null, kind: entry?.kind ?? null, symbol: assetId(), timeframe: tf() };
      if (entry?.run) {
        out.plots = entry.run.plots ?? {};
        out.vars = sanitizeVars(entry.run.vars);
        out.bar = entry.run.bar ?? null;
      }
      if (seriesKey && entry?.run && typeof entry.run.series === 'function') {
        const s = await entry.run.series(seriesKey);
        const nn = Math.min(500, Math.max(1, Math.round(Number(tail)) || 50));
        out.seriesKey = seriesKey;
        out.seriesPoints = s?.length ?? 0;
        out.series = (s ?? []).filter((pt) => pt.value != null).slice(-nn).map((pt) => ({ time: pt.time, value: r2(pt.value) }));
      }
      if (trades && entry?.run && typeof entry.run.trades === 'function') {
        out.strategy = summarizeStrategyRun(entry.run, await entry.run.trades());
      }
      if (handle && typeof handle.context === 'function') {
        try {
          const ctx = await handle.context();
          out.context = ctx ? { vars: sanitizeVars(ctx.vars ?? {}), plots: sanitizeVars(ctx.plots ?? {}), keys: Object.keys(ctx).slice(0, 20) } : null;
        } catch { out.context = null; }
      }
      return out;
    },
    get_watchlist: () => ({ watchlist: watch.map((id) => ({ id, name: findAsset(id)?.name ?? id })) }),
    toggle_watchlist({ symbol }) {
      const a = findAsset(symbol);
      if (!a) throw new Error(`Varlık bulunamadı: ${symbol}`);
      const result = toggleWatch(a.id);
      if (result === null) throw new Error('Takip listesi kaydedilemedi; değişiklik geri alındı.');
      return { ok: true, symbol: a.id, inWatchlist: watch.includes(a.id), persisted: true };
    },
    manage_alerts({ action, symbol, condition, price, alertId }) {
      if (action === 'list') return { alerts };
      if (action === 'delete') {
        const previous = alerts;
        alerts = alerts.filter((x) => x.id !== alertId);
        if (!saveWithRollback('alerts', alerts, () => { alerts = previous; }, 'Alarm silinemedi')) {
          return { ok: false, code: 'storage_write_failed', error: 'Alarm silinemedi; değişiklik geri alındı.' };
        }
        syncAlarmBadge();
        return { ok: true, count: alerts.length };
      }
      if (action === 'add') {
        const a = findAsset(symbol);
        if (!a) throw new Error(`Varlık bulunamadı: ${symbol}`);
        const al = makeAlert({ assetId: a.id, condition, price });
        if (!al) throw new Error('Geçersiz alarm parametresi (condition: above/below, price > 0).');
        const previous = alerts;
        alerts = [...alerts, al];
        if (!saveWithRollback('alerts', alerts, () => { alerts = previous; }, 'Alarm kaydedilemedi')) return { ok: false, code: 'storage_write_failed', error: 'Alarm kaydedilemedi; değişiklik geri alındı.' };
        syncAlarmBadge();
        return { ok: true, alert: al };
      }
      throw new Error(`Geçersiz alarm işlemi: ${action}`);
    },
  },
});

const copyText = async (txt, label) => {
  try { await navigator.clipboard.writeText(txt); showToast('Kopyalandı', label); }
  catch { showToast('Kopyalanamadı', 'Metni elle seçin'); }
};

// ---------- Kullanıcı durumu yedeği (v7.7, P2-11/13) ----------
// İzleme + alarmlar + son varlıklar + görünüm ayarları + Pine kütüphanesi worker
// DO deposuna yedeklenir. Token/anahtar ASLA bloba girmez. Çizimler cihazda kalır
// (Vela proje durumu tek blob'a sığmaz); yedek bu yüzden tam cihaz klonu değildir.
const backupAlert = (x) => {
  const asset = findAsset(x?.assetId);
  return asset ? normalizeAlert({ ...x, assetId: asset.id }) : null;
};
function buildUserBlob() {
  return {
    v: 1,
    savedAt: new Date().toISOString(),
    watch: normalizeAssetIds(watch),
    alerts: alerts.map(backupAlert).filter(Boolean)
      .map((x) => ({ id: x.id, assetId: x.assetId, condition: x.condition, price: x.price, createdAt: x.createdAt })),
    recent: [...recent],
    settings: { theme: settings.theme, depth: settings.depth, apiMode: settings.apiMode },
    pine: load('pine', []),
  };
}
function applyUserBlob(blob) {
  const validationError = userBlobError(blob);
  if (validationError) throw new Error(validationError);

  // Önce bütün yedek alanlarını yerel kopyada hazırla. Hiçbir in-memory değişken
  // veya localStorage anahtarı, sonraki alan bozuk çıkarsa kısmen değişmesin.
  const nextWatch = Array.isArray(blob.watch) ? migrateWatch(blob.watch) : null;
  const nextAlerts = Array.isArray(blob.alerts) ? blob.alerts.map(backupAlert).filter(Boolean) : null;
  const nextRecent = Array.isArray(blob.recent) ? normalizeAssetIds(blob.recent).slice(0, 6) : null;
  const nextSettings = { ...settings };
  let settingsChanged = false;
  if (blob.settings && typeof blob.settings === 'object' && !Array.isArray(blob.settings)) {
    if (['dark', 'light'].includes(blob.settings.theme)) { nextSettings.theme = blob.settings.theme; settingsChanged = true; }
    if (ai.DEPTHS.some(([value]) => value === blob.settings.depth)) { nextSettings.depth = blob.settings.depth; settingsChanged = true; }
    if (['chat', 'ask'].includes(blob.settings.apiMode)) { nextSettings.apiMode = blob.settings.apiMode; settingsChanged = true; }
  }
  const nextPine = Array.isArray(blob.pine)
    ? blob.pine.filter((code) => typeof code === 'string' && code.trim()).map((code) => code.trim())
    : null;
  const entries = [];
  if (nextWatch) entries.push(['watch', nextWatch]);
  if (nextAlerts) entries.push(['alerts', nextAlerts]);
  if (nextRecent) entries.push(['recent', nextRecent]);
  if (settingsChanged) entries.push(['settings', nextSettings]);
  if (nextPine) entries.push(['pine', nextPine]);
  if (!entries.length) return { ok: true, applied: false };

  const snapshot = captureStorage(entries.map(([key]) => key));
  if (!snapshot.ok) throw storageFailureError(snapshot, 'Geri yüklenecek önceki yerel state okunamadı.');
  const result = writeStorageBatch(entries);
  if (!result.ok) {
    // writeStorageBatch dokunulan anahtarları eski ham değerleriyle geri
    // yüklemeyi dener. In-memory state henüz değiştirilmediği için ek bir
    // scalar rollback gerekmez; incomplete sonucu açıkça yükseltilir.
    throw storageFailureError(result, 'Yedek geri yüklenemedi; yerel state kısmen değiştirilmiş olabilir.');
  }

  // Kalıcı yazım başarılıysa artık in-memory state ve UI birlikte güncellenir.
  if (nextWatch) { watch = nextWatch; bulkCtx = null; }
  if (nextAlerts) alerts = nextAlerts;
  if (nextRecent) recent = nextRecent;
  if (settingsChanged) Object.assign(settings, nextSettings);
  syncAlarmBadge();
  if (settingsChanged) {
    try { paintTheme(); if (ws) ws.setTheme(settings.theme); }
    catch (error) { showToast('Yedek yüklendi; tema güncellenemedi', humanizeError(error)); }
  }
  return { ok: true, applied: true, keys: entries.map(([key]) => key) };
}

// ---------- Ayarlar (Varsayılan: Chat Completions, /v1/ask yedek!) ----------
function showSettings() {
  const mode = ai.apiModeOf(settings);
  const url = el('input', { id: 's-url', type: 'url', value: settings.url, placeholder: 'https://sunucum.onrender.com', autocapitalize: 'off', spellcheck: false });
  const key = el('input', { id: 's-key', type: 'password', value: settings.key, placeholder: mode === 'chat' ? 'Chat Completions anahtarı' : 'ASK anahtarı (/v1/ask)', autocomplete: 'off' });
  const state = el('p', { className: 'note', role: 'status' });
  const go = el('button', { className: 'btn main', textContent: 'Kaydet ve dene' });
  const hasDirect = Boolean(settings.url && (settings.key || !isApp));
  const pill = el('span', { className: `status-pill ${hasDirect ? 'live' : 'local'}`, textContent: hasDirect ? 'Bağlı' : 'Yerel mod' });

  go.onclick = async () => {
    settings.url = ai.baseUrl(url.value); settings.key = key.value.trim(); url.value = settings.url;
    save('settings', settings); ai.resetProxyState(); ai.clearCache(); previewProxyAvailable = null;
    if (!settings.url && isApp) { state.className = 'note'; state.textContent = 'Kaydedildi. Yerel mod aktif.'; refreshAiStatus(); return; }
    go.disabled = true; state.className = 'note'; state.textContent = 'Bağlantı test ediliyor…';
    try {
      await ai.testConnection(settings);
      state.textContent = 'Bağlantı başarılı — sunucu ayakta.';
      pill.textContent = 'Bağlı'; pill.className = 'status-pill live';
      refreshAiStatus();
    } catch (e) {
      state.className = 'err'; state.textContent = humanizeError(e);
      refreshAiStatus();
    } finally { go.disabled = false; }
  };

  // --- MCP Köprüsü Bölümü ---
  const mcpUrl = el('input', { id: 'm-url', type: 'url', value: settings.mcp.url, placeholder: 'https://borsam-mcp.workers.dev', autocapitalize: 'off', spellcheck: false });
  const mcpTok = el('input', { id: 'm-tok', type: 'password', value: settings.mcp.token, placeholder: 'MCP_TOKEN', autocomplete: 'off' });
  const mcpAuto = el('input', { id: 'm-auto', type: 'checkbox', checked: Boolean(settings.mcp.autoStart) });
  mcpAuto.onchange = () => { settings.mcp.autoStart = mcpAuto.checked; save('settings', settings); };
  const mcpPill = el('span', { className: 'status-pill local', textContent: 'Kapalı' });
  const mcpMsg = el('p', { className: 'note', role: 'status' });
  const mcpLogBox = el('div', { className: 'mcp-logs' });
  const mcpToggle = el('button', { type: 'button', className: 'btn main', textContent: mcpBridge.wantOpen ? 'Durdur' : 'Bağlan' });

  const renderMcpState = (st) => {
    const rttTxt = Number.isFinite(st.lastRttMs) ? ` · ${st.lastRttMs} ms` : '';
    const label = st.state === 'connected' ? (st.foreground ? `Bağlı · Ön plan${rttTxt}` : `Bağlı · Arka plan${rttTxt}`)
      : st.state === 'connecting' ? 'Bağlanıyor…' : st.state === 'error' ? 'Hata' : 'Kapalı';
    mcpPill.textContent = label;
    mcpPill.className = `status-pill ${st.state === 'connected' ? 'live' : 'local'}`;
    mcpToggle.textContent = st.state === 'connected' || st.state === 'connecting' ? 'Durdur' : 'Bağlan';
    mcpMsg.className = st.state === 'error' ? 'err' : 'note';
    mcpMsg.textContent = st.lastError || (st.state === 'connected' ? `AI ajanlar şimdi grafik ve araçlara erişebilir (v${APP_VERSION}).` : `Split screen veya arka planda Foreground Service canlı tutar (v${APP_VERSION}).`);
    if (!st.logs?.length) {
      mcpLogBox.replaceChildren(emptyState('Henüz ajan isteği yok', 'Bağlı bir AI ajanı çağrı yaptığında istekler burada görünür.'));
    } else {
      mcpLogBox.replaceChildren(...st.logs.slice(0, 8).map((l) =>
        el('div', { className: 'mcp-log-row' },
          el('span', { className: l.ok ? 'up' : 'down', textContent: l.ok ? '●' : '×' }),
          el('code', { textContent: l.tool ?? l.method, title: l.code ?? l.note ?? '' }),
          l.verified === true ? el('span', { className: 'mcp-verified', textContent: '✓' }) : '',
          el('small', { textContent: `${Number.isFinite(Number(l.ms)) ? l.ms : 0} ms · ${l.at}` }))));
    }
  };
  mcpUiUpdater = renderMcpState;
  renderMcpState({ state: mcpBridge.state, foreground: !document.hidden, lastError: mcpBridge.lastError, logs: mcpBridge.logs });

  mcpToggle.onclick = async () => {
    settings.mcp.url = cleanBaseUrl(mcpUrl.value);
    settings.mcp.token = mcpTok.value.trim();
    mcpUrl.value = settings.mcp.url;
    save('settings', settings);
    applyDataChain();
    refreshRemoteInfo();
    if (mcpBridge.wantOpen || mcpBridge.state === 'connected' || mcpBridge.state === 'connecting') {
      await mcpBridge.disconnect();
    } else {
      await mcpBridge.connect();
    }
  };

  // --- Bulut yedeği (v7.7, P2-11/13): yazma tam token ister; okuma her rolde.
  const backupMsg = el('p', { className: 'note', role: 'status', textContent: remoteInfoText() || 'İzleme, alarmlar ve Pine kütüphanesi bulut sunucusunda yedeklenebilir (tam token gerekir).' });
  const backupCfg = () => {
    const base = cleanBaseUrl(mcpUrl.value || settings.mcp.url);
    const token = (mcpTok.value || settings.mcp.token || '').trim();
    return base && token ? { base, token } : null;
  };
  const backupBtn = el('button', {
    type: 'button', className: 'btn sm', textContent: '☁ Buluta Yedekle',
    onclick: async () => {
      const cfg = backupCfg();
      if (!cfg) { backupMsg.className = 'err'; backupMsg.textContent = 'Önce Worker adresi ve token girin.'; return; }
      backupBtn.disabled = true;
      backupMsg.className = 'note'; backupMsg.textContent = 'Yedekleniyor…';
      try {
        const r = await restUserStatePut(cfg, buildUserBlob());
        backupMsg.textContent = `Yedeklendi (${r.updatedAt ?? 'şimdi'}). Alarmlar bulutta da izlenir; tetiklenirse "Kaçırılmış Alarmlar"da görünür.`;
      } catch (e) {
        backupMsg.className = 'err';
        backupMsg.textContent = `${humanizeError(e)} (Yazma için tam MCP_TOKEN gerekir; readonly token okuma içindir.)`;
      } finally { backupBtn.disabled = false; }
    },
  });
  const restoreBtn = el('button', { type: 'button', className: 'btn sm', textContent: 'Buluttan Geri Yükle' });
  let restoreArm = false;
  let restoreArmTimer = null;
  restoreBtn.onclick = async () => {
    const cfg = backupCfg();
    if (!cfg) { backupMsg.className = 'err'; backupMsg.textContent = 'Önce Worker adresi ve token girin.'; return; }
    if (!restoreArm) {
      restoreArm = true;
      restoreBtn.textContent = 'Emin misin? Geri yükle';
      restoreArmTimer = setTimeout(() => { restoreArm = false; restoreBtn.textContent = 'Buluttan Geri Yükle'; }, 4000);
      return;
    }
    clearTimeout(restoreArmTimer);
    restoreArm = false;
    restoreBtn.textContent = 'Buluttan Geri Yükle';
    restoreBtn.disabled = true;
    backupMsg.className = 'note'; backupMsg.textContent = 'Geri yükleniyor…';
    try {
      const state = await restUserStateGet(cfg);
      if (!state?.blob) { backupMsg.textContent = 'Kayıtlı bir yedek bulunamadı.'; return; }
      applyUserBlob(state.blob);
      renderHome();
      backupMsg.textContent = `Geri yüklendi (yedek: ${state.updatedAt ?? '?'}).`;
      showToast('Bulut yedeği geri yüklendi');
    } catch (e) {
      backupMsg.className = 'err'; backupMsg.textContent = humanizeError(e);
    } finally { restoreBtn.disabled = false; }
  };

  const segBtn = (cur, v, t, fn) => {
    const b = el('button', { className: 'btn', type: 'button', textContent: t });
    b.setAttribute('aria-pressed', String(cur === v));
    b.onclick = fn;
    return b;
  };
  const baseForCopy = () => cleanBaseUrl(mcpUrl.value || settings.mcp.url) || 'https://borsam-mcp.workers.dev';

  const mcpCard = (
    el('div', { className: 'set-card', id: 'mcp-settings-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'MCP Köprüsü (AI Ajanlar)' }), mcpPill),
      el('label', { htmlFor: 'm-url', textContent: 'Cloudflare Worker URL' }), mcpUrl,
      el('label', { htmlFor: 'm-tok', textContent: 'MCP Token' }), mcpTok,
      el('label', { textContent: 'İzin Profili' }),
      el('div', { className: 'seg' }, ...PERMISSIONS.map(([v, t]) =>
        segBtn(settings.mcp.permission, v, t, () => {
          settings.mcp.permission = v; save('settings', settings); mcpBridge.pushState(); showSettings();
        }))),
      el('p', { className: 'set-hint', textContent: MCP_PROFILE_HINT[settings.mcp.permission] ?? '' }),
      el('label', { className: 'mcp-check' }, mcpAuto, el('span', { textContent: 'Uygulama açılınca otomatik bağlan' })),
      el('div', { className: 'acts' }, mcpToggle),
      el('div', { className: 'mcp-copy-row' },
        el('button', { type: 'button', className: 'btn sm', textContent: '/llms.txt', onclick: () => copyText(`${baseForCopy()}/llms.txt`, '/llms.txt URL') }),
        el('button', { type: 'button', className: 'btn sm', textContent: '/guide', onclick: () => copyText(`${baseForCopy()}/guide`, '/guide URL') }),
        el('button', { type: 'button', className: 'btn sm', textContent: 'MCP JSON', onclick: () => copyText(mcpConfigJson(baseForCopy(), mcpTok.value.trim() || settings.mcp.token), 'MCP yapılandırması') })),
      mcpMsg,
      mcpLogBox,
      el('div', { className: 'acts' }, backupBtn, restoreBtn),
      el('label', { textContent: 'Bulut Yedeği' }),
      backupMsg,
      el('div', { className: 'acts' },
        el('button', { type: 'button', className: 'btn sm gold', id: 'btn-agent-console', textContent: 'Ajan Konsolu', onclick: () => showAgentConsole() }),
        el('span', { className: 'note', textContent: 'Ajanın ne yaptığını, süresini ve çizim doğrulamasını gösterir.' }))));
  show('Ayarlar',
    el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Yapay Zekâ Bağlantısı' }), pill),
      el('label', { htmlFor: 's-url', textContent: 'Servis adresi' }), url,
      el('label', { textContent: 'Biçim' }),
      el('div', { className: 'seg' },
        segBtn(mode, 'chat', 'Chat Completions', () => { settings.apiMode = 'chat'; save('settings', settings); showSettings(); }),
        segBtn(mode, 'ask', '/v1/ask (yedek)', () => { settings.apiMode = 'ask'; save('settings', settings); showSettings(); })),
      el('label', { htmlFor: 's-key', textContent: 'API anahtarı' }), key,
      el('p', { className: 'note', textContent: isApp ? 'Yalnızca bu telefonda saklanır.' : 'Önizlemede anahtar sunucuda AI_API_KEY olarak tutulur ya da buraya girilebilir.' }),
      el('div', { className: 'acts' }, go), state),
    el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Analiz Derinliği' })),
      el('p', { className: 'note', style: 'margin-bottom:8px', textContent: 'Chat modunda fast · vision · web · code · deep çok adımlı orkestrasyon çalışır.' }),
      el('div', { className: 'seg' }, ...ai.DEPTHS.map(([v, t]) =>
        segBtn(settings.depth ?? 'deep', v, t, () => { settings.depth = v; save('settings', settings); ai.clearCache(); showSettings(); })))),
    el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Görünüm' })),
      el('div', { className: 'seg', style: 'margin-top:8px' },
        segBtn(settings.theme, 'dark', 'Koyu', () => { settings.theme = 'dark'; save('settings', settings); paintTheme(); if (ws) ws.setTheme('dark'); showSettings(); }),
        segBtn(settings.theme, 'light', 'Açık', () => { settings.theme = 'light'; save('settings', settings); paintTheme(); if (ws) ws.setTheme('light'); showSettings(); })),
      el('label', { htmlFor: 's-autoscan', textContent: 'Açılışta tarama' }),
      el('label', { className: 'check-row' },
        el('input', {
          id: 's-autoscan', type: 'checkbox', checked: settings.autoScan !== false,
          onchange: (e) => {
            settings.autoScan = e.target.checked;
            save('settings', settings);
            showToast(e.target.checked ? 'Açılışta tarama açık' : 'Açılışta tarama kapalı',
              e.target.checked ? 'Uygulama açılınca BIST 30 taraması arka planda başlar.' : 'Piyasalar sekmesinde "Tara" ile elle başlatabilirsin.');
          },
        }),
        el('span', { textContent: 'Uygulama açılınca radar taraması arka planda başlasın (kapalıysa veri/pil harcanmaz).' }))),
    el('details', { className: 'adv-group', open: settings.advOpen === true, ontoggle: (e) => { settings.advOpen = e.currentTarget.open; save('settings', settings); } },
      el('summary', { textContent: 'Gelişmiş · MCP köprüsü ve bulut yedeği' }),
      el('p', { className: 'note', textContent: 'AI ajanlarını (MCP) bağlamak ve verileri buluta yedeklemek için. Çoğu kullanıcının bu bölüme ihtiyacı yoktur.' }),
      mcpCard),
    el('p', { className: 'pad note', style: 'margin:8px 4px', textContent: `Borsam v${APP_VERSION} (derleme ${APP_BUILD} · şema ${SCHEMA_VERSION}) · Fiyatlar Yahoo Finance üzerinden ~15 dk gecikmeli gelir. Gram altın ons × kur hesabıdır. Yatırım tavsiyesi değildir. Grafik: Vela™ (LuxAlgo).` }));
}
$('btn-settings').onclick = showSettings;
$('btn-hub-settings').onclick = showSettings;

// ---------- Analiz Kartı (v7.7, P1): worker araçlarıyla zengin bulut kartı ----------
// get_full_analysis (skor bileşenleri) + get_data_health (güvenilirlik rozeti) +
// get_confluence (çoklu-TF kesişim) + get_indicator_series (değer tablosu) +
// test_signal (uygulama içi geçmiş testi). REST yapılandırılmadıysa dürüstçe söyler.
const SIGNAL_TEMPLATES = ['ema_cross_up', 'ema_cross_down', 'rsi_oversold_bounce', 'rsi_overbought_fade', 'macd_cross_up', 'macd_cross_down', 'bb_breakout_up', 'bb_breakdown', 'close_above_ema200', 'close_below_ema200'];
const fmtVal = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : num(Number(v), d));
function renderAnalysisCard({ asset: a, tf: curTf, full, health, conf, series, cfg }) {
  const sc = full?.scorecard ?? null;
  const rel = health?.reliability ?? null;
  const parts = Array.isArray(sc?.parts) ? sc.parts : (Array.isArray(sc?.components) ? sc.components : []);
  const tone = rel?.level === 'high' ? 'live' : rel?.level === 'medium' ? 'local' : '';

  const head = el('div', { className: 'ac-head' },
    el('strong', { textContent: `${a.name} (${a.code})` }),
    el('span', { className: 's-badge', textContent: curTf }),
    rel ? el('span', { className: `status-pill ${tone}`, textContent: `Veri güveni: ${rel.level ?? '?'} (${rel.score ?? '?'}/100)` }) : '');
  const foot = el('p', { className: 'note', textContent: 'Bulut motoru (Worker) ile hesaplandı · gecikmeli veri · yatırım tavsiyesi değildir.' });

  const blocks = [head];

  // Veri yetersizse (analyzable:false) sayısal yorum YOK — caveats gösterilir (P1-5).
  if (health && health.analyzable === false) {
    blocks.push(el('div', { className: 'set-card ana-warn' },
      el('div', { className: 'sc-title' }, el('span', { textContent: '⚠ Veri yetersiz — sayısal yorum yapılmamalı' })),
      ...(Array.isArray(rel?.caveats) ? rel.caveats.map((c) => el('p', { className: 'note', textContent: `• ${c}` })) : []),
      el('p', { className: 'note', textContent: health.verdict ?? '' })));
  }

  if (sc) {
    const partRows = parts.length
      ? parts.map((p) => {
        const value = p.rawPts ?? p.pts ?? p.value;
        const shown = value == null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`;
        return el('div', { className: 'ana-row' },
          el('span', { className: 'grow', textContent: p.label ?? p.name ?? '?' }),
          el('span', { textContent: `${shown}/${p.max ?? '—'}${p.penalty ? ` · ceza −${p.penalty}` : ''}` }),
          p.note ? el('small', { className: 'note', textContent: p.note }) : '');
      })
      : [el('p', { className: 'note', textContent: 'Skor bileşeni detayı dönmedi.' })];
    blocks.push(el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Teknik Skor' }),
        el('span', { className: 's-badge', textContent: `${sc.score ?? '—'}/100 · ${sc.label ?? ''}` })),
      ...partRows));
  }

  // Worker'dan gelen Ham çıktısı, yerel skorun bar penceresiyle karıştırılmaz.
  if (full?.hamDashboard?.text) blocks.push(renderHamSummaryCard(full.hamDashboard.text));

  const zones = Array.isArray(full?.zones) ? full.zones : [];
  const sup = zones.filter((z) => z.side === 'support').slice(0, 3);
  const res = zones.filter((z) => z.side === 'resistance').slice(0, 3);
  if (sup.length || res.length) {
    const zoneLine = (lbl, z) => el('div', { className: 'ana-row' },
      el('span', { className: 'grow', textContent: lbl }),
      el('span', { textContent: `${fmtVal(z.low)} – ${fmtVal(z.high)}` }),
      el('small', { className: 'note', textContent: `${z.touches ?? '?'} temas` }));
    blocks.push(el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Destek / Direnç' })),
      ...sup.map((z) => zoneLine('Destek', z)),
      ...res.map((z) => zoneLine('Direnç', z))));
  }

  if (full?.facts && typeof full.facts === 'object') {
    const rows = Object.entries(full.facts)
      .filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))
      .slice(0, 8);
    if (rows.length) {
      blocks.push(el('div', { className: 'set-card' },
        el('div', { className: 'sc-title' }, el('span', { textContent: 'Öne Çıkanlar' })),
        ...rows.map(([k, v]) => el('div', { className: 'ana-row' },
          el('span', { className: 'grow', textContent: k }),
          el('span', { textContent: typeof v === 'number' ? fmtVal(v) : String(v) })))));
    }
  }

  if (conf) {
    const sum = conf.alignmentSummary ?? {};
    const counts = sum.counts && typeof sum.counts === 'object'
      ? Object.entries(sum.counts).map(([k, v]) => `${k}: ${v}`).join(' · ') : '';
    const strongest = conf.strongestCluster ?? null;
    blocks.push(el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Çoklu Zaman Dilimi Kesişimi' }),
        el('span', { className: 's-badge', textContent: `${conf.multiTfClusters ?? 0} küme` })),
      counts ? el('p', { className: 'note', textContent: `Hizalama: ${counts}` }) : '',
      ...(Array.isArray(conf.perTimeframe) ? conf.perTimeframe.map((p) => el('div', { className: 'ana-row' },
        el('span', { className: 'grow', textContent: p.timeframe }),
        el('span', { textContent: p.score == null ? '—' : `${p.score}/100 · ${p.scoreLabel ?? ''}` }),
        el('small', { className: 'note', textContent: p.alignment ?? '' }))) : []),
      strongest ? el('p', { className: 'note', textContent: `En güçlü kesişim: ${strongest.side ?? '?'} ${fmtVal(strongest.low)} – ${fmtVal(strongest.high)} (${strongest.tfCount ?? '?'} TF)` }) : ''));
  }

  if (series?.indicators && typeof series.indicators === 'object') {
    const keys = Object.keys(series.indicators);
    blocks.push(el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'İndikatör Değerleri' })),
      ...keys.map((k) => {
        const s = series.indicators[k] ?? {};
        const tailVals = Array.isArray(s.tail) ? s.tail.slice(-4).map((x) => fmtVal(x?.value)).join(' · ') : '';
        return el('div', { className: 'ana-row' },
          el('span', { className: 'grow', textContent: k }),
          el('span', { textContent: `son ${fmtVal(s.last)}` }),
          el('small', { className: 'note', textContent: `${fmtVal(s.min)} – ${fmtVal(s.max)}` }),
          tailVals ? el('small', { className: 'note', textContent: tailVals }) : '');
      })));
  }

  // test_signal (P1-8): şablon seç + ufuk → geçmiş istatistik.
  if (cfg) {
    const tpl = el('select', { className: 'ana-select', ariaLabel: 'Sinyal şablonu' },
      ...SIGNAL_TEMPLATES.map((t) => el('option', { value: t, textContent: t })));
    const hor = el('input', { type: 'number', min: '1', max: '120', value: '10', ariaLabel: 'Ufuk (bar)', className: 'ana-num' });
    const out = el('div');
    const run = el('button', { type: 'button', className: 'btn sm gold', textContent: 'Geçmiş Testi Çalıştır' });
    run.onclick = async () => {
      out.replaceChildren(el('p', { className: 'note', textContent: 'Test çalışıyor…' }));
      run.disabled = true;
      try {
        const r = await restTool(cfg, 'test_signal', { symbol: a.id, timeframe: curTf, rule: tpl.value, horizonBars: Math.min(120, Math.max(1, Number(hor.value) || 10)), direction: 'long' });
        const line = (lbl, v) => el('div', { className: 'ana-row' }, el('span', { className: 'grow', textContent: lbl }), el('span', { textContent: v }));
        out.replaceChildren(
          line('Sinyal sayısı', r.trades ?? '—'),
          line('Kazanma %', r.winRatePct == null ? '—' : `%${fmtVal(r.winRatePct, 1)}`),
          line('Ort. getiri %', r.avgReturnPct == null ? '—' : `%${fmtVal(r.avgReturnPct)}`),
          line('Medyan %', r.medianReturnPct == null ? '—' : `%${fmtVal(r.medianReturnPct)}`),
          line('Profit factor', fmtVal(r.profitFactor)),
          line('Ort. MFE %', r.avgMfePct == null ? '—' : `%${fmtVal(r.avgMfePct)}`),
          line('Ort. MAE %', r.avgMaePct == null ? '—' : `%${fmtVal(r.avgMaePct)}`),
          r.note ? el('p', { className: 'note', textContent: r.note }) : '');
      } catch (e) {
        out.replaceChildren(el('p', { className: 'err', textContent: humanizeError(e) }));
      } finally { run.disabled = false; }
    };
    blocks.push(el('div', { className: 'set-card' },
      el('div', { className: 'sc-title' }, el('span', { textContent: 'Kural Geçmiş Testi' })),
      el('label', { textContent: 'Şablon' }), tpl,
      el('label', { textContent: 'İleriye ufuk (bar)' }), hor,
      el('div', { className: 'acts' }, run), out));
  }

  blocks.push(foot);
  return el('div', {}, ...blocks);
}

async function showAnalysis() {
  const a = asset();
  if (!a) { showToast('Analiz için önce bir varlık açın.'); return; }
  const curTf = tf();
  const host = el('div');
  const state = el('p', { className: 'note', role: 'status', textContent: 'Buluttan analiz çekiliyor…' });
  host.append(state);
  show('Analiz Kartı', host);
  const cfg = cfgFrom(settings);
  if (!cfg) {
    state.textContent = 'Analiz kartı için Ayarlar → MCP Köprüsü bölümünden Worker adresi ve token girin. (Okuma için readonly token yeterlidir.)';
    return;
  }
  let full, health;
  try {
    [full, health] = await Promise.all([
      restTool(cfg, 'get_full_analysis', { symbol: a.id, timeframe: curTf }),
      restTool(cfg, 'get_data_health', { symbol: a.id, timeframe: curTf }),
    ]);
  } catch (e) { state.className = 'err'; state.textContent = humanizeError(e); return; }
  if (!sheet.open) return;
  let conf = null, series = null;
  try { conf = await restTool(cfg, 'get_confluence', { symbol: a.id, timeframes: [...new Set(['D', curTf, '60'])] }); } catch { /* kart yine de render */ }
  try { series = await restTool(cfg, 'get_indicator_series', { symbol: a.id, timeframe: curTf, indicators: ['close', 'ema20', 'ema50', 'rsi14', 'macd', 'atr14'], tail: 12 }); } catch { /* kart yine de render */ }
  if (!sheet.open) return;
  host.replaceChildren(renderAnalysisCard({ asset: a, tf: curTf, full, health, conf, series, cfg }));
}
$('btn-hub-analysis')?.addEventListener('click', () => showAnalysis().catch((e) => showToast('Analiz hatası', humanizeError(e))));

// ---------- Ajan Konsolu (v7.5.0) ----------
// v7.9: izin profillerinin ne anlama geldiği Ayarlar'da açıkça yazılır (onay davranışı profille değişir).
const MCP_PROFILE_HINT = {
  readonly: 'Salt Okunur: ajan yalnız veri okur; grafiğe dokunamaz.',
  chart_alert: 'Grafik & Alarm: ajan varlık/zaman dilimi/görünümü kendisi değiştirir; çizim, silme ve ayar değişiklikleri için onay kartı çıkar.',
  full: 'Tam Kontrol: ajan onay beklemeden çizer, siler, indikatör/replay kullanır. Yalnız kendi cihazında, tek kullanıcı için.',
};
// MCP'yi kullanan ajanın ne yaptığını şeffaf gösterir: bağlantı, RTT/saat sapması, izin profili,
// araç çağrıları (süre + hata kodu + çizim doğrulaması), guardrail olayları ve oturum özeti.
let agentConsoleTimer = null;
const stopAgentConsole = () => { clearInterval(agentConsoleTimer); agentConsoleTimer = null; };

function showAgentConsole() {
  stopAgentConsole();
  const stateHost = el('div', { className: 'ac-state' });
  const grid = el('div', { className: 'ac-grid' });
  const logHost = el('div', { className: 'ac-logs' });
  const footNote = el('p', { className: 'note ac-hint' });
  const digestHost = el('div', { className: 'ac-digest' });

  const tile = (label, value, tone = '') => el('div', { className: `ac-tile ${tone}`.trim() },
    el('strong', { textContent: String(value) }),
    el('span', { textContent: label }));

  const stateBadge = (st) => {
    const connected = st.state === 'connected';
    const label = connected ? (st.foreground ? 'Bağlı · Ön plan' : 'Bağlı · Arka plan')
      : st.state === 'connecting' ? 'Bağlanıyor…' : st.state === 'error' ? 'Hata' : 'Kapalı';
    return el('span', { className: `status-pill ${connected ? 'live' : 'local'}`, textContent: label });
  };

  const paint = () => {
    const st = mcpBridge.statsSnapshot();
    const permLabel = PERMISSIONS.find(([v]) => v === settings.mcp.permission)?.[1] ?? settings.mcp.permission;
    const host = cleanBaseUrl(settings.mcp.url).replace(/^https?:\/\//i, '') || 'sunucu tanımlı değil';
    const rtt = Number.isFinite(mcpBridge.lastRttMs) ? `${mcpBridge.lastRttMs} ms` : '—';
    const skew = Number.isFinite(mcpBridge.lastClockSkewMs) ? `${mcpBridge.lastClockSkewMs} ms` : '—';

    stateHost.replaceChildren(
      el('div', { className: 'ac-head' },
        stateBadge({ state: mcpBridge.state, foreground: !document.hidden }),
        el('code', { className: 'ac-host', textContent: host, title: settings.mcp.url || '' })),
      el('div', { className: 'ac-meta' },
        el('span', { textContent: `İzin: ${permLabel}` }),
        el('span', { textContent: `RTT: ${rtt}` }),
        el('span', { textContent: `Saat sapması: ${skew}` }),
        el('span', { textContent: `Sürüm: v${APP_VERSION} (${APP_BUILD})` }),
        remoteInfoText() ? el('span', { textContent: remoteInfoText() }) : '',
        lastBudget() ? el('span', { textContent: `Bütçe: ${JSON.stringify(lastBudget()).slice(0, 60)}` }) : ''),
      mcpBridge.lastError ? el('p', { className: 'err ac-err', textContent: mcpBridge.lastError }) : '');

    grid.replaceChildren(
      tile('istek', st.calls),
      tile('hata', st.fail, st.fail ? 'down' : ''),
      tile('doğrulanmış çizim', st.verified, st.verified ? 'up' : ''),
      tile('ort. süre', st.avgMs == null ? '—' : `${st.avgMs} ms`));

    if (!mcpBridge.logs.length) {
      logHost.replaceChildren(el('p', { className: 'note', textContent: 'Bu oturumda henüz işlem yok. Asistan bağlandığında işlemler burada listelenir.' }));
    } else {
      logHost.replaceChildren(...mcpBridge.logs.map((l) => el('div', { className: `ac-row ${l.ok ? 'ok' : 'bad'}` },
        el('span', { className: 'ac-dot', textContent: l.ok ? '●' : '×' }),
        el('code', { className: 'ac-tool', textContent: l.tool ?? l.method, title: l.note ?? l.method }),
        l.verified === true ? el('span', { className: 'ac-tag up', textContent: `✓ ${Number(l.rendered ?? 0)} nesne` }) : '',
        l.code ? el('span', { className: 'ac-tag', textContent: l.code }) : '',
        el('small', { textContent: `${Number.isFinite(Number(l.ms)) ? l.ms : 0} ms · ${l.at}` }))));
    }

    footNote.textContent = st.calls
      ? `Bu oturumda ${st.calls} istek: ${st.ok} başarılı, ${st.fail} hatalı${st.denied ? `, ${st.denied} izin reddi` : ''}. Sunucu aynı çağrıyı tekrar çalıştırmaz (dedupe), hatalı döngüyü 3 tekrarda keser ve dakikalık bütçe uygular.`
      : 'Sunucu ajan sözleşmesi: aynı çağrı tekrar çalıştırılmaz, kör döngü kesilir, dakikalık bütçe uygulanır (sunucuda /contract.json).';
  };
  paint();

  const toggle = el('button', { type: 'button', className: 'btn main', textContent: mcpBridge.wantOpen ? 'Durdur' : 'Bağlan' });
  toggle.onclick = async () => {
    if (mcpBridge.wantOpen || mcpBridge.state === 'connected' || mcpBridge.state === 'connecting') await mcpBridge.disconnect();
    else await mcpBridge.connect();
    toggle.textContent = mcpBridge.wantOpen ? 'Durdur' : 'Bağlan';
    paint();
  };
  const clearBtn = el('button', { type: 'button', className: 'btn sm', textContent: 'Günlüğü temizle', onclick: () => { mcpBridge.resetLogs(); paint(); } });
  // v7.7 oturum özeti (P1-10): ajanın bu oturumda yaptıklarının worker defteri.
  const digestBtn = el('button', {
    type: 'button', className: 'btn sm', textContent: 'Oturum Özeti',
    onclick: async () => {
      const cfg = cfgFrom(settings);
      if (!cfg) { digestHost.replaceChildren(el('p', { className: 'note', textContent: 'Özet için Worker yapılandırması gerekir (Ayarlar → MCP Köprüsü).' })); return; }
      digestHost.replaceChildren(el('p', { className: 'note', textContent: 'Özet çekiliyor…' }));
      try {
        const d = await restTool(cfg, 'get_session_digest', { limit: 20 });
        const rows = Array.isArray(d?.recent) ? d.recent : [];
        const sug = Array.isArray(d?.suggestions) ? d.suggestions : [];
        digestHost.replaceChildren(
          el('p', { className: 'note', textContent: rows.length ? `Son ${rows.length} çağrı:` : 'Bu oturumda henüz işlem yok.' }),
          ...rows.map((r) => el('div', { className: 'ac-row' },
            el('code', { className: 'ac-tool', textContent: r.tool ?? r.name ?? '?' }),
            el('span', { className: r.ok === false ? 'down' : 'up', textContent: r.ok === false ? 'hata' : 'ok' }),
            el('small', { textContent: `${r.ms ?? r.durationMs ?? ''} ms · ${r.at ?? r.time ?? ''}` }))),
          ...sug.map((s) => el('p', { className: 'note', textContent: `• ${s}` })));
      } catch (e) {
        digestHost.replaceChildren(el('p', { className: 'err', textContent: humanizeError(e) }));
      }
    },
  });
  const settingsBtn = el('button', { type: 'button', className: 'btn sm', textContent: 'Köprü ayarları', onclick: () => { stopAgentConsole(); showSettings(); } });

  show('Ajan Konsolu', stateHost, grid, logHost, digestHost, footNote, el('div', { className: 'acts' }, toggle, clearBtn, digestBtn, settingsBtn));

  // Panel açıkken her 2 sn'de tazelenir; kapalıyken zamanlayıcı durur.
  agentConsoleTimer = setInterval(() => { if (!sheet.open) return stopAgentConsole(); paint(); }, 2_000);
}
sheet.addEventListener('close', stopAgentConsole);
sheet.addEventListener('close', () => {
  drawingStyleUI?.destroy?.();
  drawingStyleUI = null;
  drawingStyleController?.destroy?.();
  drawingStyleController = null;
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  invalidateDrawingStylePanel('Uygulama arka plana geçti; stil draft’i ve önizleme iptal edildi.');
});

// ---------- Android Geri Tuşu ----------
if (isApp) App.addListener('backButton', () => {
  if (sheet.open) return sheet.close();
  if (hasChart()) {
    const open = [...document.querySelectorAll('.vela-dialog, .vela-menu, .vela-popover, [class*="vela-"][class*="drawer"]')]
      .some((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().height > 0);
    if (open) return document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
  if (currentView === 'chart' && !$('chat').hidden) return openChat(false);
  if (currentView === 'chart') return goView(lastHubView || 'home');
  if (currentView !== 'home') return goView('home');
  App.minimizeApp();
});

// ---------- Başlangıç (Hızlı: Vela açılışta yüklenmez!) ----------
goView('home');
// Uygulama açılışı ve Piyasalar sekmesi aynı cache-aware otomatik tarama
// akışını kullanır. loadScanCache taze kaydı döndürürse ağ isteği oluşmaz.
// Ayarlar → Görünüm → "Açılışta tarama" kapalıysa açılışta hiç ağ isteği yapılmaz.
if (settings.autoScan !== false) {
  ensureMarketsScan().catch((error) => showToast('Tarama başlatılamadı', humanizeError(error)));
}
// Yakalanmamış hatalar sessizce kaybolmaz: konsola yazılır, kullanıcıya ölçülü toast.
function installGlobalErrorReporter() {
  let lastToastAt = 0;
  let shownInWindow = 0;
  let windowStart = 0;
  const report = (what, err) => {
    console.error(`[borsam] ${what}:`, err);
    const now = Date.now();
    if (now - windowStart > 60_000) { windowStart = now; shownInWindow = 0; }
    if (shownInWindow >= 3 || now - lastToastAt < 10_000) return;
    lastToastAt = now;
    shownInWindow++;
    try { showToast('Beklenmeyen bir hata oluştu', 'İşlem tamamlanamadı; tekrar deneyin.'); } catch { /* yoksay */ }
  };
  globalThis.addEventListener?.('error', (e) => {
    if (e?.target && e.target !== globalThis) return;
    report('yakalanmamış hata', e?.error || e?.message);
  });
  globalThis.addEventListener?.('unhandledrejection', (e) => report('yakalanmamış promise reddi', e?.reason));
}
installGlobalErrorReporter();
refreshTape();
refreshAiStatus();
if (settings.mcp?.autoStart && settings.mcp?.url && settings.mcp?.token) {
  setTimeout(() => mcpBridge.connect(), 800);
}
// v7.7 açılış sağlık kontrolü (P0-2): zinciri kur + tek seferlik /health + /api/status.
// REST yapılandırılmadıysa sıfır istek (açılışta sıfır istek ilkesi korunur).
applyDataChain();
if (cfgFrom(settings)) setTimeout(() => { refreshRemoteInfo(); }, 1200);
// Vela parçaları ilk grafik açılışından önce idle'da ısıtılır (veri tasarrufu açıksa atlanır).
if ('requestIdleCallback' in globalThis && !globalThis.navigator?.connection?.saveData) {
  requestIdleCallback(() => { loadVela().catch(() => {}); }, { timeout: 6000 });
}
setInterval(() => { if (!document.hidden) refreshTape(); }, 60_000);
setInterval(() => { if (!document.hidden && currentView === 'chart' && hasChart()) header(); }, 30_000);

if (!isApp) {
  globalThis.borsam = {
    version: { appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION },
    get ws() { return ws; },
    get currentView() { return currentView; },
    goView,
    ensureChart,
    openAsset,
    perform: (action, options = {}) => isDrawingOperation(action)
      ? executeManualDrawingOperation(action)
      : perform(action, options),
    submit,
    bars,
    auto: () => auto,
    // A3: kayıt sürekliliği durumu (rozet + yeniden deneme).
    saveState: () => drawingAutosave.status(),
    flushSave: (origin = 'manual') => drawingAutosave.flush(origin),
    markUnsaved: () => drawingAutosave.mark(),
    settleSave: (origin = 'external') => drawingAutosave.settle({ origin }),
    tapeQuotes,
    settings,
    showDraw,
    showDrawingStyle,
    showIndicators,
    showAlarms,
    showSettings,
    showAgentConsole,
    // Önizleme/DOM smoke testleri için görsel yardımcılar.
    loadVela,
    showToast,
    showAlarmBanner,
    can: () => Boolean(vela),
    // Görsel bileşenlerin DOM doğrulaması için salt okunur yardımcılar.
    ui: {
      renderHome, renderMarkets, renderMarketDashboard, renderPulse, paintPulseCard,
      renderBreadth, makeRadarRow, makeWatchRow, makeSparkSvg,
      renderWelcomeInto, renderScorecardCard, renderAnalysisCard, renderHamSummaryCard, renderMtfCard, renderLocalBriefCard,
      renderResumeCard, flashQuote,
    },
    mcpBridge,
    captureChartJpeg: () => (hasChart() ? captureChartJpeg(chart(), { hostEl: $('chart'), theme: settings.theme }) : null),
  };
}
