import { describe, expect, test } from "bun:test";

import type { EdfAnnotation } from "../edf/annotations";
import {
  classifyWakeSleepEpochs,
  computeAgreementRatio,
  mapAnnotationsToEpochs,
  normalizeStageLabel,
} from "./wake-sleep";

describe("classifyWakeSleepEpochs", () => {
  test("stays awake through a long, perfectly steady heart rate", () => {
    const heartRatePerSecond = new Float64Array(600).fill(70);

    const stages = classifyWakeSleepEpochs(heartRatePerSecond);

    expect(stages).toHaveLength(20);
    expect(stages.every((stage) => stage === "wake")).toBe(true);
  });

  test("marks an epoch asleep once heart rate drops well below its recent history", () => {
    const heartRatePerSecond = new Float64Array(240).fill(70);

    // Seconds 210..239 (the last epoch) drop well under the steady 70 bpm
    // history built up over the preceding 3.5 minutes.
    for (let second = 210; second < 240; second += 1) {
      heartRatePerSecond[second] = 50;
    }

    const stages = classifyWakeSleepEpochs(heartRatePerSecond);

    expect(stages.at(-1)).toBe("sleep");
    expect(stages[0]).toBe("wake");
  });

  test("treats an epoch with heavy signal dropout as awake regardless of the threshold", () => {
    const heartRatePerSecond = new Float64Array(240).fill(70);

    for (let second = 210; second < 240; second += 1) {
      heartRatePerSecond[second] = second < 225 ? 0 : 50;
    }

    const stages = classifyWakeSleepEpochs(heartRatePerSecond);

    // 15 zero samples exceeds the 10-sample override, so this reads as awake
    // even though the non-zero samples alone would read as asleep.
    expect(stages.at(-1)).toBe("wake");
  });
});

describe("normalizeStageLabel", () => {
  test.each([
    ["Sleep stage W", "wake"],
    ["W", "wake"],
    ["Sleep stage 1", "sleep"],
    ["Sleep stage 2", "sleep"],
    ["Sleep stage 3", "sleep"],
    ["Sleep stage 4", "sleep"],
    ["Sleep stage R", "sleep"],
    ["REM", "sleep"],
    ["N2", "sleep"],
  ] as const)("maps %s to %s", (input, expected) => {
    expect(normalizeStageLabel(input)).toBe(expected);
  });

  test.each(["Sleep stage ?", "Movement time", "M", ""])(
    "leaves %s unscored",
    (input) => {
      expect(normalizeStageLabel(input)).toBeNull();
    }
  );
});

describe("mapAnnotationsToEpochs", () => {
  test("expands a single long annotation across every epoch it covers", () => {
    const annotations: EdfAnnotation[] = [
      { durationSeconds: 90, onsetSeconds: 0, text: "Sleep stage W" },
      { durationSeconds: 30, onsetSeconds: 90, text: "Sleep stage 2" },
    ];

    const stages = mapAnnotationsToEpochs(annotations, 4);

    expect(stages).toEqual(["wake", "wake", "wake", "sleep"]);
  });

  test("leaves an epoch with no covering annotation as null", () => {
    const annotations: EdfAnnotation[] = [
      { durationSeconds: 30, onsetSeconds: 0, text: "Sleep stage W" },
    ];

    const stages = mapAnnotationsToEpochs(annotations, 3);

    expect(stages).toEqual(["wake", null, null]);
  });
});

describe("computeAgreementRatio", () => {
  test("scores only epochs with a real label", () => {
    const predicted = ["wake", "sleep", "sleep", "wake"] as const;
    const actual = ["wake", "wake", "sleep", null] as const;

    expect(computeAgreementRatio([...predicted], [...actual])).toBeCloseTo(
      2 / 3,
      5
    );
  });

  test("returns null when no epoch has a real label", () => {
    expect(computeAgreementRatio(["wake", "sleep"], [null, null])).toBeNull();
  });
});
