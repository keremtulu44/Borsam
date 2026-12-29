// Saf stil resolver ve object-tree yardımcıları. DOM/Vela state'i bu modülde yoktur.
import {
  normalizeDrawingSpec,
  normalizeColor,
  normalizeStyle,
  normalizeText,
  ownerOf,
  patchDrawingSpec,
} from './drawing-model.js';
import { toolIconPath, toolLabel } from './drawing-icons.js';

export const STYLE_PRESETS = Object.freeze({
  destek: { lineColor: '#22c55e', fillColor: '#22c55e', fillOpacity: 0.18, lineWidth: 1.5, lineStyle: 'solid' },
  direnc: { lineColor: '#f43f5e', fillColor: '#f43f5e', fillOpacity: 0.18, lineWidth: 1.5, lineStyle: 'solid' },
  trend: { lineColor: '#38bdf8', fillOpacity: 0, lineWidth: 2, lineStyle: 'solid' },
  senaryo: { lineColor: '#eab308', fillColor: '#eab308', fillOpacity: 0.12, lineWidth: 2, lineStyle: 'dashed' },
});

export const DEFAULT_STYLE_CAPABILITIES = Object.freeze({
  lineColor: true,
  lineWidth: true,
  lineStyle: true,
  fillColor: true,
  fillOpacity: true,
  text: true,
  textColor: true,
  textSize: true,
  textStyle: true,
  textAlign: true,
  fontFamily: false,
  zIndex: true,
  visible: true,
  locked: true,
  showOn: true,
  drawingDepth: true,
  groups: true,
  templates: true,
});

const FIELD_MAP = {
  color: 'lineColor',
  width: 'lineWidth',
  opacity: 'fillOpacity',
  label: 'text.value',
  font: 'text.fontFamily',
  textColor: 'text.color',
  size: 'text.size',
  textSize: 'text.size',
  bold: 'text.bold',
  italic: 'text.italic',
  hAlign: 'text.hAlign',
  vAlign: 'text.vAlign',
  place: 'text.place',
  side: 'text.side',
};

const TEXT_ENUMS = {
  size: ['tiny', 'small', 'normal', 'large', 'huge', 'auto'],
  hAlign: ['left', 'center', 'right'],
  vAlign: ['top', 'center', 'bottom'],
  place: ['start', 'middle', 'end'],
  side: ['above', 'below'],
};

function supported(capabilities, field) {
  return capabilities?.[field] !== false;
}

function invalid(errors, code, field) {
  errors.push({ code, field });
}

function validColor(value) {
  return value != null && value !== '' && normalizeColor(value, null) != null;
}

function validNumber(value, min, max) {
  if (value == null || typeof value === 'boolean' || typeof value === 'object'
    || (typeof value === 'string' && !value.trim())) return false;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max;
}

/**
 * UI patch'ini Vela capability'lerine göre normalize eder; desteklenmeyen veya
 * geçersiz alanları raporlar. Geometri, props ve meta patch'e asla girmez.
 */
