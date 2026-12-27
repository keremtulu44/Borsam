// Vela grafiğinden vision modeli için sıkıştırılmış JPEG ekran görüntüsü üretir.
// Sunucunun 4 MiB gövde sınırını ve base64'ün ~%33 boyut artışını güvenli payla gözetir.
import { drawVelaAttribution } from './attribution.js';

export const MAX_IMAGE_BASE64_BYTES = 2_400_000; // ~1.8 MB ikili JPEG ≈ 2.4 MB base64 (4 MiB JSON sınırı için geniş pay)
export const MAX_IMAGE_WIDTH = 1280;

/** data URL'nin base64 gövdesinin yaklaşık bayt boyutunu döndürür. */
export function estimateBase64Bytes(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return 0;
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.length - idx - 1 : dataUrl.length;
}

/** Verilen canvas'ı boyutlandırıp JPEG data URL'ye çevirir; sınırı aşarsa kalite ve genişlik düşürür. */
export function compressCanvasToJpeg(srcCanvas, {
  bgColor = '#080a0f',
  maxWidth = MAX_IMAGE_WIDTH,
  maxBase64Bytes = MAX_IMAGE_BASE64_BYTES,
  qualities = [0.84, 0.72, 0.60, 0.48],
  attribution = false,
  theme = bgColor === '#f6f7f9' ? 'light' : 'dark',
} = {}) {
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return null;
  const widths = [Math.min(srcCanvas.width, maxWidth), Math.min(srcCanvas.width, 1024), Math.min(srcCanvas.width, 800)];
  const uniqueWidths = [...new Set(widths.filter((w) => w >= 200))];
  const work = document.createElement('canvas');
  const ctx = work.getContext('2d');
  if (!ctx) return null;

  for (const w of uniqueWidths) {
    const h = Math.max(1, Math.round((srcCanvas.height * w) / srcCanvas.width));
    work.width = w;
    work.height = h;
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(srcCanvas, 0, 0, w, h);
    // Yalnız grafik capture'ında attribution:true verilir. Her JPEG sürümünde
    // Vela adı + proje adresi + NOTICE etiketi aynı piksellerde kalır.
    if (attribution) drawVelaAttribution(ctx, w, h, { theme });
    for (const q of qualities) {
      const url = work.toDataURL('image/jpeg', q);
      if (estimateBase64Bytes(url) <= maxBase64Bytes) return url;
    }
  }
  // En küçük son çare
  const fallback = work.toDataURL('image/jpeg', 0.4);
  return estimateBase64Bytes(fallback) <= maxBase64Bytes ? fallback : null;
}

/** Kullanıcının yüklediği görsel dosyasını da 4 MiB sınırına göre JPEG data URL olarak sıkıştırır. */
export async function compressImageFile(file, opts = {}) {
  const url = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error('Görsel okunamadı.'));
    r.readAsDataURL(file);
  });
  if (estimateBase64Bytes(url) <= (opts.maxBase64Bytes ?? MAX_IMAGE_BASE64_BYTES) && /^data:image\/jpeg/i.test(url)) return url;
  const img = await new Promise((res, rej) => {
    const el = new Image();
    el.onload = () => res(el);
    el.onerror = () => rej(new Error('Görsel çözümlenemedi.'));
    el.src = url;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = opts.bgColor ?? '#080a0f';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0);
  const out = compressCanvasToJpeg(c, opts);
  if (!out) throw new Error('Görsel 4 MiB sınırına sığdırılamadı. Daha küçük bir görüntü seç.');
  return out;
}

/** Vela grafiğinin canlı görüntüsünü JPEG base64 olarak alır (vektörel diyagonal katmanı dahil). */
export function captureChartJpeg(chart, { hostEl = null, theme = 'dark', maxWidth = undefined } = {}) {
  const bgColor = theme === 'light' ? '#f6f7f9' : '#080a0f';
  try {
    const nativeCanvas = chart?.renderer?.screenshotCanvas?.();
    if (nativeCanvas && nativeCanvas.width && nativeCanvas.height) {
      const vecCv = typeof document !== 'undefined' ? document.getElementById('borsam-vector-canvas') : null;
      if (vecCv && vecCv.width > 10 && vecCv.height > 10) {
        try {
          const merged = document.createElement('canvas');
          merged.width = nativeCanvas.width;
          merged.height = nativeCanvas.height;
          const mctx = merged.getContext('2d');
          mctx.fillStyle = bgColor;
          mctx.fillRect(0, 0, merged.width, merged.height);
          mctx.drawImage(nativeCanvas, 0, 0, merged.width, merged.height);
          mctx.drawImage(vecCv, 0, 0, merged.width, merged.height);
          return compressCanvasToJpeg(merged, { bgColor, maxWidth, attribution: true, theme });
        } catch { /* doğrudan nativeCanvas */ }
      }
      return compressCanvasToJpeg(nativeCanvas, { bgColor, maxWidth, attribution: true, theme });
    }
  } catch { /* yedek birleştirmeye düş */ }
  // Yedek: #chart içindeki tüm canvas katmanlarını sırayla birleştir.
  if (!hostEl) return null;
  const canvases = [...hostEl.querySelectorAll('canvas')].filter((c) => c.width > 10 && c.height > 10);
  if (!canvases.length) return null;
  const hr = hostEl.getBoundingClientRect();
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(hr.width));
  out.height = Math.max(1, Math.round(hr.height));
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, out.width, out.height);
  for (const cv of canvases) {
    const r = cv.getBoundingClientRect();
    try { ctx.drawImage(cv, r.left - hr.left, r.top - hr.top, r.width, r.height); } catch { /* tainted canvas atlanır */ }
  }
  return compressCanvasToJpeg(out, { bgColor, maxWidth, attribution: true, theme });
}
