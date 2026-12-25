// D1: tüm MCP araçları için ortak zarf: ok / data / meta / warnings / error.
import { ANALYSIS_LIMIT } from '../market.js';
import { APP_VERSION, WORKER_VERSION, APP_BUILD, SCHEMA_VERSION, CHANGELOG } from './version.js';

export const BASE_META = () => ({
  asOf: null,
  fetchedAt: new Date().toISOString(),
  delayed: true,
  timezone: 'Europe/Istanbul',
  source: 'Borsam MCP Worker',
  scoringProfile: 'full-v2',
  legacyProfile: 'full-v1',
  seriesLimit: ANALYSIS_LIMIT,
  version: WORKER_VERSION,
  workerVersion: WORKER_VERSION,
  appVersion: APP_VERSION,
  build: APP_BUILD,
  schemaVersion: SCHEMA_VERSION,
  // v7.5.0: her araç yanıtında 9 KB'lık geçmiş taşımak ajan bağlamını şişiriyordu.
  // Yalnız son sürümün özeti + tam liste için URL döner (GET /changelog).
  changelog: CHANGELOG.slice(0, 1),
  changelogUrl: '/changelog',
});

export const asText = (obj) => ({
  content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
});

/** Başarılı araç yanıtı: eski üst düzey alanlar korunur, `data` ve ortak `meta` eklenir. */
export function okEnvelope(payload = {}, metaExtra = {}, warnings = []) {
  const meta = { ...BASE_META(), ...(payload.meta ?? {}), ...metaExtra };
  const { meta: _oldMeta, error: _oldError, warnings: _oldWarn, ...rest } = payload;
  return asText({
    ok: true,
    ...rest,
    data: rest,
    meta,
    warnings: [...(_oldWarn ?? []), ...warnings],
    error: null,
  });
}

/** Hata / render_failed / needs_from_to_through yanıtı: ortak zarf + isError. */
export function failEnvelope(error, extra = {}, metaExtra = {}, warnings = []) {
  const { meta: _m, error: _e, warnings: _w, ...rest } = extra;
  return {
    isError: true,
    ...asText({
      ...rest,
      ok: false,
      data: null,
      meta: { ...BASE_META(), ...(_m ?? {}), ...metaExtra },
      warnings: [...(_w ?? []), ...warnings],
      error,
    }),
  };
}