export function resolveStyle(base = {}, patch = {}, capabilities = DEFAULT_STYLE_CAPABILITIES) {
  const caps = { ...DEFAULT_STYLE_CAPABILITIES, ...(capabilities ?? {}) };
  const source = patch && typeof patch === 'object' ? patch : {};
  const stylePatch = {};
  const textPatch = {};
  const topPatch = {};
  const unsupported = [];
  const errors = [];
  const warnings = [];
  const entries = [];
  for (const [rawKey, rawValue] of Object.entries(source)) {
    if (rawKey === 'style' && rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
      for (const [nestedKey, nestedValue] of Object.entries(rawValue)) entries.push([nestedKey, nestedValue]);
    } else if (rawKey === 'text' && rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
      for (const [nestedKey, nestedValue] of Object.entries(rawValue)) entries.push([`text.${nestedKey}`, nestedValue]);
    } else entries.push([rawKey, rawValue]);
  }
  for (const [rawKey, rawValue] of entries) {
    const key = FIELD_MAP[rawKey] ?? rawKey;
    if (key.startsWith('text.')) {
      const field = key.slice(5);
      const capability = field === 'fontFamily' ? 'fontFamily'
        : field === 'color' ? 'textColor'
          : field === 'size' ? 'textSize'
            : ['bold', 'italic'].includes(field) ? 'textStyle'
              : ['hAlign', 'vAlign', 'place', 'side'].includes(field) ? 'textAlign' : 'text';
      if (!supported(caps, capability)) unsupported.push(rawKey);
      else if (field === 'fontFamily') {
        // Vela 0.11.5 DrawingText'te per-label fontFamily yoktur. Bu alan
        // capability false olduğunda yukarıda reddedilir; asla uydurulmaz.
        unsupported.push(rawKey);
      } else if (field === 'value') {
        if (typeof rawValue !== 'string' && typeof rawValue !== 'number') invalid(errors, 'invalid_label', rawKey);
        else if (!String(rawValue).length) invalid(errors, 'empty_label', rawKey);
        else if (String(rawValue).length > 200) invalid(errors, 'label_too_long', rawKey);
        else textPatch.value = String(rawValue);
      } else if (field === 'color') {
        if (!validColor(rawValue)) invalid(errors, 'invalid_color', rawKey);
        else textPatch.color = rawValue;
      } else if (field === 'bold' || field === 'italic') {
        if (typeof rawValue !== 'boolean') invalid(errors, 'invalid_boolean', rawKey);
        else textPatch[field] = rawValue;
      } else if (Object.hasOwn(TEXT_ENUMS, field)) {
        if (!TEXT_ENUMS[field].includes(rawValue)) invalid(errors, 'invalid_text_value', rawKey);
        else textPatch[field] = rawValue;
      } else {
        // DrawingText'in bilinen ama bu resolver'ın desteklemediği alanları
        // sessizce yazmak yerine açıkça raporlanır.
        unsupported.push(rawKey);
      }
      continue;
    }
    if (['lineColor', 'fillColor'].includes(key)) {
      if (!supported(caps, key)) unsupported.push(rawKey);
      else if (!validColor(rawValue)) invalid(errors, 'invalid_color', rawKey);
      else stylePatch[key] = rawValue;
      continue;
    }
    if (key === 'lineWidth') {
      if (!supported(caps, key)) unsupported.push(rawKey);
      else if (!validNumber(rawValue, 0.5, 20)) invalid(errors, 'invalid_line_width', rawKey);
      else stylePatch[key] = Number(rawValue);
      continue;
    }
    if (key === 'fillOpacity') {
      if (!supported(caps, key)) unsupported.push(rawKey);
      else if (!validNumber(rawValue, 0, 1)) invalid(errors, 'invalid_fill_opacity', rawKey);
      else stylePatch[key] = Number(rawValue);
      continue;
    }
    if (key === 'lineStyle') {
      if (!supported(caps, key)) unsupported.push(rawKey);
      else if (!['solid', 'dashed', 'dotted'].includes(rawValue)) invalid(errors, 'invalid_line_style', rawKey);
      else stylePatch[key] = rawValue;
      continue;
    }
    if (['zIndex', 'visible', 'locked', 'showOn'].includes(key)) {
      if (!supported(caps, key)) unsupported.push(rawKey);
      else if (key === 'zIndex' && !validNumber(rawValue, -100000, 100000)) invalid(errors, 'invalid_z_index', rawKey);
      else if (['visible', 'locked'].includes(key) && typeof rawValue !== 'boolean') invalid(errors, 'invalid_boolean', rawKey);
      else if (key === 'showOn' && (!Array.isArray(rawValue) || rawValue.some((item) => typeof item !== 'string' || !item))) invalid(errors, 'invalid_show_on', rawKey);
      else {
        topPatch[key] = key === 'zIndex' ? Number(rawValue) : rawValue;
        // drawingDepth yoksa z-order yalnız drawing'ler arasında çalışır;
        // mum/indikatör stack'ine girdiği iddia edilmez.
        if (key === 'zIndex' && caps.drawingDepth === false) warnings.push('zIndex drawing-only');
      }
      continue;
    }
    unsupported.push(rawKey);
  }
  const style = normalizeStyle({ ...(base?.style ?? {}), ...stylePatch });
  const text = base?.text || Object.keys(textPatch).length
    ? normalizeText({ ...(base?.text ?? {}), ...textPatch })
    : base?.text;
  return {
    style,
    ...(text !== undefined ? { text } : {}),
    ...topPatch,
    unsupported: [...new Set(unsupported)],
    errors,
    warnings: [...new Set(warnings)],
  };
}

export function applyStylePatch(drawing, patch = {}, capabilities = DEFAULT_STYLE_CAPABILITIES) {
  const resolved = resolveStyle(drawing, patch, capabilities);
  const nextPatch = {
    style: resolved.style,
    ...(resolved.text !== undefined ? { text: resolved.text } : {}),
    ...Object.fromEntries(['zIndex', 'visible', 'locked', 'showOn'].filter((key) => resolved[key] !== undefined).map((key) => [key, resolved[key]])),
  };
  return {
    drawing: patchDrawingSpec(drawing, nextPatch),
    unsupported: resolved.unsupported,
    errors: resolved.errors,
    warnings: resolved.warnings,
  };
}

export function presetStyle(name) {
  return clonePreset(STYLE_PRESETS[String(name ?? '').toLowerCase()] ?? STYLE_PRESETS.trend);
}

function clonePreset(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Object-tree satırları; sahiplik ve grup metni renk tek başına anlam taşımaz. */
export function objectTreeRows(drawings = [], groups = []) {
  const groupList = Array.isArray(groups) ? groups : [];
  return (Array.isArray(drawings) ? drawings : []).map((drawing, index) => {
    const owner = ownerOf(drawing);
    const id = String(drawing?.id ?? `drawing_${index}`);
    const group = groupList.find((item) => Array.isArray(item?.ids) && item.ids.map(String).includes(id));
    const ownerLabel = owner === 'user' ? 'Kullanıcı'
      : owner === 'mcp' ? 'MCP'
        : ['ai', 'assistant', 'agent'].includes(owner) ? 'AI'
          : owner === 'preview' ? 'Önizleme' : 'Kullanıcı';
    const type = drawing?.type ?? drawing?.kind ?? 'unknown';
    return {
      id,
      type,
      typeLabel: toolLabel(type),
      icon: toolIconPath(type),
      label: drawing?.text?.value || drawing?.label || toolLabel(type),
      color: normalizeColor(drawing?.style?.lineColor ?? drawing?.style?.fillColor ?? null, null) ?? null,
      owner,
      ownerLabel,
      visible: drawing?.visible !== false,
      locked: Boolean(drawing?.locked),
      zIndex: Number.isFinite(Number(drawing?.zIndex)) ? Number(drawing.zIndex) : 0,
      proposalId: drawing?.meta?.proposalId ?? null,
      groupId: group?.id ?? null,
      groupName: group?.name ?? null,
    };
  }).sort((a, b) => b.zIndex - a.zIndex || a.label.localeCompare(b.label, 'tr'));
}

export function normalizeDrawingForPreview(drawing) {
  const spec = normalizeDrawingSpec(drawing);
  return { ...spec, visible: true, locked: false, preview: true };
}
