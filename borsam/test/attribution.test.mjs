import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import {
  VELA_ATTRIBUTION_TEXT, VELA_NOTICE_PATH, VELA_PROJECT_URL, drawVelaAttribution,
} from '../src/attribution.js';
import { captureChartJpeg, compressCanvasToJpeg } from '../src/vision.js';

function recordingContext() {
  const calls = [];
  return {
    calls,
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillRect(...args) { calls.push(['fillRect', ...args]); },
    strokeRect(...args) { calls.push(['strokeRect', ...args]); },
    measureText(text) { return { width: text.length * 7 }; },
    fillText(...args) { calls.push(['fillText', ...args]); },
  };
}

test('Vela attribution helper writes project name, URL and NOTICE with restored context', () => {
  const ctx = recordingContext();
  assert.equal(drawVelaAttribution(ctx, 800, 450, { theme: 'light' }), true);
  const text = ctx.calls.find((call) => call[0] === 'fillText')?.[1] ?? '';
  assert.match(text, /Vela/);
  assert.match(text, /velacharts\.dev/);
  assert.match(text, /NOTICE/);
  assert.equal(ctx.calls.at(-1)[0], 'restore');
  assert.equal(VELA_PROJECT_URL, 'https://velacharts.dev');
  assert.equal(VELA_NOTICE_PATH, '/licenses/vela-0.11.5-NOTICE');
  assert.match(VELA_ATTRIBUTION_TEXT, /Vela/);
  assert.equal(drawVelaAttribution(null, 800, 450), false);
});

test('chart JPEG capture stamps attribution after canvas scaling', async () => {
  const source = createCanvas(640, 360);
  const sourceCtx = source.getContext('2d');
  sourceCtx.fillStyle = '#336699';
  sourceCtx.fillRect(0, 0, source.width, source.height);
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => createCanvas(1, 1),
    getElementById: () => null,
  };
  try {
    const dataUrl = captureChartJpeg({ renderer: { screenshotCanvas: () => source } }, {
      theme: 'dark', maxWidth: 320,
    });
    assert.match(dataUrl, /^data:image\/jpeg/);
    const image = await loadImage(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
    const output = createCanvas(image.width, image.height);
    const outputCtx = output.getContext('2d');
    outputCtx.drawImage(image, 0, 0);
    const stamped = outputCtx.getImageData(8, output.height - 8, 1, 1).data;
    // Solid source cannot contain the dark attribution plate at this corner.
    assert.notDeepEqual([...stamped], [0x33, 0x66, 0x99, 0xff]);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('generic image compression stays unstamped; chart fallback also carries attribution', async () => {
  const source = createCanvas(300, 200);
  const ctx = source.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, source.width, source.height);
  source.getBoundingClientRect = () => ({ left: 0, top: 0, width: source.width, height: source.height });
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => createCanvas(1, 1), getElementById: () => null };
  try {
    const plain = compressCanvasToJpeg(source, { maxWidth: 300 });
    const stamped = compressCanvasToJpeg(source, { maxWidth: 300, attribution: true, theme: 'light' });
    assert.notEqual(plain, stamped, 'attribution opt-in must change the JPEG pixels');
    const hostEl = {
      querySelectorAll: () => [source],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }),
    };
    const fallback = captureChartJpeg({}, { hostEl, theme: 'light', maxWidth: 300 });
    assert.match(fallback, /^data:image\/jpeg/);
    const unstampedFallback = compressCanvasToJpeg(source, { bgColor: '#f6f7f9', maxWidth: 300 });
    assert.notEqual(fallback, unstampedFallback, 'fallback capture must include the attribution layer');
    const image = await loadImage(Buffer.from(fallback.slice(fallback.indexOf(',') + 1), 'base64'));
    const output = createCanvas(image.width, image.height);
    const outputCtx = output.getContext('2d');
    outputCtx.drawImage(image, 0, 0);
    const pixels = outputCtx.getImageData(0, 0, output.width, output.height).data;
    assert.ok([...pixels].some((value, index) => index % 4 !== 3 && value < 240), 'attribution must produce readable non-background pixels');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('host HTML exposes both Vela project and readable NOTICE links', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="vela-attribution"/);
  assert.match(html, /href="https:\/\/velacharts\.dev"/);
  assert.match(html, /href="\/licenses\/vela-0\.11\.5-NOTICE"/);
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.vela-host-attribution/);
  assert.match(css, /z-index:\s*40/);
});
