import type { EdfAnnotation } from "../edf/annotations";

export type WakeSleepStage = "wake" | "sleep";

/**
 * Training-free wake/sleep rule for 30-second epochs from a 1 Hz heart-rate
 * series. Reproduced from the moving-threshold method described in "Using
 * Ballistocardiography for Sleep Stage Classification" (arXiv:2202.01038):
 * each epoch's threshold is the mean of the previous 3 minutes of heart rate
 * plus a scalar times their standard deviation; an epoch is asleep when more
 * than half its 1 Hz samples fall below that threshold, unless more than ten
 * of its samples are zero (signal dropout, most often from movement), in
 * which case it is awake regardless.
 *
 * The source describes the scalar as -1 while still inside the first 3
 * minutes of the recording (not enough history yet for the 95% CI band) and
 * 2 afterward; that boundary is read here as "fewer than a full 3-minute
 * window of history exists yet".
 */

const EPOCH_SECONDS = 30;
const HISTORY_WINDOW_SECONDS = 180;
const BOOTSTRAP_SCALAR = -1;
const STEADY_STATE_SCALAR = 2;
const ZERO_SAMPLES_OVERRIDE_THRESHOLD = 10;

function mean(values: Float64Array | number[]): number {
  let sum = 0;

  for (const value of values) {
    sum += value;
  }

  return values.length === 0 ? 0 : sum / values.length;
}

function standardDeviation(
  values: Float64Array | number[],
  average: number
): number {
  if (values.length === 0) {
    return 0;
  }

  let sumSquaredDiff = 0;

  for (const value of values) {
    sumSquaredDiff += (value - average) ** 2;
  }

  return Math.sqrt(sumSquaredDiff / values.length);
}

/** One adaptive threshold per second, from that second's own preceding history. */
function computeRollingThresholds(
  heartRatePerSecond: Float64Array
): Float64Array {
  const thresholds = new Float64Array(heartRatePerSecond.length);

  for (let second = 0; second < heartRatePerSecond.length; second += 1) {
    const historyStart = Math.max(0, second - HISTORY_WINDOW_SECONDS);
    const history = heartRatePerSecond.slice(historyStart, second);
    const hasFullWindow = second - historyStart >= HISTORY_WINDOW_SECONDS;
    const scalar = hasFullWindow ? STEADY_STATE_SCALAR : BOOTSTRAP_SCALAR;
    const average = mean(history);
    const deviation = standardDeviation(history, average);

    thresholds[second] = average + scalar * deviation;
  }

  return thresholds;
}

export function classifyWakeSleepEpochs(
  heartRatePerSecond: Float64Array,
  epochSeconds: number = EPOCH_SECONDS
): WakeSleepStage[] {
  const thresholds = computeRollingThresholds(heartRatePerSecond);
  const totalEpochs = Math.floor(heartRatePerSecond.length / epochSeconds);
  const stages: WakeSleepStage[] = [];

  for (let epoch = 0; epoch < totalEpochs; epoch += 1) {
    const start = epoch * epochSeconds;
    const end = start + epochSeconds;
    let zeroCount = 0;
    let belowThresholdCount = 0;

    for (let second = start; second < end; second += 1) {
      const hr = heartRatePerSecond[second] ?? 0;

      if (hr === 0) {
        zeroCount += 1;
      }

      if (hr < (thresholds[second] ?? 0)) {
        belowThresholdCount += 1;
      }
    }

    if (zeroCount > ZERO_SAMPLES_OVERRIDE_THRESHOLD) {
      stages.push("wake");
    } else {
      stages.push(belowThresholdCount > epochSeconds / 2 ? "sleep" : "wake");
    }
  }

  return stages;
}

/**
 * Maps free-text PSG stage labels to wake/sleep. Datasets spell the same
 * stage differently ("Sleep stage W" vs "W", "Sleep stage R" vs "REM"), so
 * this normalizes rather than matching one fixed vocabulary. Anything it
 * cannot confidently place (movement, unscored "?", unrecognized text)
 * returns null so the caller can leave that epoch out of comparison instead
 * of guessing.
 */
const SLEEP_STAGE_PREFIX_PATTERN = /sleep stage/i;

export function normalizeStageLabel(text: string): WakeSleepStage | null {
  const cleaned = text
    .replace(SLEEP_STAGE_PREFIX_PATTERN, "")
    .trim()
    .toUpperCase();

  if (cleaned.length === 0) {
    return null;
  }

  if (cleaned.startsWith("W")) {
    return "wake";
  }

  const sleepStageCodes = new Set([
    "1",
    "2",
    "3",
    "4",
    "N1",
    "N2",
    "N3",
    "N4",
    "R",
    "REM",
  ]);

  return sleepStageCodes.has(cleaned) ? "sleep" : null;
}

/**
 * Expands EDF+ annotations (each spanning its own onset/duration, which may
 * cover several epochs at once) into one wake/sleep/null value per epoch, so
 * predicted and actual stages line up index-for-index.
 */
export function mapAnnotationsToEpochs(
  annotations: EdfAnnotation[],
  totalEpochs: number,
  epochSeconds: number = EPOCH_SECONDS
): (WakeSleepStage | null)[] {
  return Array.from({ length: totalEpochs }, (_, epoch) => {
    const midpointSeconds = epoch * epochSeconds + epochSeconds / 2;
    const covering = annotations.find((annotation) => {
      const durationSeconds = annotation.durationSeconds ?? epochSeconds;

      return (
        midpointSeconds >= annotation.onsetSeconds &&
        midpointSeconds < annotation.onsetSeconds + durationSeconds
      );
    });

    return covering ? normalizeStageLabel(covering.text) : null;
  });
}

/** Share of epochs with a real label where the prediction matched it, or null if none had one. */
export function computeAgreementRatio(
  predicted: WakeSleepStage[],
  actual: (WakeSleepStage | null)[]
): number | null {
  let scoredCount = 0;
  let matchCount = 0;

  for (let i = 0; i < actual.length; i += 1) {
    if (actual[i] === null) {
      continue;
    }

    scoredCount += 1;

    if (predicted[i] === actual[i]) {
      matchCount += 1;
    }
  }

  return scoredCount === 0 ? null : matchCount / scoredCount;
}
