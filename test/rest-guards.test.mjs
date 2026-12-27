import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const FULL = 'secret-full-rest-guards';
const RO = 'secret-readonly-rest-guards';
const BASE = 'https://borsam-mcp.workers.dev';

function yahooJson(n = 140, base = 200) {
  const now = Math.floor(Date.now() / 1000);
  const timestamp = Array.from({ length: n }, (_, i) => now - (n - i) * 86_400);
  const close = Array.from({ length: n }, (_, i) => base + i * 0.25 + Math.sin(i / 5) * 2);
  return {
    chart: {
      result: [{
        meta: { regularMarketPrice: close.at(-1), previousClose: close.at(-2) },
        timestamp,
        indicators: {
          quote: [{
            open: close.map((value) => value - 0.4),
            high: close.map((value) => value + 1.2),
            low: close.map((value) => value - 1.1),
            close,
            volume: close.map((_, i) => 100_000 + i * 1_000),
          }],
        },
      }],
      error: null,
    },
  };
}

function makeEnv({ onPhoneCall = null } = {}) {
  const phoneCalls = [];
  let marketCalls = 0;
  const relay = {
    async fetch(urlOrRequest, init) {
      const url = typeof urlOrRequest === 'string' ? urlOrRequest : urlOrRequest.url;
      if (url.includes('/internal/status')) {
        return Response.json({ phoneConnected: true, phoneForeground: true, activeAsset: 'BIST:THYAO' });
      }
      if (url.includes('/internal/call')) {
        const body = JSON.parse(init.body);
        phoneCalls.push(body);
        const result = onPhoneCall
          ? await onPhoneCall(body)
          : body.method === 'get_watchlist'
            ? { watchlist: ['BIST:THYAO'] }
            : { ok: true, method: body.method, params: body.params };
        return Response.json({ ok: true, result });
      }
      if (url.includes('/internal/proposal')) return Response.json({ ok: false, error: 'proposal_not_found' }, { status: 404 });
      return Response.json({ ok: true });
    },
  };
  const env = {
    MCP_TOKEN: FULL,
    READONLY_TOKEN: RO,
    PHONE_RELAY: { idFromName: () => 'relay-id', get: () => relay },
    FETCH_FN: async () => { marketCalls += 1; return Response.json(yahooJson()); },
  };
  return { env, phoneCalls, marketCalls: () => marketCalls };
}

