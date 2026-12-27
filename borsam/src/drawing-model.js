// Canonical drawing modeli. Vela nesnelerini ikinci bir renderer'a çevirmez;
// mevcut Vela drawing JSON'uyla uyumlu, app-side metadata'lı saf model üretir.

export const DEFAULT_Z_INDEX = 100;
export const ASSISTANT_OWNERS = new Set(['ai', 'assistant', 'mcp']);

export const clone = (value) => {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
};

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const finite = (value, fallback = null) => Number.isFinite(Number(value)) ? Number(value) : fallback;

const COLOR_NUMBER = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const COLOR_COMPONENT = String.raw`(?:${COLOR_NUMBER}%?)`;
const COLOR_PERCENT = String.raw`(?:${COLOR_NUMBER}%)`;
const COLOR_HUE = String.raw`[+-]?(?:${COLOR_NUMBER})`;
const COLOR_FUNCTIONS = [
  new RegExp(`^rgba?\\(\\s*${COLOR_COMPONENT}\\s*,\\s*${COLOR_COMPONENT}\\s*,\\s*${COLOR_COMPONENT}(?:\\s*,\\s*${COLOR_COMPONENT})?\\s*\\)$`, 'i'),
  new RegExp(`^rgb\\(\\s*${COLOR_COMPONENT}\\s+${COLOR_COMPONENT}\\s+${COLOR_COMPONENT}(?:\\s*\\/\\s*${COLOR_COMPONENT})?\\s*\\)$`, 'i'),
  new RegExp(`^hsla?\\(\\s*${COLOR_HUE}\\s*,\\s*${COLOR_PERCENT}\\s*,\\s*${COLOR_PERCENT}(?:\\s*,\\s*${COLOR_COMPONENT})?\\s*\\)$`, 'i'),
  new RegExp(`^hsl\\(\\s*${COLOR_HUE}\\s+${COLOR_PERCENT}\\s+${COLOR_PERCENT}(?:\\s*\\/\\s*${COLOR_COMPONENT})?\\s*\\)$`, 'i'),
];

