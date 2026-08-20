/**
 * Turns a raw PPG waveform into a 1 Hz heart-rate series.
 *
 * This is ordinary pulse-peak detection (smooth, remove baseline wander,
 * pick local maxima with a minimum refractory distance), not a published
 * algorithm in its own right — the published, training-free part this
 * project applies as-is is the wake/sleep epoch rule in
 * `../classification/wake-sleep.ts`, which only needs *some* per-second heart
 * rate as input. A missing or unreliable beat becomes `0` for a second
 * rather than a guess, which is what lets the classifier's own "too many
 * zero samples" rule treat that second as movement/dropout.
 */

const SMOOTH_WINDOW_SECONDS = 0.05;
const BASELINE_WINDOW_SECONDS = 0.75;
const MIN_PEAK_DISTANCE_SECONDS = 0.3;
const THRESHOLD_WINDOW_SECONDS = 2;
const THRESHOLD_FRACTION_OF_ROLLING_MAX = 0.35;
/** Beat intervals slower than this cannot be a real consecutive heartbeat pair. */
const MAX_PLAUSIBLE_IBI_SECONDS = 3;

/** Causal moving average: only samples up to and including `i`. */
function causalMovingAverage(
  samples: Float64Array,
  windowSize: number
): Float64Array {
  const out = new Float64Array(samples.length);
  let sum = 0;

  for (let i = 0; i < samples.length; i += 1) {
    sum += samples[i] ?? 0;

    if (i >= windowSize) {
      sum -= samples[i - windowSize] ?? 0;
    }

    const countInWindow = Math.min(i + 1, windowSize);

    out[i] = sum / countInWindow;
  }

  return out;
}

/**
 * One rolling max per index: the highest value within `windowSize` samples up
 * to and including that index. A monotonic deque of indices (highest value
 * at the front) keeps this O(n) total rather than O(n · windowSize) — with an
 * overnight recording at even a modest sample rate, rescanning the whole
 * window at every sample was enough extra work to risk a server request
 * timeout.
 */
function computeCausalRollingMax(
  values: Float64Array,
  windowSize: number
): Float64Array {
  const result = new Float64Array(values.length);
  const dequeIndices = new Int32Array(values.length);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < values.length; i += 1) {
    const value = values[i] ?? 0;

    while (tail > head && (values[dequeIndices[tail - 1] ?? 0] ?? 0) <= value) {
      tail -= 1;
    }

    dequeIndices[tail] = i;
    tail += 1;

    while ((dequeIndices[head] ?? 0) < i - windowSize) {
      head += 1;
    }

    result[i] = values[dequeIndices[head] ?? 0] ?? 0;
  }

  return result;
}

/**
 * Records a candidate peak, unless it falls inside the refractory distance of
 * the last accepted one — then it is the same beat detected twice (e.g. the
 * systolic peak and a dicrotic notch), and only the larger of the two survives.
 */
function acceptPeak(
  peaks: number[],
  index: number,
  value: number,
  detrended: Float64Array,
  minPeakDistance: number
): void {
  const lastPeak = peaks.at(-1);

  if (lastPeak === undefined || index - lastPeak >= minPeakDistance) {
    peaks.push(index);

    return;
  }

  if (value > (detrended[lastPeak] ?? 0)) {
    peaks[peaks.length - 1] = index;
  }
}

function buildDetrendedSignal(
  samples: Float64Array,
  smoothWindow: number,
  baselineWindow: number
): Float64Array {
  const smoothed = causalMovingAverage(samples, smoothWindow);
  const baseline = causalMovingAverage(smoothed, baselineWindow);
  const detrended = new Float64Array(samples.length);

  for (let i = 0; i < samples.length; i += 1) {
    detrended[i] = (smoothed[i] ?? 0) - (baseline[i] ?? 0);
  }

  return detrended;
}

function detectPeakSampleIndices(
  samples: Float64Array,
  sampleRateHz: number
): number[] {
  const smoothWindow = Math.max(
    1,
    Math.round(sampleRateHz * SMOOTH_WINDOW_SECONDS)
  );
  const baselineWindow = Math.max(
    smoothWindow + 1,
    Math.round(sampleRateHz * BASELINE_WINDOW_SECONDS)
  );
  const minPeakDistance = Math.max(
    1,
    Math.round(sampleRateHz * MIN_PEAK_DISTANCE_SECONDS)
  );
  const thresholdWindow = Math.max(
    1,
    Math.round(sampleRateHz * THRESHOLD_WINDOW_SECONDS)
  );

  const detrended = buildDetrendedSignal(samples, smoothWindow, baselineWindow);
  const rollingMax = computeCausalRollingMax(detrended, thresholdWindow);
  const peaks: number[] = [];

  for (let i = 1; i < detrended.length - 1; i += 1) {
    const current = detrended[i] ?? 0;
    const previous = detrended[i - 1] ?? 0;
    const next = detrended[i + 1] ?? 0;
    const isLocalMax = current > previous && current >= next;

    if (!isLocalMax) {
      continue;
    }

    // The window can be entirely negative (still below baseline), and the
    // original per-index scan never let that floor drop under 0 either.
    const rollingMaxAtI = Math.max(0, rollingMax[i] ?? 0);
    const clearsThreshold =
      current > 0 &&
      current >= rollingMaxAtI * THRESHOLD_FRACTION_OF_ROLLING_MAX;

    if (clearsThreshold) {
      acceptPeak(peaks, i, current, detrended, minPeakDistance);
    }
  }

  return peaks;
}

/**
 * Builds one heart-rate value per second, `0` where no beat reliably
 * completed. `durationSeconds` is the caller's own count (from the EDF
 * header), not derived from the PPG signal, so a series always covers the
 * full recording even if the last second has no completed beat.
 */
export function extractHeartRatePerSecond(
  samples: Float64Array,
  sampleRateHz: number,
  durationSeconds: number
): Float64Array {
  const peakIndices = detectPeakSampleIndices(samples, sampleRateHz);
  const peakTimesSeconds = peakIndices.map((index) => index / sampleRateHz);
  const heartRatePerSecond = new Float64Array(durationSeconds);

  for (let beat = 0; beat < peakTimesSeconds.length - 1; beat += 1) {
    const intervalStart = peakTimesSeconds[beat] ?? 0;
    const intervalEnd = peakTimesSeconds[beat + 1] ?? 0;
    const ibiSeconds = intervalEnd - intervalStart;

    if (ibiSeconds <= 0 || ibiSeconds > MAX_PLAUSIBLE_IBI_SECONDS) {
      continue;
    }

    const bpm = 60 / ibiSeconds;
    const firstSecond = Math.floor(intervalStart);
    const lastSecond = Math.min(
      Math.ceil(intervalEnd) - 1,
      durationSeconds - 1
    );

    for (
      let second = Math.max(0, firstSecond);
      second <= lastSecond;
      second += 1
    ) {
      heartRatePerSecond[second] = bpm;
    }
  }

  return heartRatePerSecond;
}
