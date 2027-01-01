// Ham Dashboard v2.3.7'nin saf JavaScript tanı adaptasyonu.
// Pine'ın dashboard, label ve input kısımları bu dosyada yoktur. Buradaki amaç;
// 10 kanıt, dört karar ailesi, veri kalitesi ve quorum kararını bağımsız olarak
// hesaplayıp metin özetine dönüştürmektir.
//
// Borsam'ın mevcut signed-components-v2.1 sayısal skoruna BAĞLANMAZ. Pine'ın
// -100..+100 `familyDecisionScore` ve 0..100 `decisionQuality` değerleri olduğu
// gibi raporlanır; belirsiz oranlarla yeni bir 0–100 skoru türetilmez.
// Girişteki mumlar eskiden yeniye sıralıdır. Pine/UI parity'si iddiası yoktur.
import { cleanTail } from './analysis.js';

export const HAM_SCORING_MODEL = 'ham-dashboard-v2.3.7-js';

export const HAM_SYSTEM_STATE = Object.freeze({
  DATA_WAIT: 0,
  STRONG_UP: 1,
  HEALTHY_UP: 2,
  DEVELOPING_UP: 3,
  REACTION_UP: 4,
  WEAKENING_UP: 5,
  NEUTRAL: 6,
  CONFLICT: 7,
  PRESSURE_UP: 8,
  SYNTHETIC_BLOCK: 9,
  STRONG_DOWN: -1,
  HEALTHY_DOWN: -2,
  DEVELOPING_DOWN: -3,
  REACTION_DOWN: -4,
  WEAKENING_DOWN: -5,
  PRESSURE_DOWN: -8,
});

const REASON = Object.freeze({
  CONFIRMED: 0, DATA_WAIT: 1, NET_MOVE_LOW: 2, CONSISTENCY_LOW: 3,
  SLOPE_LOW: 4, RECENT_CONFLICT: 5, SPIKE_PENDING: 6,
  DIRECTION_HELD: 7, MIXED: 8, DIRECTION_LOST: 9,
});
const VOLUME = Object.freeze({ WAITING: -1, MISSING: 0, LIMITED: 1, ADEQUATE: 2 });
const STATE_TEXT = Object.freeze({
  [HAM_SYSTEM_STATE.STRONG_UP]: 'GÜÇLÜ YUKARI MOMENTUM',
  [HAM_SYSTEM_STATE.HEALTHY_UP]: 'SAĞLIKLI YUKARI MOMENTUM',
  [HAM_SYSTEM_STATE.DEVELOPING_UP]: 'YUKARI MOMENTUM GELİŞİYOR',
  [HAM_SYSTEM_STATE.REACTION_UP]: 'KISA VADELİ YUKARI TEPKİ',
  [HAM_SYSTEM_STATE.WEAKENING_UP]: 'YUKARI MOMENTUM ZAYIFLIYOR',
  [HAM_SYSTEM_STATE.PRESSURE_UP]: 'YUKARI BASKI — TEYİT YETERSİZ',
  [HAM_SYSTEM_STATE.SYNTHETIC_BLOCK]: 'SENTETİK GRAFİK — MOTOR KAPALI',
  [HAM_SYSTEM_STATE.STRONG_DOWN]: 'GÜÇLÜ AŞAĞI MOMENTUM',
  [HAM_SYSTEM_STATE.HEALTHY_DOWN]: 'SAĞLIKLI AŞAĞI MOMENTUM',
  [HAM_SYSTEM_STATE.DEVELOPING_DOWN]: 'AŞAĞI MOMENTUM GELİŞİYOR',
  [HAM_SYSTEM_STATE.REACTION_DOWN]: 'KISA VADELİ AŞAĞI TEPKİ',
  [HAM_SYSTEM_STATE.WEAKENING_DOWN]: 'AŞAĞI MOMENTUM ZAYIFLIYOR',
  [HAM_SYSTEM_STATE.PRESSURE_DOWN]: 'AŞAĞI BASKI — TEYİT YETERSİZ',
  [HAM_SYSTEM_STATE.CONFLICT]: 'ÇELİŞKİ — TEYİT BEKLE',
  [HAM_SYSTEM_STATE.NEUTRAL]: 'NÖTR / SIKIŞMA',
  [HAM_SYSTEM_STATE.DATA_WAIT]: 'VERİ BEKLENİYOR',
});

const DEFAULTS = Object.freeze({
  trendLookback: 5,
  recentLookback: 3,
  minimumConsistency: 60,
  stepDeadZonePercent: 35,
  hysteresisHoldPercent: 65,
  useSpikeFilter: true,
  spikeDominance: 70,
  dynamicThresholdLength: 20,
  dynamicStepCapMultiplier: 3,
  contextFastEmaLength: 8,
  contextSlowEmaLength: 21,
  contextSlopeLength: 5,
  weakEvidenceThreshold: 0.15,
  mediumEvidenceThreshold: 0.35,
  strongEvidenceThreshold: 0.60,
  pendingEvidenceWeight: 0.40,
  limitedVolumeEvidenceWeight: 0.50,
  minimumFamilyCoverage: 75,
  familyWeakThreshold: 15,
  familyHealthyThreshold: 35,
  familyStrongThreshold: 60,
  pressureDecisionScore: 15,
  developingDecisionScore: 20,
  healthyDecisionScore: 45,
  strongDecisionScore: 65,
  weakeningScoreDrop: 15,
  volumeQualityLength: 50,
  minimumVolumeCoverage: 85,
  minimumCalculableVolumeCoverage: 25,
  minimumVolumeVariation: 20,
  minimumMeaningfulVolumeChange: 1,
  cmfLength: 20,
  cmfMinimumMove: 0.020,
  obvDynamicMultiplier: 0.35,
  cciLength: 20,
  cciMinimumMove: 10,
  rsiLength: 14,
  rsiMinimumMove: 1,
  macdFastLength: 12,
  macdSlowLength: 26,
  macdSignalLength: 9,
  macdDynamicMultiplier: 0.35,
  macdDisplayedValue: 'MACD',
  momentumLength: 10,
  momentumDynamicMultiplier: 0.35,
  atrLength: 14,
  stochasticLength: 14,
  stochasticKSmoothing: 3,
  stochasticDSmoothing: 3,
  stochasticDisplayedValue: '%K',
  stochasticMinimumMove: 3,
  stochRsiRsiLength: 14,
  stochRsiLength: 14,
  stochRsiKSmoothing: 3,
  stochRsiDSmoothing: 3,
  stochRsiDisplayedValue: '%K',
  stochRsiMinimumMove: 3,
  smiLength: 14,
  smiFirstSmoothing: 3,
  smiSecondSmoothing: 3,
  smiSignalLength: 3,
  smiDisplayedValue: 'Ana SMI',
  smiMinimumMove: 3,
  obvDynamicMultiplierCumulative: 0.35,
});

const isNum = (value) => value != null && value !== '' && Number.isFinite(Number(value));
const num = (value) => (isNum(value) ? Number(value) : null);
const nz = (value, fallback = 0) => (isNum(value) ? Number(value) : fallback);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const sign = (value) => (value > 0 ? 1 : value < 0 ? -1 : 0);
const round = (value, digits = 2) => (isNum(value) ? Number(Number(value).toFixed(digits)) : null);
const at = (array, index) => (index >= 0 && index < array.length ? array[index] : null);
const int = (value, fallback, min = 1, max = 1000) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
};
const float = (value, fallback, min = -Infinity, max = Infinity) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
};
const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