export function normalizeColor(value, fallback = null) {
  if (value == null || value === '') return fallback;
  const color = String(value).trim();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return color;
  if (COLOR_FUNCTIONS.some((pattern) => pattern.test(color))) return color;
  const named = new Set(['transparent', 'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'gray', 'grey']);
  return named.has(color.toLowerCase()) ? color.toLowerCase() : fallback;
}

export function normalizeStyle(style = {}) {
  const input = isObject(style) ? style : {};
  const lineWidth = finite(input.lineWidth, 2);
  const fillOpacity = finite(input.fillOpacity, finite(input.opacity, 0.18));
  return {
    ...clone(input),
    ...(input.lineColor != null ? { lineColor: normalizeColor(input.lineColor, input.lineColor) } : {}),
    ...(input.fillColor != null ? { fillColor: normalizeColor(input.fillColor, input.fillColor) } : {}),
    lineWidth: Math.max(0.5, Math.min(20, lineWidth ?? 2)),
    lineStyle: ['solid', 'dashed', 'dotted'].includes(input.lineStyle) ? input.lineStyle : (input.lineStyle ?? 'solid'),
    fillOpacity: Math.max(0, Math.min(1, fillOpacity ?? 0.18)),
  };
}

export function normalizeText(text = {}) {
  const input = isObject(text) ? text : {};
  // Uzunluk burada sessizce kırpılmaz; drawingErrors(), onay öncesi açık hata üretir.
  const value = input.value == null ? '' : String(input.value);
  return {
    ...clone(input),
    value,
    ...(input.color != null ? { color: normalizeColor(input.color, input.color) } : {}),
    ...(input.size != null ? { size: String(input.size) } : {}),
    bold: Boolean(input.bold),
    italic: Boolean(input.italic),
    ...(input.fontFamily ? { fontFamily: String(input.fontFamily).slice(0, 100) } : {}),
  };
}

/** Vela drawing JSON'unu canonical forma normalize eder; bilinmeyen Vela alanlarını korur. */
export function normalizeDrawingSpec(input = {}, {
  owner = 'user', source = 'manual', proposalId = null, transactionId = null,
} = {}) {
  if (!isObject(input)) throw Object.assign(new Error('Drawing nesnesi gerekir.'), { code: 'invalid_drawing' });
  const type = String(input.type ?? input.kind ?? '').trim();
  if (!type) throw Object.assign(new Error('Drawing type gerekli.'), { code: 'invalid_drawing_type' });
  const anchors = Array.isArray(input.anchors) ? input.anchors.map((anchor) => {
    if (!isObject(anchor)) return anchor;
    const time = finite(anchor.time ?? anchor.bar ?? anchor.x, null);
    const price = finite(anchor.price ?? anchor.y, null);
    return {
      ...clone(anchor),
      ...(time != null ? { time } : {}),
      ...(price != null ? { price } : {}),
    };
  }) : [];
  const zIndex = finite(input.zIndex, DEFAULT_Z_INDEX);
  const meta = {
    ...(isObject(input.meta) ? clone(input.meta) : {}),
    owner: input.meta?.owner ?? input.owner ?? owner,
    source: input.meta?.source ?? input.source ?? source,
    ...(proposalId || input.meta?.proposalId || input.proposalId ? { proposalId: proposalId ?? input.meta?.proposalId ?? input.proposalId } : {}),
    ...(transactionId || input.meta?.transactionId || input.transactionId ? { transactionId: transactionId ?? input.meta?.transactionId ?? input.transactionId } : {}),
  };
  return {
    ...clone(input),
    id: input.id == null ? undefined : String(input.id),
    type,
    anchors,
    style: normalizeStyle(input.style),
    ...(input.text != null ? { text: normalizeText(input.text) } : {}),
    zIndex: Math.max(-100000, Math.min(100000, zIndex ?? DEFAULT_Z_INDEX)),
    visible: input.visible !== false,
    locked: Boolean(input.locked),
    meta,
  };
}

export function patchDrawingSpec(base, patch = {}) {
  const current = normalizeDrawingSpec(base);
  const next = {
    ...current,
    ...clone(patch),
    style: { ...current.style, ...(isObject(patch.style) ? clone(patch.style) : {}) },
    ...(current.text || patch.text ? { text: { ...(current.text ?? {}), ...(isObject(patch.text) ? clone(patch.text) : {}) } } : {}),
    meta: { ...current.meta, ...(isObject(patch.meta) ? clone(patch.meta) : {}) },
  };
  return normalizeDrawingSpec(next, {
    owner: next.meta?.owner,
    source: next.meta?.source,
    proposalId: next.meta?.proposalId,
    transactionId: next.meta?.transactionId,
  });
}

/** Vela add/update payload'ına app-side metadata sızdırılmaz. */
export function toVelaPayload(spec) {
  const { meta: _meta, owner: _owner, source: _source, proposalId: _proposalId, transactionId: _transactionId, ...payload } = spec;
  return clone(payload);
}

export function drawingErrors(spec) {
  const errors = [];
  if (!spec || typeof spec !== 'object') return ['drawing_required'];
  if (!String(spec.type ?? '').trim()) errors.push('drawing_type_required');
  if (!Array.isArray(spec.anchors)) errors.push('anchors_required');
  if (spec.zIndex != null && !Number.isFinite(Number(spec.zIndex))) errors.push('invalid_z_index');
  if (spec.style?.lineWidth != null && (!Number.isFinite(Number(spec.style.lineWidth)) || Number(spec.style.lineWidth) <= 0)) errors.push('invalid_line_width');
  if (spec.style?.fillOpacity != null && (Number(spec.style.fillOpacity) < 0 || Number(spec.style.fillOpacity) > 1)) errors.push('invalid_fill_opacity');
  if (spec.text?.value != null && String(spec.text.value).length > 200) errors.push('label_too_long');
  return errors;
}

export function ownerOf(drawing) {
  return String(drawing?.meta?.owner ?? drawing?.owner ?? 'user').toLowerCase();
}

export function isAssistantOwned(drawing) {
  return ASSISTANT_OWNERS.has(ownerOf(drawing));
}

/** AI/MCP yalnız kendi veya açıkça onaylanmış assistant nesnesine dokunabilir. */
export function assertDrawingMutationAllowed(drawing, { source = 'manual', proposalId = null } = {}) {
  if (source === 'manual') return true;
  if (!isAssistantOwned(drawing)) {
    throw Object.assign(new Error('Kullanıcı/legacy nesnesi AI veya MCP tarafından değiştirilemez.'), { code: 'forbidden_source' });
  }
  const ownedProposal = drawing?.meta?.proposalId ?? drawing?.proposalId ?? null;
  // Legacy AI nesneleri de kullanıcı nesnesi kadar güvenilmezdir. Mutating AI/MCP
  // işlemi ancak bu nesnenin üretildiği proposal'ı taşıyorsa dokunabilir.
  if (!proposalId || !ownedProposal || ownedProposal !== proposalId) {
    throw Object.assign(new Error("Nesne farklı bir proposal'a veya onaylanmamış bir kayda ait; AI/MCP değiştiremez."), { code: 'proposal_mismatch' });
  }
  return true;
}

export function drawingIds(drawings = []) {
  return new Set((Array.isArray(drawings) ? drawings : [])
    .map((drawing) => String(typeof drawing === 'string' ? drawing : drawing?.id ?? ''))
    .filter(Boolean));
}

export function newDrawingIds(before = [], after = []) {
  const previous = drawingIds(before);
  return [...drawingIds(after)].filter((id) => !previous.has(id));
}

export function captureDrawingState(drawings = [], owned = {}) {
  return {
    drawings: clone(drawings),
    owned: clone(owned),
  };
}
