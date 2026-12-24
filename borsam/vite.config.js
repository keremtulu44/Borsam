// Vela 0.11.5 için küçük düzeltmeler. Sürüm değişip kalıp bulunamazsa derleme durur.
const EDITS = [
  // Seçili olmayan bir çizimin üstünden kaydırınca çizim değil grafik kayar; dokununca çizim seçilir.
  ['if (e.button === 0 && this.drawings && this.deps.drawingsClaim?.(x, y)) {',
    "this.touchDrawing = e.pointerType === 'touch' && this.drawings && (this.deps.drawingsTouchPass?.(x, y) ?? false);\n      if (e.button === 0 && this.drawings && !this.touchDrawing && this.deps.drawingsClaim?.(x, y)) {"],
  ['drawingsClaim: (x, y) => this.userDrawings?.claim(x, y) ?? false,',
    `drawingsClaim: (x, y) => this.userDrawings?.claim(x, y) ?? false,
      drawingsTouchPass: (x, y) => {
        const u = this.userDrawings;
        if (!u || u.activeTool != null || u.eraserMode || u.measureMode || u.interaction.isPlacing()) return false;
        const hit = u.interaction.hitAt(x, y);
        return hit ? !u.selectedIds.has(hit.id) : false;
      },`],
  ['} else if (tapRelease && this.region === "data" && e.button === 0) {',
    `} else if (tapRelease && this.region === "data" && this.touchDrawing) {
        this.lastPressDrawing = true;
        this.deps.drawingsPointerDown?.(this.startX, this.startY, "off", false, false);
        this.deps.drawingsPointerUp?.(this.startX, this.startY, "off");
      } else if (tapRelease && this.region === "data" && e.button === 0) {`],
  // Ayar penceresinin başlığı da Türkçe olsun.
  ['title: meta?.label ?? this.t(TEXT11.settings),', 'title: velaTr.messages[`drawing.${first.type}.label`] ?? meta?.label ?? this.t(TEXT11.settings),'],
  // Parmağın birkaç piksel titremesi seçili çizimi yerinden oynatmaz.
  ['if (Math.abs(x - this.startX) > slop || Math.abs(y - this.startY) > slop) this.moved = true;\n          this.deps.drawingsPointerMove',
    'if (Math.abs(x - this.startX) > slop || Math.abs(y - this.startY) > slop) this.moved = true;\n          if (this.moved || e.pointerType !== "touch") this.deps.drawingsPointerMove'],
];
const touchFix = {
  name: 'vela-dokunmatik',
  transform(code, id) {
    if (!id.includes('@luxalgo/vela/dist') || !code.includes('this.deps.drawingsClaim?.(x, y)')) return null;
    for (const [from, to] of EDITS) {
      if (code.split(from).length !== 2) throw new Error('Vela değişmiş, düzeltme uygulanamadı: ' + from.slice(0, 60));
      code = code.replace(from, () => to);
    }
    code = `import velaTr from '@luxalgo/vela/locales/tr';\n${code}`;
    return { code, map: null };
  },
};
export default { base: './', plugins: [touchFix], build: { target: 'es2022', chunkSizeWarningLimit: 6000 }, publicDir: 'public' };