function configFrom(options = {}) {
  const cfg = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    if (options[key] === undefined) continue;
    if (typeof DEFAULTS[key] === 'boolean') cfg[key] = bool(options[key], DEFAULTS[key]);
    else if (typeof DEFAULTS[key] === 'string') cfg[key] = String(options[key]);
    else if (Number.isInteger(DEFAULTS[key])) cfg[key] = int(options[key], DEFAULTS[key]);
    else cfg[key] = float(options[key], DEFAULTS[key]);
  }
  cfg.trendLookback = int(cfg.trendLookback, 5, 3, 20);
  cfg.recentLookback = int(cfg.recentLookback, 3, 1, 10);
  cfg.contextFastEmaLength = int(cfg.contextFastEmaLength, 8, 2, 100);
  cfg.contextSlowEmaLength = int(cfg.contextSlowEmaLength, 21, 3, 200);
  cfg.macdFastLength = int(cfg.macdFastLength, 12, 1, 200);
  cfg.macdSlowLength = int(cfg.macdSlowLength, 26, 2, 400);
  cfg.volumeQualityLength = int(cfg.volumeQualityLength, 50, 10, 300);
  cfg.minimumVolumeCoverage = float(cfg.minimumVolumeCoverage, 85, 10, 100);
  cfg.minimumCalculableVolumeCoverage = Math.min(
    float(cfg.minimumCalculableVolumeCoverage, 25, 5, 100), cfg.minimumVolumeCoverage,
  );
  cfg.minimumVolumeVariation = float(cfg.minimumVolumeVariation, 20, 0, 100);
  cfg.minimumMeaningfulVolumeChange = float(cfg.minimumMeaningfulVolumeChange, 1, 0, 25);
  cfg.minimumFamilyCoverage = float(cfg.minimumFamilyCoverage, 75, 25, 100);
  cfg.weakEvidenceThreshold = clamp(float(cfg.weakEvidenceThreshold, 0.15, 0.05, 0.85), 0.05, 0.85);
  cfg.mediumEvidenceThreshold = clamp(
    Math.max(float(cfg.mediumEvidenceThreshold, 0.35, 0.20, 0.70), cfg.weakEvidenceThreshold + 0.05),
    cfg.weakEvidenceThreshold + 0.05, 0.90,
  );
  cfg.strongEvidenceThreshold = clamp(
    Math.max(float(cfg.strongEvidenceThreshold, 0.60, 0.45, 0.95), cfg.mediumEvidenceThreshold + 0.05),
    cfg.mediumEvidenceThreshold + 0.05, 0.95,
  );
  cfg.pressureDecisionScore = clamp(float(cfg.pressureDecisionScore, 15, 5, 75), 5, 75);
  cfg.developingDecisionScore = clamp(
    Math.max(float(cfg.developingDecisionScore, 20, 10, 50), cfg.pressureDecisionScore + 5),
    cfg.pressureDecisionScore + 5, 80,
  );
  cfg.healthyDecisionScore = clamp(
    Math.max(float(cfg.healthyDecisionScore, 45, 25, 75), cfg.developingDecisionScore + 5),
    cfg.developingDecisionScore + 5, 85,
  );
  cfg.strongDecisionScore = clamp(
    Math.max(float(cfg.strongDecisionScore, 65, 40, 90), cfg.healthyDecisionScore + 5),
    cfg.healthyDecisionScore + 5, 90,
  );
  cfg.familyWeakThreshold = clamp(float(cfg.familyWeakThreshold, 15, 5, 75), 5, 75);
  cfg.familyHealthyThreshold = clamp(
    Math.max(float(cfg.familyHealthyThreshold, 35, 15, 70), cfg.familyWeakThreshold + 5),
    cfg.familyWeakThreshold + 5, 85,
  );
  cfg.familyStrongThreshold = clamp(
    Math.max(float(cfg.familyStrongThreshold, 60, 30, 90), cfg.familyHealthyThreshold + 5),
    cfg.familyHealthyThreshold + 5, 95,
  );
  return cfg;
}

// Pine ta.sma benzeri, tam pencere gerektiğinde null üreten seri.
function smaSeries(values, length) {
  const n = Math.max(1, int(length, 1));
  const out = new Array(values.length).fill(null);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i++) {
    const value = num(values[i]);
    if (value == null) valid += 1;
    else sum += value;
    if (i >= n) {
      const old = num(values[i - n]);
      if (old == null) valid -= 1;
      else sum -= old;
    }
    if (i >= n - 1 && valid === 0) out[i] = sum / n;
  }
  return out;
}

// Pine ta.ema benzeri; ilk geçerli değerden başlayarak alpha=2/(n+1) kullanır.
function emaSeries(values, length) {
  const n = Math.max(1, int(length, 1));
  const alpha = 2 / (n + 1);
  const out = new Array(values.length).fill(null);
  let average = null;
  for (let i = 0; i < values.length; i++) {
    const value = num(values[i]);
    if (value == null) continue;
    average = average == null ? value : alpha * value + (1 - alpha) * average;
    out[i] = average;
  }
  return out;
}

function rsiSeries(values, length) {
  const n = Math.max(1, int(length, 1));
  const out = new Array(values.length).fill(null);
  if (values.length <= n || values.some((value) => num(value) == null)) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) gain += change;
    else loss -= change;
  }
  gain /= n;
  loss /= n;
  const value = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = value();
  for (let i = n + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    gain = (gain * (n - 1) + Math.max(change, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-change, 0)) / n;
    out[i] = value();
  }
  return out;
}

function atrSeries(bars, length) {
  const n = Math.max(1, int(length, 1));
  const out = new Array(bars.length).fill(null);
  if (!bars.length) return out;
  const tr = bars.map((bar, i) => {
    if (i === 0) return Math.max(0, bar.high - bar.low);
    const previous = bars[i - 1].close;
    return Math.max(bar.high - bar.low, Math.abs(bar.high - previous), Math.abs(bar.low - previous));
  });
  let average = null;
  for (let i = 0; i < tr.length; i++) {
    average = average == null ? tr[i] : (average * (n - 1) + tr[i]) / n;
    out[i] = average;
  }
  return out;
}

function macdSeries(closes, cfg) {
  const fast = emaSeries(closes, cfg.macdFastLength);
  const slow = emaSeries(closes, cfg.macdSlowLength);
  const line = closes.map((_, i) => (num(fast[i]) == null || num(slow[i]) == null ? null : fast[i] - slow[i]));
  const signal = emaSeries(line, cfg.macdSignalLength);
  const histogram = line.map((value, i) => (num(value) == null || num(signal[i]) == null ? null : value - signal[i]));
  return { line, signal, histogram };
}

function cciSeries(bars, length) {
  const n = Math.max(1, int(length, 1));
  const typical = bars.map((bar) => (bar.high + bar.low + bar.close) / 3);
  const average = smaSeries(typical, n);
  const out = new Array(bars.length).fill(null);
  for (let i = n - 1; i < bars.length; i++) {
    if (num(average[i]) == null) continue;
    let deviation = 0;
    for (let j = i - n + 1; j <= i; j++) deviation += Math.abs(typical[j] - average[i]);
    deviation /= n;
    out[i] = deviation === 0 ? null : (typical[i] - average[i]) / (0.015 * deviation);
  }
  return out;
}

function rollingExtreme(values, length, mode) {
  const n = Math.max(1, int(length, 1));
  const out = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    const window = values.slice(i - n + 1, i + 1);
    if (window.some((value) => num(value) == null)) continue;
    out[i] = mode === 'high' ? Math.max(...window) : Math.min(...window);
  }
  return out;
}

function stochasticSeries(bars, cfg, rsiValues = null) {
  const n = Math.max(1, int(cfg.stochasticLength, 14));
  const source = rsiValues ?? bars.map((bar) => bar.close);
  const highs = rsiValues ? rollingExtreme(source, n, 'high') : rollingExtreme(bars.map((bar) => bar.high), n, 'high');
  const lows = rsiValues ? rollingExtreme(source, n, 'low') : rollingExtreme(bars.map((bar) => bar.low), n, 'low');
  const raw = source.map((value, i) => {
    if (num(value) == null || num(highs[i]) == null || num(lows[i]) == null || highs[i] === lows[i]) return null;
    return 100 * (value - lows[i]) / (highs[i] - lows[i]);
  });
  const k = smaSeries(raw, rsiValues ? cfg.stochRsiKSmoothing : cfg.stochasticKSmoothing);
  const d = smaSeries(k, rsiValues ? cfg.stochRsiDSmoothing : cfg.stochasticDSmoothing);
  return { raw, k, d };
}

function smiSeries(bars, cfg) {
  const n = Math.max(1, int(cfg.smiLength, 14));
  const highest = rollingExtreme(bars.map((bar) => bar.high), n, 'high');
  const lowest = rollingExtreme(bars.map((bar) => bar.low), n, 'low');
  const distance = bars.map((bar, i) => (num(highest[i]) == null || num(lowest[i]) == null ? null : bar.close - (highest[i] + lowest[i]) / 2));
  const range = bars.map((bar, i) => (num(highest[i]) == null || num(lowest[i]) == null ? null : highest[i] - lowest[i]));
  const numeratorFirst = emaSeries(distance, cfg.smiFirstSmoothing);
  const numeratorSecond = emaSeries(numeratorFirst, cfg.smiSecondSmoothing);
  const rangeFirst = emaSeries(range, cfg.smiFirstSmoothing);
  const rangeSecond = emaSeries(rangeFirst, cfg.smiSecondSmoothing);
  const main = bars.map((_, i) => (num(numeratorSecond[i]) == null || num(rangeSecond[i]) == null || rangeSecond[i] === 0 ? null : 100 * numeratorSecond[i] / (rangeSecond[i] / 2)));
  const signal = emaSeries(main, cfg.smiSignalLength);
  return { main, signal };
}

function dynamicThreshold(values, lookback, averageLength, multiplier, capMultiplier, cumulative = false) {
  const absoluteStep = values.map((value, i) => (i === 0 || num(value) == null || num(values[i - 1]) == null ? null : Math.abs(value - values[i - 1])));
  const rawAverage = emaSeries(absoluteStep, averageLength);
  const capped = absoluteStep.map((value, i) => {
    if (num(value) == null) return null;
    const previous = num(at(rawAverage, i - 1));
    const current = num(rawAverage[i]);
    const base = previous != null && previous > 0 ? previous : current;
    return base != null && base > 0 ? Math.min(value, base * capMultiplier) : value;
  });
  const robustAverage = emaSeries(capped, averageLength);
  const sourceScale = emaSeries(values.map((value) => (num(value) == null ? null : Math.abs(value))), averageLength);
  return robustAverage.map((value, i) => {
    if (num(value) == null || num(sourceScale[i]) == null) return null;
    const floor = cumulative ? 0.0000000001 : sourceScale[i] * 0.000001;
    return Math.max(value * lookback * multiplier, floor);
  });
}

