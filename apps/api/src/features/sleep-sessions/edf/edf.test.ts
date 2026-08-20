import { describe, expect, test } from "bun:test";

import { parseAnnotations } from "./annotations";
import {
  findAnnotationsSignalIndex,
  findPpgSignalIndex,
  parseEdfHeader,
} from "./header";
import { extractPhysicalSignal, extractRawSignalBytes } from "./signal";
import { buildTestEdfPlusFile } from "./test-support";

describe("parseEdfHeader", () => {
  test("reads signal count, record layout, and per-signal fields", () => {
    const file = buildTestEdfPlusFile({
      annotations: [],
      numberOfDataRecords: 3,
      ppgSampleRateHz: 10,
      ppgSamples: new Array(30).fill(0),
    });

    const header = parseEdfHeader(file);

    expect(header.numberOfDataRecords).toBe(3);
    expect(header.recordDurationSeconds).toBe(1);
    expect(header.signals).toHaveLength(2);
    expect(header.signals[0]?.label).toBe("Pleth");
    expect(header.signals[0]?.samplesPerRecord).toBe(10);
    expect(header.signals[1]?.label).toBe("EDF Annotations");
  });

  test("locates the PPG and annotations signals by label", () => {
    const file = buildTestEdfPlusFile({
      annotations: [],
      numberOfDataRecords: 1,
      ppgSampleRateHz: 10,
      ppgSamples: new Array(10).fill(0),
    });

    const header = parseEdfHeader(file);

    expect(findPpgSignalIndex(header)).toBe(0);
    expect(findAnnotationsSignalIndex(header)).toBe(1);
  });

  test("reports no match when a file has no PPG-labelled signal", () => {
    const file = buildTestEdfPlusFile({
      annotations: [],
      numberOfDataRecords: 1,
      ppgSampleRateHz: 10,
      ppgSamples: new Array(10).fill(0),
    });
    const header = parseEdfHeader(file);
    const [ppgSignal] = header.signals;

    if (!ppgSignal) {
      throw new Error("Expected a PPG signal at index 0");
    }

    ppgSignal.label = "ECG";

    expect(findPpgSignalIndex(header)).toBe(-1);
  });
});

describe("extractPhysicalSignal", () => {
  test("recovers physical values across multiple data records", () => {
    const samples = [-1, -0.5, 0, 0.5, 1, 0.25, -0.25, 0.75, -0.75, 1];
    const file = buildTestEdfPlusFile({
      annotations: [],
      numberOfDataRecords: 2,
      ppgSampleRateHz: 5,
      ppgSamples: samples,
    });

    const header = parseEdfHeader(file);
    const ppgIndex = findPpgSignalIndex(header);
    const { samples: recovered, sampleRateHz } = extractPhysicalSignal(
      file,
      header,
      ppgIndex
    );

    expect(sampleRateHz).toBe(5);
    expect(recovered).toHaveLength(10);

    for (let i = 0; i < samples.length; i += 1) {
      expect(recovered[i]).toBeCloseTo(samples[i] ?? 0, 3);
    }
  });
});

describe("annotations round trip", () => {
  test("extracts sleep-stage TALs written across the file's data records", () => {
    const file = buildTestEdfPlusFile({
      annotations: [
        { durationSeconds: 30, onsetSeconds: 0, text: "Sleep stage W" },
        { durationSeconds: 30, onsetSeconds: 30, text: "Sleep stage 2" },
        { durationSeconds: 60, onsetSeconds: 60, text: "Sleep stage R" },
      ],
      numberOfDataRecords: 1,
      ppgSampleRateHz: 10,
      ppgSamples: new Array(10).fill(0),
    });

    const header = parseEdfHeader(file);
    const annotationsIndex = findAnnotationsSignalIndex(header);
    const rawBytes = extractRawSignalBytes(file, header, annotationsIndex);
    const annotations = parseAnnotations(rawBytes);

    expect(annotations).toEqual([
      { durationSeconds: 30, onsetSeconds: 0, text: "Sleep stage W" },
      { durationSeconds: 30, onsetSeconds: 30, text: "Sleep stage 2" },
      { durationSeconds: 60, onsetSeconds: 60, text: "Sleep stage R" },
    ]);
  });
});
