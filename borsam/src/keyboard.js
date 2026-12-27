// Vela, boyutu değişince açık metin kutusunu ve düzenleme çubuğunu kapatır. Telefonda klavye açılınca
// ekran daraldığı için yazı kaybolur. Çizimde yazarken grafiğin boyutu sabit tutulur, yazılan yer
// klavyenin üstünde kalacak şekilde grafik yukarı kaydırılır.
const editable = (e) => e?.matches?.('input:not([type=range]):not([type=checkbox]), textarea, [contenteditable=true]');
const inline = (e) => editable(e) && !e.closest?.('.vela-dialog, .vela-drawer');

export function keepEditorOpen(host) {
  let frozen = false, timer;
  const place = () => {
    if (!frozen) return;
    const a = document.activeElement, room = host.parentElement.getBoundingClientRect();
    host.style.transform = '';
    if (!inline(a) || !host.contains(a)) return;
    const r = a.getBoundingClientRect(), pop = document.querySelector('.vela-dpop')?.getBoundingClientRect();
    const near = pop && Math.abs(pop.top - r.bottom) < 60 ? pop.bottom : r.bottom;
    const up = Math.min(Math.max(0, near + 12 - room.bottom), Math.max(0, r.top - room.top - 8));
    if (up > 0) host.style.transform = `translateY(${-Math.round(up)}px)`;
  };
  const freeze = () => {
    clearTimeout(timer);
    if (frozen) return;
    frozen = true;
    const { width, height } = host.getBoundingClientRect();
    Object.assign(host.style, { flex: 'none', width: `${width}px`, height: `${height}px` });
  };
  const release = (force = false) => {
    const active = document.activeElement;
    if (!frozen || (!force && inline(active) && active && host.contains(active))) return;
    frozen = false;
    clearTimeout(timer);
    Object.assign(host.style, { flex: '', width: '', height: '', transform: '' });
  };
  host.addEventListener('focusin', (e) => { if (inline(e.target)) { freeze(); requestAnimationFrame(place); } });
  // Klavye kapanana kadar beklenir, yoksa ara boyutlar düzenleme çubuğunu kapatır.
  host.addEventListener('focusout', () => { clearTimeout(timer); timer = setTimeout(release, 700); place(); });
  // Yazıya basılı tutunca telefonun kopyala-yapıştır menüsü açılır, grafiğin menüsü araya girip odağı almaz.
  host.addEventListener('contextmenu', (e) => { if (inline(e.target)) e.stopPropagation(); }, true);
  globalThis.addEventListener?.('resize', () => {
    // Telefon yana döndüyse eski boyutu tutmanın anlamı kalmaz. Odak blur
    // olamasa bile zorla serbest bırak; aksi halde sabit boyut kalabilir.
    const parent = host.parentElement;
    const rotated = frozen && parent && Math.abs(parent.clientWidth - host.offsetWidth) > 40;
    if (rotated) {
      document.activeElement?.blur?.();
      release(true);
    }
    place();
  });
}