// Pine f_calculate_trend'in durum makinesi; kaynak dizisi ve bar indeksi verilir.
function calculateTrend(source, index, cfg, movementThreshold, previousDirection) {
  const lookback = cfg.trendLookback;
  const empty = { direction: 0, pending: 0, reason: REASON.DATA_WAIT, consistency: null };
  const threshold = num(movementThreshold);
  if (threshold == null) return empty;
  for (let i = 0; i <= lookback; i++) if (num(at(source, index - i)) == null) return empty;

  const fullThreshold = Math.max(Math.abs(threshold), 0.0000000001);
  const holdThreshold = fullThreshold * cfg.hysteresisHoldPercent / 100;
  const stepDeadZone = fullThreshold / lookback * cfg.stepDeadZonePercent / 100;
  let upCount = 0;
  let downCount = 0;
  let totalAbsoluteMove = 0;
  let maximumStep = 0;
  let maximumStepDirection = 0;
  for (let i = 0; i < lookback; i++) {
    const step = source[index - i] - source[index - i - 1];
    const absoluteStep = Math.abs(step);
    totalAbsoluteMove += absoluteStep;
    if (absoluteStep > maximumStep) {
      maximumStep = absoluteStep;
      maximumStepDirection = sign(step);
    }
    if (step > stepDeadZone) upCount += 1;
    else if (step < -stepDeadZone) downCount += 1;
  }

  const netMove = source[index] - source[index - lookback];
  const sampleCount = lookback + 1;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let j = 0; j <= lookback; j++) {
    const x = j;
    const y = source[index - lookback + j];
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const denominator = sampleCount * sumXX - sumX * sumX;
  const slope = denominator !== 0 ? (sampleCount * sumXY - sumX * sumY) / denominator : 0;
  const requiredDirectionalBars = Math.ceil(lookback * cfg.minimumConsistency / 100);
  const holdRequiredDirectionalBars = Math.max(1, requiredDirectionalBars - 1);
  const effectiveRecentBars = Math.min(cfg.recentLookback, lookback);
  const recentNetMove = source[index] - source[index - effectiveRecentBars];
  const recentConflictTolerance = fullThreshold * effectiveRecentBars / lookback * 0.50;
  const recentConflictsWithRise = recentNetMove < -recentConflictTolerance;
  const recentConflictsWithFall = recentNetMove > recentConflictTolerance;
  const minimumSlope = fullThreshold / lookback * 0.20;
  const holdMinimumSlope = minimumSlope * cfg.hysteresisHoldPercent / 100;
  const dominantSingleStep = totalAbsoluteMove > 0 && maximumStep / totalAbsoluteMove >= cfg.spikeDominance / 100;
  const strongerSupportRequirement = Math.min(lookback, requiredDirectionalBars + 1);
  const upwardSpikePending = cfg.useSpikeFilter && dominantSingleStep && maximumStepDirection === 1
    && netMove > fullThreshold && !recentConflictsWithRise && upCount < strongerSupportRequirement;
  const downwardSpikePending = cfg.useSpikeFilter && dominantSingleStep && maximumStepDirection === -1
    && netMove < -fullThreshold && !recentConflictsWithFall && downCount < strongerSupportRequirement;
  const risingStructure = upCount >= requiredDirectionalBars && upCount > downCount
    && slope > minimumSlope && !recentConflictsWithRise;
  const fallingStructure = downCount >= requiredDirectionalBars && downCount > upCount
    && slope < -minimumSlope && !recentConflictsWithFall;
  const risingStrongBeforeSpike = netMove > fullThreshold && risingStructure;
  const fallingStrongBeforeSpike = netMove < -fullThreshold && fallingStructure;
  const pendingDirection = upwardSpikePending ? 1 : downwardSpikePending ? -1 : 0;
  const risingStrong = risingStrongBeforeSpike && !upwardSpikePending;
  const fallingStrong = fallingStrongBeforeSpike && !downwardSpikePending;
  const risingHold = netMove > holdThreshold && upCount >= holdRequiredDirectionalBars
    && upCount >= downCount && slope > holdMinimumSlope && !recentConflictsWithRise;
  const fallingHold = netMove < -holdThreshold && downCount >= holdRequiredDirectionalBars
    && downCount >= upCount && slope < -holdMinimumSlope && !recentConflictsWithFall;

  let direction = 0;
  let reason = REASON.MIXED;
  if (previousDirection === 1) {
    if (fallingStrong) { direction = -1; reason = REASON.CONFIRMED; }
    else if (risingStrong) { direction = 1; reason = REASON.CONFIRMED; }
    else if (pendingDirection === -1) reason = REASON.SPIKE_PENDING;
    else if (pendingDirection === 1) { direction = 1; reason = REASON.SPIKE_PENDING; }
    else if (risingHold) { direction = 1; reason = REASON.DIRECTION_HELD; }
    else reason = REASON.DIRECTION_LOST;
  } else if (previousDirection === -1) {
    if (risingStrong) { direction = 1; reason = REASON.CONFIRMED; }
    else if (fallingStrong) { direction = -1; reason = REASON.CONFIRMED; }
    else if (pendingDirection === 1) reason = REASON.SPIKE_PENDING;
    else if (pendingDirection === -1) { direction = -1; reason = REASON.SPIKE_PENDING; }
    else if (fallingHold) { direction = -1; reason = REASON.DIRECTION_HELD; }
    else reason = REASON.DIRECTION_LOST;
  } else if (risingStrong) { direction = 1; reason = REASON.CONFIRMED; }
  else if (fallingStrong) { direction = -1; reason = REASON.CONFIRMED; }

  if (direction === 0) {
    if (pendingDirection !== 0) reason = REASON.SPIKE_PENDING;
    else if ((netMove > 0 && recentConflictsWithRise) || (netMove < 0 && recentConflictsWithFall)) reason = REASON.RECENT_CONFLICT;
    else if (Math.abs(netMove) <= fullThreshold) reason = REASON.NET_MOVE_LOW;
    else if (netMove > 0 && (upCount < requiredDirectionalBars || upCount <= downCount)) reason = REASON.CONSISTENCY_LOW;
    else if (netMove < 0 && (downCount < requiredDirectionalBars || downCount <= upCount)) reason = REASON.CONSISTENCY_LOW;
    else if (netMove > 0 && slope <= minimumSlope) reason = REASON.SLOPE_LOW;
    else if (netMove < 0 && slope >= -minimumSlope) reason = REASON.SLOPE_LOW;
    else if (previousDirection !== 0) reason = REASON.DIRECTION_LOST;
    else reason = REASON.MIXED;
  }

  const consistencyDirection = direction !== 0 ? direction : pendingDirection;
  const consistencyCount = consistencyDirection > 0 ? upCount : consistencyDirection < 0 ? downCount : Math.max(upCount, downCount);
  return { direction, pending: pendingDirection, reason, consistency: consistencyCount / lookback * 100 };
}

function volumeQualityAt(volumes, index, cfg) {
  const n = cfg.volumeQualityLength;
  const window = index >= n - 1 ? volumes.slice(index - n + 1, index + 1) : [];
  const coverage = window.length === n ? window.filter((volume) => isNum(volume) && Number(volume) > 0).length / n * 100 : null;
  let validPairs = 0;
  let meaningful = 0;
  if (window.length === n) {
    for (let i = 1; i < window.length; i++) {
      const current = window[i];
      const previous = window[i - 1];
      if (!isNum(current) || !isNum(previous) || Number(current) <= 0 || Number(previous) <= 0) continue;
      validPairs += 1;
      const change = Math.abs(Number(current) - Number(previous)) / Number(previous) * 100;
      if (change >= cfg.minimumMeaningfulVolumeChange) meaningful += 1;
    }
  }
  const variation = validPairs > 0 ? meaningful / validPairs * 100 : null;
  let quality = VOLUME.WAITING;
  if (coverage != null) {
    if (coverage <= 0) quality = VOLUME.MISSING;
    else if (variation == null) quality = VOLUME.LIMITED;
    else quality = coverage >= cfg.minimumVolumeCoverage && variation >= cfg.minimumVolumeVariation ? VOLUME.ADEQUATE : VOLUME.LIMITED;
  }
  const calculable = quality >= VOLUME.LIMITED && coverage != null && coverage >= cfg.minimumCalculableVolumeCoverage;
  const reliable = quality === VOLUME.ADEQUATE;
  const coverageTrust = coverage == null ? 0 : clamp(coverage / Math.max(cfg.minimumVolumeCoverage, 0.000001), 0, 1);
  const variationTrust = cfg.minimumVolumeVariation <= 0 ? 1 : variation == null ? 0 : clamp(variation / cfg.minimumVolumeVariation, 0, 1);
  const limitedTrust = Math.min(coverageTrust, variationTrust) * cfg.limitedVolumeEvidenceWeight;
  const trust = reliable ? 1 : calculable ? limitedTrust : 0;
  return {
    quality, qualityCode: quality, coverage, variation, validPairs, meaningful,
    calculable, reliable, trust, coverageTrust, variationTrust,
    status: quality === VOLUME.WAITING ? 'waiting' : quality === VOLUME.MISSING ? 'missing' : quality === VOLUME.LIMITED ? 'limited' : 'adequate',
  };
}

