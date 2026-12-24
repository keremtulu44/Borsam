import test from 'node:test';
import assert from 'node:assert/strict';
import { apiModeOf, buildAskBody, buildChatBody, parseChatReply, ask } from '../src/ai.js';

test('apiMode varsayılanı chat, ask yedek olarak açıkça seçilir', () => {
  assert.equal(apiModeOf({}), 'chat');
  assert.equal(apiModeOf({ apiMode: 'ask' }), 'ask');
  assert.equal(apiModeOf({ apiMode: 'bilinmeyen' }), 'chat');
});

test('buildChatBody: messages biçimi, stream kapalı, auto fleet olur', () => {
  const b = buildChatBody({ model: 'auto', text: 'THYAO yorumla', context: { x: 1 }, history: [{ role: 'user', content: 'önceki' }] });
  assert.equal(b.model, 'fleet');
  assert.equal(b.stream, false);
  assert.equal(b.messages[0].role, 'system');
  assert.match(b.messages[0].content, /teknik analiz/);
  assert.equal(b.messages[1].content, 'önceki');
  assert.match(b.messages[2].content, /BAĞLAM/);
  assert.match(b.messages[2].content, /SORU: THYAO yorumla/);
  assert.equal(b.max_tokens, 4000);
});

test('buildChatBody: görsel image_url parçalarıyla gider', () => {
  const b = buildChatBody({ model: 'vision', text: 'bunu oku', context: {}, images: ['data:image/png;base64,xx'] });
  const parts = b.messages.at(-1).content;
  assert.equal(parts[1].type, 'image_url');
  assert.equal(parts[1].image_url.url, 'data:image/png;base64,xx');
});

test('buildAskBody geriye uyumlu: geçmişsiz prompt+system, geçmişli messages', () => {
  const a = buildAskBody({ model: 'deep', text: 'soru', context: { y: 2 } });
  assert.equal(a.prompt, 'soru');
  assert.match(a.system, /BAĞLAM/);
  assert.equal(a.messages, undefined);
  const m = buildAskBody({ model: 'deep', text: 'soru', context: {}, history: [{ role: 'user', content: 'h' }] });
  assert.equal(m.prompt, undefined);
  assert.equal(m.messages[1].content, 'h');
  assert.match(m.messages.at(-1).content, /SORU: soru/);
});

test('parseChatReply: JSON yanıt, length kesikliği işaretlenir', () => {
  const o = { id: 'x1', model: 'fleet', choices: [{ message: { role: 'assistant', content: 'Merhaba' }, finish_reason: 'length' }] };
  const r = parseChatReply(o);
  assert.equal(r.text, 'Merhaba');
  assert.equal(r.truncated, true);
  assert.equal(r.model, 'fleet');
  assert.equal(parseChatReply(JSON.stringify(o)).text, 'Merhaba');
});

test('parseChatReply: SSE içinde error parçası yarı metni tam saydırmaz', () => {
  const sse = 'data: {"choices":[{"delta":{"content":"yarım "}}]}\n\ndata: {"error":{"message":"sağlayıcı düştü"}}\n\ndata: [DONE]\n';
  const r = parseChatReply(sse);
  assert.ok(r.error); assert.match(r.error, /sağlayıcı düştü/);
});

test('ask chat biçiminde /v1/chat/completions çağırır, ask biçiminde /v1/ask', async () => {
  const seen = [];
  const okJson = { id: 'c1', model: 'fleet', choices: [{ message: { content: 'Tamamdır **bitti**' }, finish_reason: 'stop' }] };
  const fetchChat = async (url, init) => { seen.push(url); return { status: 200, headers: new Headers(), text: async () => JSON.stringify(okJson) }; };
  const r1 = await ask({ settings: { url: 'https://ornek.com', key: 'k', apiMode: 'chat' }, model: 'fast', text: 'merhaba', context: {}, fetchImpl: fetchChat, sleepImpl: async () => {} });
  assert.equal(r1.text, 'Tamamdır **bitti**');
  assert.equal(seen[0], 'https://ornek.com/v1/chat/completions');

  const fetch401 = async () => ({ status: 401, headers: new Headers(), text: async () => JSON.stringify({ error: { message: 'bad key', code: 'invalid_api_key' } }) });
  await assert.rejects(
    ask({ settings: { url: 'https://ornek.com', key: 'yanlis', apiMode: 'chat' }, model: 'fast', text: 'merhaba', context: {}, fetchImpl: fetch401, sleepImpl: async () => {} }),
    (e) => /401/.test(e.message) && /Chat Completions/.test(e.message),
  );
});