function request(path, {
  method = 'GET', token = FULL, session = 'rest-guard-session', body = null,
} = {}) {
  const headers = { Authorization: `Bearer ${token}`, 'Mcp-Session-Id': session };
  if (body !== null) headers['Content-Type'] = 'application/json';
  return new Request(`${BASE}${path}`, {
    method, headers, ...(body !== null ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function jsonResponse(response, expectedStatus = 200) {
  assert.equal(response.status, expectedStatus, await response.clone().text());
  return response.json();
}

test('REST scan aynı runTool bütçe/dedupe/meta akışından geçer', async () => {
  const { env, marketCalls } = makeEnv();
  const path = '/api/scan/bist30?preset=all&limit=1&tf=D';
  const first = await jsonResponse(await worker.fetch(request(path, { session: 'rest-scan-dedupe' }), env));
  assert.equal(first.ok, true);
  assert.equal(first.meta.tool, 'scan_bist');
  assert.ok(first.meta.budget);
  assert.ok(first.meta.budget.used.scan >= 8);
  assert.ok(Array.isArray(first.data.results));
  const afterFirst = marketCalls();
  assert.ok(afterFirst > 0, 'ilk tarama gerçek veri sağlayıcısını çağırmalı');

  const second = await jsonResponse(await worker.fetch(request(path, { session: 'rest-scan-dedupe' }), env));
  assert.equal(second.meta.deduplicated, true);
  assert.equal(second.meta.dedupeReason, 'recent_identical_call');
  assert.equal(marketCalls(), afterFirst, 'dedupe edilen tarama veri sağlayıcısına tekrar gitmemeli');
});

test('REST scan bütçe guard’ı dördüncü tarama maliyetinden önce durdurur', async () => {
  const { env, marketCalls } = makeEnv();
  for (let i = 1; i <= 3; i += 1) {
    const body = await jsonResponse(await worker.fetch(
      request(`/api/scan/invalid-universe-${i}`, { session: 'rest-scan-budget' }), env,
    ), 400);
    assert.equal(body.ok, false);
    assert.equal(body.errorInfo.code, 'invalid_universe', JSON.stringify(body));
  }
  const blocked = await jsonResponse(await worker.fetch(
    request('/api/scan/invalid-universe-4', { session: 'rest-scan-budget' }), env,
  ), 400);
  assert.equal(blocked.errorInfo.code, 'budget_exceeded');
  assert.equal(blocked.code, 'budget_exceeded');
  assert.equal(marketCalls(), 0, 'geçersiz universe gerçek taramaya girmemeli');
});

test('REST scan invalid timeframe ortak MCP hata zarfını döner', async () => {
  const { env, marketCalls } = makeEnv();
  const body = await jsonResponse(await worker.fetch(
    request('/api/scan/bist30?tf=7h', { session: 'rest-scan-timeframe' }), env,
  ), 400);
  assert.equal(body.ok, false);
  assert.equal(body.code, 'invalid_timeframe');
  assert.equal(body.errorInfo.code, 'invalid_timeframe');
  assert.ok(Array.isArray(body.allowed));
  assert.equal(marketCalls(), 0);
});

test('REST phone command get_watchlist dedupe ve ortak guard meta taşır', async () => {
  const { env, phoneCalls } = makeEnv();
  const body = { method: 'get_watchlist', params: {} };
  const first = await jsonResponse(await worker.fetch(
    request('/api/phone/command', { method: 'POST', body, session: 'rest-phone-dedupe' }), env,
  ));
  assert.equal(first.ok, true);
  assert.deepEqual(first.data.watchlist, ['BIST:THYAO']);
  assert.equal(first.meta.tool, 'get_watchlist');
  assert.ok(first.meta.budget);
  assert.equal(phoneCalls.length, 1);
  assert.equal(phoneCalls[0].method, 'get_watchlist');
  assert.ok(phoneCalls[0].sessionId);

  const second = await jsonResponse(await worker.fetch(
    request('/api/phone/command', { method: 'POST', body, session: 'rest-phone-dedupe' }), env,
  ));
  assert.equal(second.meta.deduplicated, true);
  assert.equal(phoneCalls.length, 1, 'aynı telefon komutu Relay’e tekrar gönderilmemeli');
});

test('REST phone command yalnız telefon grubunu kabul eder; readonly Relay’e ulaşamaz', async () => {
  const { env, phoneCalls } = makeEnv();
  for (const method of ['get_quote', 'not_a_real_phone_method']) {
    const body = await jsonResponse(await worker.fetch(
      request('/api/phone/command', {
        method: 'POST', body: { method, params: { symbol: 'BIST:THYAO' } }, session: `rest-phone-reject-${method}`,
      }), env,
    ), 400);
    assert.equal(body.ok, false);
    assert.equal(body.code, 'phone_tool_required');
  }
  const denied = await worker.fetch(request('/api/phone/command', {
    method: 'POST', token: RO, body: { method: 'get_watchlist', params: {} }, session: 'rest-phone-readonly',
  }), env);
  assert.equal(denied.status, 403);
  assert.equal(phoneCalls.length, 0);
});

test('REST phone command async proposal yanıtını başarı veya çizim olarak etiketlemez', async () => {
  const pending = {
    status: 'approval_required', proposalId: 'pr_rest_route', commandId: 'cmd_rest_route',
    mutationApplied: false, expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const { env, phoneCalls } = makeEnv({ onPhoneCall: async () => pending });
  const body = await jsonResponse(await worker.fetch(request('/api/phone/command', {
    method: 'POST', body: { method: 'open_asset', params: { symbol: 'BIST:THYAO' } }, session: 'rest-phone-proposal',
  }), env));
  assert.equal(body.status, 'approval_required');
  assert.equal(body.proposalId, 'pr_rest_route');
  assert.equal(body.mutationApplied, false);
  assert.equal(body.newDraw, false);
  assert.equal(body.render.status, 'pending_approval');
  assert.equal(body.meta.approvalRequired, true);
  assert.equal(phoneCalls.length, 1);
});

test('MCP BIST resource read runTool dedupe ve ortak zarfı kullanır', async () => {
  const { env, marketCalls } = makeEnv();
  const read = async () => jsonResponse(await worker.fetch(request('/mcp', {
    method: 'POST', session: 'resource-scan-dedupe',
    body: { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'borsam://bist30' } },
  }), env));
  const first = await read();
  const firstPayload = JSON.parse(first.result.contents[0].text);
  assert.equal(firstPayload.ok, true);
  assert.equal(firstPayload.meta.tool, 'scan_bist');
  assert.ok(Array.isArray(firstPayload.data.results));
  const afterFirst = marketCalls();
  assert.ok(afterFirst > 0);

  const second = await read();
  const secondPayload = JSON.parse(second.result.contents[0].text);
  assert.equal(secondPayload.meta.deduplicated, true);
  assert.equal(marketCalls(), afterFirst, 'resource tekrarında tarama yeniden yapılmamalı');
});

test('MCP watchlist resource read full token ve runTool guard’larından geçer', async () => {
  const { env, phoneCalls } = makeEnv();
  const read = async () => jsonResponse(await worker.fetch(request('/mcp', {
    method: 'POST', session: 'resource-watchlist-dedupe',
    body: { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'borsam://watchlist' } },
  }), env));
  const first = await read();
  const firstPayload = JSON.parse(first.result.contents[0].text);
  assert.equal(firstPayload.ok, true);
  assert.equal(firstPayload.meta.tool, 'get_watchlist');
  assert.deepEqual(firstPayload.data.watchlist, ['BIST:THYAO']);
  assert.equal(phoneCalls.length, 1);

  const second = await read();
  const secondPayload = JSON.parse(second.result.contents[0].text);
  assert.equal(secondPayload.meta.deduplicated, true);
  assert.equal(phoneCalls.length, 1, 'resource tekrarında Relay’e ikinci komut gitmemeli');
});

test('REST phone command MCP image content’i images[] içinde korur', async () => {
  const { env } = makeEnv({
    onPhoneCall: async () => ({
      base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', timeframe: 'D', bytes: 3,
    }),
  });
  const body = await jsonResponse(await worker.fetch(request('/api/phone/command', {
    method: 'POST', body: { method: 'capture_chart_image', params: {} }, session: 'rest-phone-image',
  }), env));
  assert.equal(body.ok, true);
  assert.equal(body.meta.tool, 'capture_chart_image');
  assert.deepEqual(body.images, [{ base64: 'AAAA', mimeType: 'image/jpeg' }]);
});