function normalizedSigned(value, scale) {
  if (!isNum(value) || !isNum(scale) || Math.abs(Number(scale)) <= 0.0000001) return 0;
  return clamp(Number(value) / Math.abs(Number(scale)), -1, 1);
}
function relativeEvidence(value, maximum) {
  if (!isNum(value)) return null;
  return clamp(Number(value) / Math.max(Number(maximum), 0.000001), -1, 1);
}
function normalizeFamily(value, maximum) {
  if (!isNum(value)) return null;
  return clamp(Number(value) / Math.max(Number(maximum), 0.000001), -1, 1) * 100;
}
function alignmentStrength(signedZone, direction) {
  const alignment = direction * clamp(nz(signedZone), -1, 1);
  return alignment >= 0 ? 0.55 + 0.45 * alignment : 0.15 + 0.40 * (alignment + 1);
}
function movementStrength(source, index, lookback, threshold) {
  if (!isNum(at(source, index)) || !isNum(at(source, index - lookback)) || !isNum(threshold)) return 0;
  return clamp(Math.abs(source[index] - source[index - lookback]) / Math.max(Math.abs(Number(threshold)), 0.0000001) / 2, 0, 1);
}
function stateFactor(direction, pending, reason, pendingWeight) {
  if (direction === 0 && pending !== 0) return pendingWeight;
  if (direction === 0) return 0;
  if (reason === REASON.CONFIRMED) return 1;
  if (reason === REASON.DIRECTION_HELD) return 0.85;
  if (reason === REASON.SPIKE_PENDING) return 0.65;
  return 0.75;
}
function evidenceStrength({ direction, pending, reason, valid, consistency, signedZone, movement, pendingWeight, maximum }) {
  if (!valid) return null;
  const evidenceDirection = direction !== 0 ? direction : pending;
  if (evidenceDirection === 0) return 0;
  const consistencyFactor = isNum(consistency) ? clamp(Number(consistency) / 100, 0, 1) : 0;
  const zoneFactor = alignmentStrength(signedZone, evidenceDirection);
  const coreStrength = consistencyFactor * 0.60 + clamp(nz(movement), 0, 1) * 0.40;
  const zoneModifier = 0.40 + zoneFactor * 0.60;
  return evidenceDirection * clamp(stateFactor(direction, pending, reason, pendingWeight) * coreStrength * zoneModifier, 0, maximum);
}

function calculateSeries(bars, cfg) {
  const closes = bars.map((bar) => bar.close);
  const volumes = bars.map((bar) => num(bar.volume) ?? 0);
  const safeVolumes = volumes.map((value) => Number.isFinite(value) ? value : 0);
  const atr = atrSeries(bars, cfg.atrLength);
  const atrBaseline = emaSeries(atr, cfg.dynamicThresholdLength);
  const atrRatio = atr.map((value, i) => (isNum(value) && isNum(atrBaseline[i]) && atrBaseline[i] !== 0 ? value / atrBaseline[i] : null));

  const moneyFlowMultiplier = bars.map((bar) => {
    const range = bar.high - bar.low;
    return range !== 0 ? ((bar.close - bar.low) - (bar.high - bar.close)) / range : 0;
  });
  const moneyFlowVolume = moneyFlowMultiplier.map((value, i) => value * safeVolumes[i]);
  const cmfVolumeSum = smaSeries(safeVolumes, cfg.cmfLength).map((value, i) => (value == null ? null : value * cfg.cmfLength));
  const cmfMoneyFlowSum = smaSeries(moneyFlowVolume, cfg.cmfLength).map((value, i) => (value == null ? null : value * cfg.cmfLength));
  const cmf = [];
  for (let i = 0; i < bars.length; i++) cmf[i] = isNum(cmfVolumeSum[i]) && cmfVolumeSum[i] !== 0 ? cmfMoneyFlowSum[i] / cmfVolumeSum[i] : null;

  const signedVolume = safeVolumes.map((volume, i) => (i === 0 ? 0 : closes[i] > closes[i - 1] ? volume : closes[i] < closes[i - 1] ? -volume : 0));
  const obv = [];
  let obvRunning = 0;
  for (let i = 0; i < signedVolume.length; i++) { obvRunning += signedVolume[i]; obv[i] = obvRunning; }
  const obvBaseline = emaSeries(obv, cfg.dynamicThresholdLength);
  const cci = cciSeries(bars, cfg.cciLength);
  const rsi = rsiSeries(closes, cfg.rsiLength);
  const macd = macdSeries(closes, cfg);
  const macdValue = cfg.macdDisplayedValue === 'Sinyal' ? macd.signal : cfg.macdDisplayedValue === 'Histogram' ? macd.histogram : macd.line;
  const momentum = closes.map((value, i) => (i >= cfg.momentumLength ? value - closes[i - cfg.momentumLength] : null));

  const fastContext = emaSeries(closes, cfg.contextFastEmaLength);
  const slowContext = emaSeries(closes, cfg.contextSlowEmaLength);
  const contextPricePosition = closes.map((close, i) => {
    const safeAtr = Math.max(nz(at(atr, i), 0.000001), 0.000001);
    return isNum(slowContext[i]) ? clamp((close - slowContext[i]) / (safeAtr * 1.50), -1, 1) : null;
  });
  const contextEmaOrder = fastContext.map((value, i) => {
    const safeAtr = Math.max(nz(at(atr, i), 0.000001), 0.000001);
    return isNum(value) && isNum(slowContext[i]) ? clamp((value - slowContext[i]) / (safeAtr * 0.75), -1, 1) : null;
  });
  const contextEmaSlope = slowContext.map((value, i) => {
    const previous = at(slowContext, i - cfg.contextSlopeLength);
    const safeAtr = Math.max(nz(at(atr, i), 0.000001), 0.000001);
    return isNum(value) && isNum(previous) ? clamp((value - previous) / (safeAtr * cfg.contextSlopeLength), -1, 1) : null;
  });
  const priceContextScore = closes.map((_, i) => (
    isNum(contextPricePosition[i]) && isNum(contextEmaOrder[i]) && isNum(contextEmaSlope[i])
      ? clamp(contextPricePosition[i] * 0.35 + contextEmaOrder[i] * 0.35 + contextEmaSlope[i] * 0.30, -1, 1) : null
  ));
  const priceContextValid = closes.map((_, i) => cfg.contextFastEmaLength < cfg.contextSlowEmaLength
    && isNum(fastContext[i]) && isNum(at(slowContext, i - cfg.contextSlopeLength)) && isNum(at(atr, i)));

  const stochastic = stochasticSeries(bars, cfg);
  const stochRsiBase = rsiSeries(closes, cfg.stochRsiRsiLength);
  const stochRsi = stochasticSeries(bars, { ...cfg, stochasticLength: cfg.stochRsiLength }, stochRsiBase);
  const smi = smiSeries(bars, cfg);
  const stochasticValue = cfg.stochasticDisplayedValue === '%D' ? stochastic.d : stochastic.k;
  const stochRsiValue = cfg.stochRsiDisplayedValue === '%D' ? stochRsi.d : stochRsi.k;
  const smiValue = cfg.smiDisplayedValue === 'Sinyal' ? smi.signal : smi.main;

  const obvThreshold = dynamicThreshold(obv, cfg.trendLookback, cfg.dynamicThresholdLength, cfg.obvDynamicMultiplier, cfg.dynamicStepCapMultiplier, true);
  const macdThreshold = dynamicThreshold(macdValue, cfg.trendLookback, cfg.dynamicThresholdLength, cfg.macdDynamicMultiplier, cfg.dynamicStepCapMultiplier);
  const momentumThreshold = dynamicThreshold(momentum, cfg.trendLookback, cfg.dynamicThresholdLength, cfg.momentumDynamicMultiplier, cfg.dynamicStepCapMultiplier);
  return {
    closes, volumes: safeVolumes, atr, atrBaseline, atrRatio, cmf, obv, obvBaseline,
    cci, rsi, macd, macdValue, momentum, stochastic, stochRsi, smi,
    stochasticValue, stochRsiValue, smiValue, priceContextScore, priceContextValid,
    obvThreshold, macdThreshold, momentumThreshold,
  };
}

