import { describe, expect, test } from "bun:test";

import { extractHeartRatePerSecond } from "./heart-rate";

function buildSyntheticPpg(options: {
  beatsPerMinute: number;
  sampleRateHz: number;
  durationSeconds: number;
}): Float64Array {
  const beatHz = options.beatsPerMinute / 60;
  const totalSamples = options.sampleRateHz * options.durationSeconds;
  const samples = new Float64Array(totalSamples);

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / options.sampleRateHz;

    // A sharp, asymmetric pulse shape (peaked, not a plain sine) is closer to
    // a real PPG waveform's systolic upstroke than a symmetric sine would be.
    samples[i] = Math.max(0, Math.sin(2 * Math.PI * beatHz * t)) ** 4;
  }

  return samples;
}

describe("extractHeartRatePerSecond", () => {
  test("recovers a steady heart rate from a clean periodic waveform", () => {
    const sampleRateHz = 64;
    const durationSeconds = 30;
    const samples = buildSyntheticPpg({
      beatsPerMinute: 72,
      durationSeconds,
      sampleRateHz,
    });

    const heartRate = extractHeartRatePerSecond(
      samples,
      sampleRateHz,
      durationSeconds
    );

    // The very first and last seconds can fall outside every detected beat
    // interval, so the check covers the steady middle of the recording.
    // Sample-rate quantization of each detected peak's position means the
    // recovered rate is close to, not exactly, the synthetic input rate.
    for (let second = 3; second < durationSeconds - 3; second += 1) {
      expect(heartRate[second]).toBeGreaterThan(0);
      expect(Math.abs((heartRate[second] ?? 0) - 72)).toBeLessThan(3);
    }
  });

  test("reports zero where the signal never produces a plausible beat", () => {
    const sampleRateHz = 32;
    const durationSeconds = 10;
    const flatline = new Float64Array(sampleRateHz * durationSeconds).fill(0);

    const heartRate = extractHeartRatePerSecond(
      flatline,
      sampleRateHz,
      durationSeconds
    );

    for (const value of heartRate) {
      expect(value).toBe(0);
    }
  });
});
