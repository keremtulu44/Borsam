// Vela Apache-2.0 NOTICE için host ve raster attribution helper'ları.
// DOM bağlantısı ile capture edilen JPEG aynı ekrandaki Vela kimliğini taşır.

export const VELA_PROJECT_URL = 'https://velacharts.dev';
export const VELA_NOTICE_PATH = '/licenses/vela-0.11.5-NOTICE';
export const VELA_ATTRIBUTION_TEXT = 'Grafik altyapısı: Vela';

/**
 * Canvas üzerinde okunabilir, kontrasta sahip bir Vela atfı çizer.
 * Bu helper grafik capture'ından önce çağrılır; kullanıcı tarafından yüklenen
 * görüntülere otomatik olarak atf eklemez.
 */
export function drawVelaAttribution(ctx, width, height, { theme = 'dark' } = {}) {
  if (!ctx || !(Number(width) > 0) || !(Number(height) > 0)) return false;
  const w = Math.max(1, Math.round(Number(width)));
  const h = Math.max(1, Math.round(Number(height)));
  const light = theme === 'light';
  const compact = w < 430;
  const text = compact ? 'Vela · velacharts.dev · NOTICE' : 'Grafik altyapısı: Vela · velacharts.dev · NOTICE';
  const fontSize = Math.max(10, Math.min(13, Math.round(w / 55)));

  ctx.save();
  try {
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Roboto", sans-serif`;
    const measured = ctx.measureText ? ctx.measureText(text).width : text.length * fontSize * 0.55;
    const paddingX = Math.max(6, Math.round(fontSize * 0.65));
    const boxHeight = Math.max(24, Math.round(fontSize * 2));
    const boxWidth = Math.max(1, Math.min(w - 8, Math.ceil(measured + paddingX * 2)));
    const x = 4;
    const y = Math.max(4, h - boxHeight - 4);

    // Yarı saydam plaka, grafikteki mum/eksen renklerinden bağımsız okunurluk sağlar.
    ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(8,10,15,0.88)';
    ctx.fillRect(x, y, boxWidth, boxHeight);
    ctx.strokeStyle = light ? 'rgba(15,23,42,0.28)' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, boxWidth - 1), Math.max(0, boxHeight - 1));
    ctx.fillStyle = light ? '#0f172a' : '#eef1f6';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, x + paddingX, y + boxHeight / 2, Math.max(1, boxWidth - paddingX * 2));
    return true;
  } finally {
    ctx.restore();
  }
}