function buildEvidence(series, index, cfg, volume, trends) {
  const lookback = cfg.trendLookback;
  const items = [];
  const priceRaw = isNum(series.priceContextScore[index]) ? series.priceContextScore[index] : null;
  const priceValid = Boolean(series.priceContextValid[index]) && priceRaw != null;
  items.push({
    key: 'price', label: 'Fiyat Bağlamı', value: priceRaw, valid: priceValid,
    raw: priceRaw, core: priceRaw, relative: relativeEvidence(priceRaw, 1), maximum: 1,
    weight: 1.50, effectiveWeight: priceValid ? 1.50 : 0,
    direction: sign(priceRaw), pending: 0, reason: priceValid ? REASON.CONFIRMED : REASON.DATA_WAIT,
    consistency: priceValid ? Math.abs(nz(priceRaw)) * 100 : null,
  });

  const definitions = [
    { key: 'macd', label: 'MACD', values: series.macdValue, threshold: series.macdThreshold, zoneScale: null, zoneValue: (i) => series.macdValue[i], maximum: 1, weight: 1.30, eligible: cfg.macdFastLength < cfg.macdSlowLength },
    { key: 'momentum', label: 'Momentum', values: series.momentum, threshold: series.momentumThreshold, maximum: 1, weight: 1.30, eligible: true },
    { key: 'rsi', label: 'RSI', values: series.rsi, threshold: cfg.rsiMinimumMove, maximum: 1, weight: 1.05, eligible: true, zone: (i) => nz(series.rsi[i]) - 50, zoneScale: 20 },
    { key: 'cci', label: 'CCI', values: series.cci, threshold: cfg.cciMinimumMove, maximum: 1, weight: 0.90, eligible: true, zone: (i) => series.cci[i], zoneScale: 100 },
    { key: 'smi', label: 'SMI', values: series.smiValue, threshold: cfg.smiMinimumMove, maximum: 1, weight: 0.80, eligible: true, zone: (i) => series.smiValue[i], zoneScale: 40 },
    { key: 'cmf', label: 'CMF', values: series.cmf, threshold: cfg.cmfMinimumMove, maximum: 1, weight: 0.75, eligible: volume.calculable, volume: true, zone: (i) => series.cmf[i], zoneScale: 0.10 },
    { key: 'obv', label: 'OBV', values: series.obv, threshold: series.obvThreshold, maximum: 1, weight: 0.75, eligible: volume.calculable, volume: true, zone: (i) => nz(series.obv[i]) - nz(series.obvBaseline[i]), zoneScale: (i) => Math.max(Math.abs(nz(series.obvThreshold[i])), 0.0000001) },
    { key: 'stochastic', label: 'Stochastic', values: series.stochasticValue, threshold: cfg.stochasticMinimumMove, maximum: 0.65, weight: 0.55, eligible: true, zone: (i) => nz(series.stochasticValue[i]) - 50, zoneScale: 30 },
    { key: 'stochRsi', label: 'Stochastic RSI', values: series.stochRsiValue, threshold: cfg.stochRsiMinimumMove, maximum: 0.65, weight: 0.55, eligible: true, zone: (i) => nz(series.stochRsiValue[i]) - 50, zoneScale: 30 },
  ];

  for (const definition of definitions) {
    const trend = trends[definition.key] ?? { direction: 0, pending: 0, reason: REASON.DATA_WAIT, consistency: null };
    const value = at(definition.values, index);
    const sourceValid = isNum(value) && isNum(at(definition.values, index - lookback));
    const extraValid = definition.key === 'obv'
      ? isNum(series.obvThreshold[index]) && isNum(series.obvBaseline[index]) : true;
    const valid = Boolean(definition.eligible && sourceValid && extraValid && isNum(trend.consistency));
    const zoneValue = definition.zone ? definition.zone(index) : definition.zoneValue?.(index);
    const zoneScale = typeof definition.zoneScale === 'function' ? definition.zoneScale(index) : definition.zoneScale;
    const signedZone = definition.key === 'macd' || definition.key === 'momentum'
      ? normalizedSigned(zoneValue, Math.max(Math.abs(nz(definition.threshold[index])), 0.0000001))
      : normalizedSigned(zoneValue, zoneScale);
    const movement = movementStrength(definition.values, index, lookback, definition.threshold[index] ?? definition.threshold);
    const raw = evidenceStrength({
      direction: trend.direction, pending: trend.pending, reason: trend.reason, valid,
      consistency: trend.consistency, signedZone, movement, pendingWeight: cfg.pendingEvidenceWeight,
      maximum: definition.maximum,
    });
    const effectiveWeight = valid ? definition.weight * (definition.volume ? volume.trust : 1) : 0;
    items.push({
      key: definition.key, label: definition.label, value, valid, raw, core: raw,
      relative: relativeEvidence(raw, definition.maximum), maximum: definition.maximum,
      weight: definition.weight, effectiveWeight, direction: trend.direction,
      pending: trend.pending, reason: trend.reason, consistency: trend.consistency,
      signedZone, movement,
    });
  }

  const weak = cfg.weakEvidenceThreshold;
  const medium = cfg.mediumEvidenceThreshold;
  const strong = cfg.strongEvidenceThreshold;
  const relative = (item) => item.valid && isNum(item.relative) ? item.relative : 0;
  const up = items.filter((item) => relative(item) >= weak).length;
  const down = items.filter((item) => relative(item) <= -weak).length;
  const strongUp = items.filter((item) => relative(item) >= strong).length;
  const strongDown = items.filter((item) => relative(item) <= -strong).length;
  const pending = items.filter((item) => item.key !== 'price' && item.direction === 0 && item.pending !== 0 && Math.abs(relative(item)) >= weak).length;
  const validWeight = items.reduce((sum, item) => sum + (item.valid ? item.effectiveWeight : 0), 0);
  const upPower = items.reduce((sum, item) => sum + Math.max(nz(item.raw), 0) * (item.valid ? item.effectiveWeight : 0), 0);
  const downPower = items.reduce((sum, item) => sum + Math.max(-nz(item.raw), 0) * (item.valid ? item.effectiveWeight : 0), 0);
  const weightedConsistency = items.reduce((sum, item) => {
    if (!item.valid) return sum;
    return sum + (item.key === 'price' ? Math.abs(nz(item.raw)) * 100 * item.weight : nz(item.consistency) * item.effectiveWeight);
  }, 0);
  return {
    items, byKey: Object.fromEntries(items.map((item) => [item.key, item])),
    validCount: items.filter((item) => item.valid).length,
    up, down, strongUp, strongDown, pending, confirmed: up + down - pending,
    validWeight, upPower, downPower,
    netScore: validWeight > 0 ? (upPower - downPower) / validWeight * 100 : null,
    averageConsistency: validWeight > 0 ? weightedConsistency / validWeight : 0,
    thresholds: { weak, medium, strong },
  };
}

function buildFamilies(evidence, volume, cfg) {
  const e = evidence.byKey;
  const minimumCoverage = cfg.minimumFamilyCoverage;
  const price = {
    balance: e.price.valid ? normalizeFamily(e.price.raw, 1) : null,
    coverage: e.price.valid ? 100 : 0,
  };
  price.activity = Math.abs(nz(price.balance));
  price.ready = price.coverage >= minimumCoverage;

  const flowCmfWeight = e.cmf.valid ? e.cmf.weight : 0;
  const flowObvWeight = e.obv.valid ? e.obv.weight : 0;
  const flowAvailableWeight = flowCmfWeight + flowObvWeight;
  const flowCore = flowAvailableWeight > 0
    ? (nz(e.cmf.core) * flowCmfWeight + nz(e.obv.core) * flowObvWeight) / flowAvailableWeight : null;
  const flowActivityCore = flowAvailableWeight > 0
    ? (Math.abs(nz(e.cmf.core)) * flowCmfWeight + Math.abs(nz(e.obv.core)) * flowObvWeight) / flowAvailableWeight : null;
  const flowCoreNormalized = normalizeFamily(flowCore, 1);
  const flowActivityNormalized = normalizeFamily(flowActivityCore, 1);
  const flow = {
    balanceCoreNormalized: flowCoreNormalized,
    balance: flowCoreNormalized == null ? null : flowCoreNormalized * volume.trust,
    activity: flowActivityNormalized == null ? null : flowActivityNormalized * volume.trust,
    coverage: flowAvailableWeight / (e.cmf.weight + e.obv.weight) * 100,
    confidence: volume.trust,
  };
  flow.ready = volume.calculable && flow.coverage >= minimumCoverage && flow.confidence >= 0.05;

  const impulseWeight = (e.macd.valid ? e.macd.weight : 0) + (e.momentum.valid ? e.momentum.weight : 0);
  const impulseBalance = impulseWeight > 0
    ? (nz(e.macd.raw) * e.macd.weight + nz(e.momentum.raw) * e.momentum.weight) / impulseWeight : null;
  const impulseActivity = impulseWeight > 0
    ? (Math.abs(nz(e.macd.raw)) * e.macd.weight + Math.abs(nz(e.momentum.raw)) * e.momentum.weight) / impulseWeight : null;
  const impulseCoverage = impulseWeight / (e.macd.weight + e.momentum.weight) * 100;
  const oscillatorWeight = (e.rsi.valid ? e.rsi.weight : 0) + (e.cci.valid ? e.cci.weight : 0) + (e.smi.valid ? e.smi.weight : 0);
  const oscillatorBalance = oscillatorWeight > 0
    ? (nz(e.rsi.raw) * e.rsi.weight + nz(e.cci.raw) * e.cci.weight + nz(e.smi.raw) * e.smi.weight) / oscillatorWeight : null;
  const oscillatorActivity = oscillatorWeight > 0
    ? (Math.abs(nz(e.rsi.raw)) * e.rsi.weight + Math.abs(nz(e.cci.raw)) * e.cci.weight + Math.abs(nz(e.smi.raw)) * e.smi.weight) / oscillatorWeight : null;
  const oscillatorCoverage = oscillatorWeight / (e.rsi.weight + e.cci.weight + e.smi.weight) * 100;
  const roleWeight = (impulseWeight > 0 ? 0.50 : 0) + (oscillatorWeight > 0 ? 0.50 : 0);
  const momentumCore = roleWeight > 0
    ? (nz(impulseBalance) * (impulseWeight > 0 ? 0.50 : 0) + nz(oscillatorBalance) * (oscillatorWeight > 0 ? 0.50 : 0)) / roleWeight : null;
  const momentumActivityCore = roleWeight > 0
    ? (nz(impulseActivity) * (impulseWeight > 0 ? 0.50 : 0) + nz(oscillatorActivity) * (oscillatorWeight > 0 ? 0.50 : 0)) / roleWeight : null;
  const momentum = {
    balance: normalizeFamily(momentumCore, 1),
    activity: normalizeFamily(momentumActivityCore, 1),
    coverage: impulseCoverage * 0.50 + oscillatorCoverage * 0.50,
    impulse: { balance: impulseBalance, activity: impulseActivity, coverage: impulseCoverage, weight: impulseWeight },
    oscillator: { balance: oscillatorBalance, activity: oscillatorActivity, coverage: oscillatorCoverage, weight: oscillatorWeight },
  };
  momentum.ready = momentum.coverage >= minimumCoverage;

  const timingWeight = (e.stochastic.valid ? e.stochastic.weight : 0) + (e.stochRsi.valid ? e.stochRsi.weight : 0);
  const timingCore = timingWeight > 0
    ? (nz(e.stochastic.raw) * e.stochastic.weight + nz(e.stochRsi.raw) * e.stochRsi.weight) / timingWeight : null;
  const timingActivityCore = timingWeight > 0
    ? (Math.abs(nz(e.stochastic.raw)) * e.stochastic.weight + Math.abs(nz(e.stochRsi.raw)) * e.stochRsi.weight) / timingWeight : null;
  const timing = {
    balance: normalizeFamily(timingCore, 0.65),
    activity: normalizeFamily(timingActivityCore, 0.65),
    coverage: timingWeight / (e.stochastic.weight + e.stochRsi.weight) * 100,
  };
  timing.ready = timing.coverage >= minimumCoverage;
  return { price, momentum, timing, flow };
}

function systemBias(state) {
  return [HAM_SYSTEM_STATE.STRONG_UP, HAM_SYSTEM_STATE.HEALTHY_UP, HAM_SYSTEM_STATE.DEVELOPING_UP,
    HAM_SYSTEM_STATE.REACTION_UP, HAM_SYSTEM_STATE.WEAKENING_UP, HAM_SYSTEM_STATE.PRESSURE_UP].includes(state) ? 1
    : [HAM_SYSTEM_STATE.STRONG_DOWN, HAM_SYSTEM_STATE.HEALTHY_DOWN, HAM_SYSTEM_STATE.DEVELOPING_DOWN,
      HAM_SYSTEM_STATE.REACTION_DOWN, HAM_SYSTEM_STATE.WEAKENING_DOWN, HAM_SYSTEM_STATE.PRESSURE_DOWN].includes(state) ? -1 : 0;
}

function buildDecision(evidence, families, volume, cfg, previousSnapshot, chartAllowed) {
  const f = families;
  const weak = cfg.familyWeakThreshold;
  const healthy = cfg.familyHealthyThreshold;
  const strong = cfg.familyStrongThreshold;
  const flags = (family) => ({
    upWeak: family.ready && nz(family.balance) >= weak,
    downWeak: family.ready && nz(family.balance) <= -weak,
    upHealthy: family.ready && nz(family.balance) >= healthy,
    downHealthy: family.ready && nz(family.balance) <= -healthy,
    upStrong: family.ready && nz(family.balance) >= strong,
    downStrong: family.ready && nz(family.balance) <= -strong,
  });
  const pf = flags(f.price);
  const mf = flags(f.momentum);
  const tf = flags(f.timing);
  const ff = flags(f.flow);
  const upCount = [pf.upWeak, mf.upWeak, tf.upWeak, ff.upWeak].filter(Boolean).length;
  const downCount = [pf.downWeak, mf.downWeak, tf.downWeak, ff.downWeak].filter(Boolean).length;
  const strongUpCount = [pf.upStrong, mf.upStrong, tf.upStrong, ff.upStrong].filter(Boolean).length;
  const strongDownCount = [pf.downStrong, mf.downStrong, tf.downStrong, ff.downStrong].filter(Boolean).length;
  const validFamilyCount = [f.price.ready, f.momentum.ready, f.timing.ready, f.flow.ready].filter(Boolean).length;
  const effectiveFlowWeight = f.flow.ready ? 0.80 * f.flow.confidence : 0;
  const validWeight = (f.price.ready ? 1.35 : 0) + (f.momentum.ready ? 1.35 : 0)
    + (f.timing.ready ? 0.35 : 0) + effectiveFlowWeight;
  const weightedSum = (f.price.ready ? nz(f.price.balance) * 1.35 : 0)
    + (f.momentum.ready ? nz(f.momentum.balance) * 1.35 : 0)
    + (f.timing.ready ? nz(f.timing.balance) * 0.35 : 0)
    + (f.flow.ready ? nz(f.flow.balanceCoreNormalized) * effectiveFlowWeight : 0);
  const familyScore = validWeight > 0 ? weightedSum / validWeight : null;

  const qualityDirection = sign(nz(familyScore));
  const priceContribution = f.price.ready ? nz(f.price.balance) * 1.35 : 0;
  const momentumContribution = f.momentum.ready ? nz(f.momentum.balance) * 1.35 : 0;
  const timingContribution = f.timing.ready ? nz(f.timing.balance) * 0.35 : 0;
  const flowContribution = f.flow.ready ? nz(f.flow.balance) * 0.80 : 0;
  const contributions = [priceContribution, momentumContribution, timingContribution, flowContribution];
  const qualityActivity = contributions.reduce((sum, value) => sum + Math.abs(value), 0);
  const alignedActivity = contributions.reduce((sum, value) => sum + Math.max(qualityDirection * value, 0), 0);
  const agreement = qualityDirection !== 0 && qualityActivity > 0 ? alignedActivity / qualityActivity * 100 : 0;
  const coreWeight = (f.price.ready ? 1.35 : 0) + (f.momentum.ready ? 1.35 : 0);
  const coreDirectional = qualityDirection * priceContribution + qualityDirection * momentumContribution;
  const coreConfirmation = coreWeight > 0 && qualityDirection !== 0 ? clamp(coreDirectional / coreWeight, 0, 100) : 0;
  const familyStrength = clamp(Math.abs(nz(familyScore)), 0, 100);
  const coverageQuality = clamp(validWeight / 3.85 * 100, 0, 100);
  const qualityBase = familyStrength * 0.40 + agreement * 0.20 + coreConfirmation * 0.20
    + coverageQuality * 0.10 + evidence.averageConsistency * 0.10;
  const strongUpCore = (pf.upStrong ? 1 : 0) + (mf.upStrong ? 1 : 0) + (ff.upStrong ? 1 : 0);
  const strongDownCore = (pf.downStrong ? 1 : 0) + (mf.downStrong ? 1 : 0) + (ff.downStrong ? 1 : 0);
  const strongOppositeCore = qualityDirection > 0 ? strongDownCore > 0 : qualityDirection < 0 ? strongUpCore > 0 : false;
  const qualityPenalty = (strongOppositeCore ? 15 : 0) + (evidence.pending > Math.max(evidence.confirmed, 0) ? 10 : 0);
  const quality = clamp(qualityBase - qualityPenalty, 0, 100);

  const priceMomentumConflict = f.price.ready && f.momentum.ready
    && Math.abs(nz(f.price.balance)) >= healthy && Math.abs(nz(f.momentum.balance)) >= healthy
    && sign(nz(f.price.balance)) !== sign(nz(f.momentum.balance));
  const timingMismatch = f.momentum.ready && f.timing.ready
    && Math.abs(nz(f.momentum.balance)) >= healthy && Math.abs(nz(f.timing.balance)) >= healthy
    && sign(nz(f.momentum.balance)) !== sign(nz(f.timing.balance));
  const strongFamilySplit = strongUpCore > 0 && strongDownCore > 0 && Math.abs(nz(familyScore)) < cfg.developingDecisionScore;
  const balancedFamilySplit = upCount >= 2 && downCount >= 2 && Math.abs(nz(familyScore)) < cfg.healthyDecisionScore;
  const conflict = chartAllowed && (priceMomentumConflict || strongFamilySplit || balancedFamilySplit);
  const strongOppositeForUp = strongDownCore > 0;
  const strongOppositeForDown = strongUpCore > 0;

  const upwardReaction = tf.upHealthy && pf.downWeak && (mf.upWeak || ff.upWeak)
    && nz(familyScore) >= 10 && quality >= 35 && !strongOppositeForUp;
  const downwardReaction = tf.downHealthy && pf.upWeak && (mf.downWeak || ff.downWeak)
    && nz(familyScore) <= -10 && quality >= 35 && !strongOppositeForDown;
  const secondaryUpWeak = tf.upWeak || ff.upWeak;
  const secondaryDownWeak = tf.downWeak || ff.downWeak;
  const secondaryUpStrong = tf.upStrong || ff.upStrong;
  const secondaryDownStrong = tf.downStrong || ff.downStrong;
  const strongUpQuorum = pf.upHealthy && mf.upStrong && secondaryUpStrong && upCount >= 3 && !strongOppositeForUp;
  const strongDownQuorum = pf.downHealthy && mf.downStrong && secondaryDownStrong && downCount >= 3 && !strongOppositeForDown;
  const healthyUpQuorum = pf.upWeak && mf.upHealthy && secondaryUpWeak && upCount >= 3 && !strongOppositeForUp;
  const healthyDownQuorum = pf.downWeak && mf.downHealthy && secondaryDownWeak && downCount >= 3 && !strongOppositeForDown;
  const developingUpQuorum = mf.upWeak && secondaryUpWeak && upCount >= 2 && !pf.downHealthy && !strongOppositeForUp;
  const developingDownQuorum = mf.downWeak && secondaryDownWeak && downCount >= 2 && !pf.upHealthy && !strongOppositeForDown;
  const pressureUpQuorum = upCount >= 2 && (pf.upWeak || mf.upWeak) && !strongOppositeForUp;
  const pressureDownQuorum = downCount >= 2 && (pf.downWeak || mf.downWeak) && !strongOppositeForDown;

  let baseState = HAM_SYSTEM_STATE.DATA_WAIT;
  if (!chartAllowed) baseState = HAM_SYSTEM_STATE.SYNTHETIC_BLOCK;
  else if (evidence.validCount < 6 || validFamilyCount < 3) baseState = HAM_SYSTEM_STATE.DATA_WAIT;
  else if (conflict) baseState = HAM_SYSTEM_STATE.CONFLICT;
  else if (upwardReaction) baseState = HAM_SYSTEM_STATE.REACTION_UP;
  else if (downwardReaction) baseState = HAM_SYSTEM_STATE.REACTION_DOWN;
  else if (strongUpQuorum && nz(familyScore) >= cfg.strongDecisionScore && quality >= 75) baseState = HAM_SYSTEM_STATE.STRONG_UP;
  else if (strongDownQuorum && nz(familyScore) <= -cfg.strongDecisionScore && quality >= 75) baseState = HAM_SYSTEM_STATE.STRONG_DOWN;
  else if (healthyUpQuorum && nz(familyScore) >= cfg.healthyDecisionScore && quality >= 60) baseState = HAM_SYSTEM_STATE.HEALTHY_UP;
  else if (healthyDownQuorum && nz(familyScore) <= -cfg.healthyDecisionScore && quality >= 60) baseState = HAM_SYSTEM_STATE.HEALTHY_DOWN;
  else if (developingUpQuorum && nz(familyScore) >= cfg.developingDecisionScore) baseState = HAM_SYSTEM_STATE.DEVELOPING_UP;
  else if (developingDownQuorum && nz(familyScore) <= -cfg.developingDecisionScore) baseState = HAM_SYSTEM_STATE.DEVELOPING_DOWN;
  else if (pressureUpQuorum && nz(familyScore) >= cfg.pressureDecisionScore) baseState = HAM_SYSTEM_STATE.PRESSURE_UP;
  else if (pressureDownQuorum && nz(familyScore) <= -cfg.pressureDecisionScore) baseState = HAM_SYSTEM_STATE.PRESSURE_DOWN;
  else baseState = HAM_SYSTEM_STATE.NEUTRAL;

  const previousDecision = previousSnapshot?.decision ?? null;
  const previousState = previousSnapshot?.decision?.state ?? HAM_SYSTEM_STATE.DATA_WAIT;
  const previousBullish = [HAM_SYSTEM_STATE.STRONG_UP, HAM_SYSTEM_STATE.HEALTHY_UP, HAM_SYSTEM_STATE.DEVELOPING_UP,
    HAM_SYSTEM_STATE.REACTION_UP, HAM_SYSTEM_STATE.WEAKENING_UP].includes(previousState);
  const previousBearish = [HAM_SYSTEM_STATE.STRONG_DOWN, HAM_SYSTEM_STATE.HEALTHY_DOWN, HAM_SYSTEM_STATE.DEVELOPING_DOWN,
    HAM_SYSTEM_STATE.REACTION_DOWN, HAM_SYSTEM_STATE.WEAKENING_DOWN].includes(previousState);
  const baseBias = systemBias(baseState);
  const previousWeight = previousDecision?.familyDecisionValidWeight;
  const weightChange = isNum(previousWeight) && Number(previousWeight) > 0
    ? Math.abs(validWeight - Number(previousWeight)) / Number(previousWeight) : null;
  const familyCountStable = previousDecision != null && validFamilyCount === previousDecision.validFamilyCount;
  const weightStable = weightChange != null && weightChange <= 0.10;
  const coverageStable = familyCountStable && weightStable;
  const previousScore = previousDecision?.familyDecisionScore;
  const upwardWeakening = previousBullish && baseBias >= 0 && !conflict && coverageStable
    && nz(familyScore) > 5 && isNum(previousScore) && Number(previousScore) - nz(familyScore) >= cfg.weakeningScoreDrop;
  const downwardWeakening = previousBearish && baseBias <= 0 && !conflict && coverageStable
    && nz(familyScore) < -5 && isNum(previousScore) && nz(familyScore) - Number(previousScore) >= cfg.weakeningScoreDrop;
  const state = upwardWeakening ? HAM_SYSTEM_STATE.WEAKENING_UP : downwardWeakening ? HAM_SYSTEM_STATE.WEAKENING_DOWN : baseState;
  const ready = chartAllowed && evidence.validCount >= 6 && validFamilyCount >= 3 && isNum(familyScore);
  return {
    familyDecisionScore: familyScore, familyDecisionValidWeight: validWeight,
    validFamilyCount, validEvidenceCount: evidence.validCount, decisionQuality: quality,
    averageConsistency: evidence.averageConsistency, familyAgreementPercent: agreement,
    baseState, state, bias: systemBias(state), ready, conflict, timingMismatch,
    strongOppositeForUp, strongOppositeForDown, familyCoverageStable: coverageStable,
    quorum: {
      strongUp: strongUpQuorum, strongDown: strongDownQuorum,
      healthyUp: healthyUpQuorum, healthyDown: healthyDownQuorum,
      developingUp: developingUpQuorum, developingDown: developingDownQuorum,
      pressureUp: pressureUpQuorum, pressureDown: pressureDownQuorum,
      upwardReaction, downwardReaction,
    },
    counts: { up: upCount, down: downCount, strongUp: strongUpCount, strongDown: strongDownCount },
  };
}

function familyState(family, cfg) {
  if (!isNum(family.balance)) return 'VERİ YOK';
  if (!family.ready) return 'VERİ EKSİK';
  if (family.activity < cfg.familyWeakThreshold || Math.abs(family.balance) < cfg.familyWeakThreshold) return 'NÖTR / ZAYIF';
  if (family.balance >= cfg.familyStrongThreshold) return 'GÜÇLÜ YUKARI';
  if (family.balance <= -cfg.familyStrongThreshold) return 'GÜÇLÜ AŞAĞI';
  if (family.balance >= cfg.familyHealthyThreshold) return 'YUKARI UYUM';
  if (family.balance <= -cfg.familyHealthyThreshold) return 'AŞAĞI UYUM';
  if (family.balance >= cfg.familyWeakThreshold) return 'HAFİF YUKARI';
  if (family.balance <= -cfg.familyWeakThreshold) return 'HAFİF AŞAĞI';
  return 'ÇELİŞKİLİ';
}

function publicFamily(family, cfg) {
  return {
    balance: round(family.balance), activity: round(family.activity), coverage: round(family.coverage),
    ready: Boolean(family.ready), state: familyState(family, cfg),
    ...(family.confidence != null ? { confidence: round(family.confidence, 4) } : {}),
    ...(family.balanceCoreNormalized != null ? { balanceCoreNormalized: round(family.balanceCoreNormalized) } : {}),
    ...(family.impulse ? { impulse: { balance: round(family.impulse.balance), activity: round(family.impulse.activity), coverage: round(family.impulse.coverage), weight: family.impulse.weight } } : {}),
    ...(family.oscillator ? { oscillator: { balance: round(family.oscillator.balance), activity: round(family.oscillator.activity), coverage: round(family.oscillator.coverage), weight: family.oscillator.weight } } : {}),
  };
}

function prepareBars(input) {
  if (!Array.isArray(input)) return [];
  const normalized = input.map((bar) => ({
    ...bar,
    open: num(bar?.open), high: num(bar?.high), low: num(bar?.low), close: num(bar?.close),
    volume: bar?.volume == null || bar?.volume === '' ? null : num(bar.volume),
  })).filter((bar) => [bar.open, bar.high, bar.low, bar.close].every((value) => value != null));
  if (!normalized.length) return [];
  try { return cleanTail(normalized).bars; } catch { return normalized; }
}

/**
 * Ham Dashboard tanı özetini üretir. Giriş mumları eskiden yeniye sıralıdır.
 * `liveBar:true` verilirse Pine'ın "Kapanmış Mum" snapshot'ı gibi bir önceki
 * bar kullanılır; varsayılan davranış verilen serinin son barıdır.
 */
export function hamScorecard(inputBars, options = {}) {
  // Arayüzden gelen eksik/bozuk seçenekler motoru çökertmemeli; varsayılan
  // Pine ayarlarıyla bağımsız bir analiz yapılabilmelidir.
  options = options && typeof options === 'object' ? options : {};
  const bars = prepareBars(inputBars);
  // cleanTail() yer tutucu/sıçrama barlarını çıkarabilir; temizlenmiş seri de
  // en az beş mum içermelidir. Aksi halde snapshot indeksi geçersiz olur.
  if (bars.length < 5) return null;
  const cfg = configFrom(options);
  const series = calculateSeries(bars, cfg);
  const chartAllowed = options.chartType == null || options.chartType === 'standard' || bool(options.allowSyntheticChartDecisions, false);
  const states = Object.fromEntries(['cmf', 'obv', 'cci', 'rsi', 'macd', 'momentum', 'stochastic', 'stochRsi', 'smi'].map((key) => [key, 0]));
  const snapshots = [];
  let previousSnapshot = null;

  for (let index = 0; index < bars.length; index++) {
    const volume = volumeQualityAt(series.volumes, index, cfg);
    const trends = {};
    const definitions = [
      ['cmf', series.cmf, cfg.cmfMinimumMove, volume.calculable],
      ['obv', series.obv, series.obvThreshold, volume.calculable],
      ['cci', series.cci, cfg.cciMinimumMove, true],
      ['rsi', series.rsi, cfg.rsiMinimumMove, true],
      ['macd', series.macdValue, series.macdThreshold, cfg.macdFastLength < cfg.macdSlowLength],
      ['momentum', series.momentum, series.momentumThreshold, true],
      ['stochastic', series.stochasticValue, cfg.stochasticMinimumMove, true],
      ['stochRsi', series.stochRsiValue, cfg.stochRsiMinimumMove, true],
      ['smi', series.smiValue, cfg.smiMinimumMove, true],
    ];
    for (const [key, values, threshold, eligible] of definitions) {
      const previousDirection = eligible ? states[key] : 0;
      const trend = calculateTrend(values, index, cfg, at(threshold, index) ?? threshold, previousDirection);
      trends[key] = trend;
      states[key] = !eligible ? 0 : trend.direction !== 0 ? trend.direction : trend.pending !== 0 ? previousDirection : 0;
    }
    const evidence = buildEvidence(series, index, cfg, volume, trends);
    const families = buildFamilies(evidence, volume, cfg);
    const decision = buildDecision(evidence, families, volume, cfg, previousSnapshot, chartAllowed);
    const snapshot = { index, volume, trends, evidence, families, decision };
    snapshots.push(snapshot);
    previousSnapshot = snapshot;
  }

  const targetIndex = options.liveBar === true && bars.length > 1 ? bars.length - 2 : bars.length - 1;
  const snapshot = snapshots[targetIndex];
  const { volume, evidence, families, decision } = snapshot;
  const stateName = STATE_TEXT[decision.state] ?? 'VERİ BEKLENİYOR';
  const warnings = [];
  if (!chartAllowed) warnings.push('Sentetik grafikte Ham karar motoru kapalı; standart mum grafiği veya açık sentetik izin gerekir.');
  if (!decision.ready) warnings.push('En az 6 geçerli kanıt ve 3 hazır karar ailesi gerektiği için Ham karar özeti henüz hazır değil.');
  if (volume.status === 'missing') warnings.push('Hacim verisi eksik; CMF/OBV para akışı ailesi dışlandı.');
  else if (volume.status === 'limited') warnings.push('Hacim kapsamı veya değişkenliği sınırlı; para akışı güveni düşürüldü.');
  else if (volume.status === 'waiting') warnings.push('Hacim kalite penceresi henüz dolmadı; para akışı beklemede.');
  if (decision.conflict) warnings.push('Karar aileleri çelişkili; yönlü quorum bekleniyor.');
  if (decision.timingMismatch) warnings.push('Ana momentum ve zamanlama farklı yön gösteriyor.');
  if (isNum(series.atrRatio[targetIndex]) && Number(series.atrRatio[targetIndex]) >= 1.50) warnings.push('ATR oranı 1.50’nin üzerinde; volatilite yüksek.');
  if (bars.length < cfg.volumeQualityLength) warnings.push(`Hacim kalite penceresi ${cfg.volumeQualityLength} bar; mevcut veri ${bars.length} bar.`);

  const evidencePublic = evidence.items.map((item) => ({
    key: item.key, label: item.label, value: round(item.value), valid: item.valid,
    raw: round(item.raw), relative: round(item.relative), maximum: item.maximum,
    weight: item.weight, effectiveWeight: round(item.effectiveWeight, 4),
    direction: item.direction, pending: item.pending, reason: item.reason,
    consistency: round(item.consistency), signedZone: round(item.signedZone), movement: round(item.movement),
  }));
  const familiesPublic = Object.fromEntries(Object.entries(families).map(([key, family]) => [key, publicFamily(family, cfg)]));
  const signedScore = round(decision.familyDecisionScore);
  const asOfDate = bars[targetIndex]?.time != null ? new Date(bars[targetIndex].time) : null;
  const asOf = asOfDate && Number.isFinite(asOfDate.getTime()) ? asOfDate.toISOString() : null;
  return {
    model: HAM_SCORING_MODEL,
    // Native Ham diagnostics only. Deliberately no `score`/`total` field:
    // the uncertain conversion must not become a second Borsam scoring model.
    signedScore,
    familyDecisionScore: signedScore, decisionQuality: round(decision.decisionQuality),
    confidence: round(decision.decisionQuality), state: decision.state, stateName,
    label: stateName, tone: decision.bias > 0 ? 'up' : decision.bias < 0 ? 'down' : 'mid',
    bias: decision.bias, ready: decision.ready,
    dataQuality: volume.status, volumeMissing: volume.quality === VOLUME.MISSING || volume.quality === VOLUME.WAITING,
    volumePartial: volume.quality === VOLUME.LIMITED,
    barsUsed: bars.length, sourceBars: Array.isArray(inputBars) ? inputBars.length : 0,
    snapshotIndex: targetIndex, asOf,
    calculationMode: options.liveBar === true ? 'previous_closed_bar' : 'last_supplied_bar',
    decisionTrace: {
      ready: decision.ready, validEvidenceCount: decision.validEvidenceCount,
      validDecisionFamilyCount: decision.validFamilyCount,
      familyDecisionValidWeight: round(decision.familyDecisionValidWeight, 4),
      decisionQuality: round(decision.decisionQuality),
    },
    evidence: evidencePublic,
    netEvidenceScore: round(evidence.netScore),
    evidenceCounts: {
      valid: evidence.validCount, up: evidence.up, down: evidence.down,
      strongUp: evidence.strongUp, strongDown: evidence.strongDown,
      pending: evidence.pending, confirmed: evidence.confirmed,
    },
    families: familiesPublic,
    familyStates: Object.fromEntries(Object.entries(familiesPublic).map(([key, family]) => [key, family.state])),
    familyCounts: decision.counts,
    validDecisionFamilyCount: decision.validFamilyCount,
    quorum: decision.quorum,
    volume: {
      status: volume.status, quality: volume.quality, coverage: round(volume.coverage),
      variation: round(volume.variation), calculable: volume.calculable,
      reliable: volume.reliable, trustMultiplier: round(volume.trust, 4),
    },
    risk: {
      atrRatio: round(series.atrRatio[targetIndex]), timingMismatch: decision.timingMismatch,
      conflict: decision.conflict, syntheticChartBlocked: !chartAllowed,
    },
    indicators: {
      priceContext: round(series.priceContextScore[targetIndex]), atr: round(series.atr[targetIndex]),
      atrRatio: round(series.atrRatio[targetIndex]), cmf: round(series.cmf[targetIndex]),
      obv: round(series.obv[targetIndex]), cci: round(series.cci[targetIndex]),
      rsi: round(series.rsi[targetIndex]), macd: round(series.macdValue[targetIndex]),
      momentum: round(series.momentum[targetIndex]), stochastic: round(series.stochasticValue[targetIndex]),
      stochRsi: round(series.stochRsiValue[targetIndex]), smi: round(series.smiValue[targetIndex]),
    },
    warnings,
  };
}

const hamTextNumber = (value, digits = 2) => isNum(value)
  ? Number(value).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  : '—';
const hamSignedText = (value) => isNum(value) && Number(value) > 0 ? `+${hamTextNumber(value)}` : hamTextNumber(value);

/**
 * Ham çıktısını mevcut sayısal skor kartına dokunmadan okunabilir metne çevirir.
 * Bu fonksiyon bir puanlama formülü üretmez; yalnızca motorun native diagnostics
 * değerlerini ve veri kalitesi uyarılarını gösterir.
 */
export function hamScorecardTextFromResult(result) {
  if (!result) return 'Ham Dashboard için yeterli veri yok.';
  const labels = { price: 'Fiyat', momentum: 'Ana momentum', timing: 'Zamanlama', flow: 'Para akışı' };
  const familyLine = Object.entries(labels).map(([key, label]) => {
    const family = result.families[key];
    return `${label}: ${family.state} (${hamSignedText(family.balance)})`;
  }).join(' · ');
  const volumeText = {
    waiting: 'kalite penceresi bekleniyor', missing: 'hacim eksik', limited: 'hacim sınırlı', adequate: 'hacim yeterli',
  }[result.volume.status] ?? result.volume.status;
  const counts = result.evidenceCounts;
  const lines = [
    'Ham Dashboard — metin özeti',
    `Durum: ${result.stateName}`,
    `Aile karar skoru: ${hamSignedText(result.familyDecisionScore)} (-100…+100) · Karar kalitesi: ${hamTextNumber(result.decisionQuality)}/100`,
    familyLine,
    `Kanıt: ${counts.valid} geçerli · ${counts.up} yukarı / ${counts.down} aşağı · ${counts.pending} teyit bekliyor`,
    `Veri: ${volumeText} · ${result.calculationMode === 'previous_closed_bar' ? 'önceki kapanmış mum' : 'son verilen mum'}`,
  ];
  if (result.warnings.length) lines.push(`Uyarılar: ${result.warnings.join(' | ')}`);
  lines.push('Not: Bu metin Borsam’ın mevcut sayısal skoruna karışmaz; yatırım tavsiyesi değildir.');
  return lines.join('\n');
}

export function hamScorecardText(inputBars, options = {}) {
  return hamScorecardTextFromResult(hamScorecard(inputBars, options));
}
