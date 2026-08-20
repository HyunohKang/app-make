import type { EdfHeader } from "./header";

export interface ExtractedSignal {
  sampleRateHz: number;
  samples: Float64Array;
}

/**
 * Reads every data record's slice for one signal and returns its physical
 * (real-unit) values. EDF interleaves signals within a record — record 0
 * holds all of signal 0's samples, then all of signal 1's, and so on, then
 * record 1 repeats the same layout — so this walks record by record rather
 * than assuming one signal's samples are contiguous across the whole file.
 */
export function extractPhysicalSignal(
  bytes: Uint8Array,
  header: EdfHeader,
  signalIndex: number
): ExtractedSignal {
  const signal = header.signals[signalIndex];

  if (!signal) {
    throw new RangeError(`No signal at index ${signalIndex}`);
  }

  const digitalRange = signal.digitalMax - signal.digitalMin;
  const physicalRange = signal.physicalMax - signal.physicalMin;
  const scale = digitalRange === 0 ? 1 : physicalRange / digitalRange;

  const samples = new Float64Array(
    header.numberOfDataRecords * signal.samplesPerRecord
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byteOffsetWithinRecordForSignal = header.signals
    .slice(0, signalIndex)
    .reduce(
      (sum, precedingSignal) => sum + precedingSignal.samplesPerRecord * 2,
      0
    );

  let writeIndex = 0;

  for (let record = 0; record < header.numberOfDataRecords; record += 1) {
    const recordStart =
      header.dataRecordsOffset + record * header.recordSizeBytes;
    const signalStart = recordStart + byteOffsetWithinRecordForSignal;

    for (let i = 0; i < signal.samplesPerRecord; i += 1) {
      const digital = view.getInt16(signalStart + i * 2, true);

      samples[writeIndex] =
        signal.physicalMin + (digital - signal.digitalMin) * scale;
      writeIndex += 1;
    }
  }

  return {
    sampleRateHz: signal.samplesPerRecord / header.recordDurationSeconds,
    samples,
  };
}

/**
 * Reads every data record's raw bytes for one signal without digital-to-
 * physical scaling. The EDF+ "EDF Annotations" signal stores ASCII text
 * (time-stamped annotation lists), not a physical measurement, so scaling it
 * as a normal signal would corrupt the text.
 */
export function extractRawSignalBytes(
  bytes: Uint8Array,
  header: EdfHeader,
  signalIndex: number
): Uint8Array {
  const signal = header.signals[signalIndex];

  if (!signal) {
    throw new RangeError(`No signal at index ${signalIndex}`);
  }

  const bytesPerRecordForSignal = signal.samplesPerRecord * 2;
  const out = new Uint8Array(
    bytesPerRecordForSignal * header.numberOfDataRecords
  );
  const byteOffsetWithinRecordForSignal = header.signals
    .slice(0, signalIndex)
    .reduce(
      (sum, precedingSignal) => sum + precedingSignal.samplesPerRecord * 2,
      0
    );

  for (let record = 0; record < header.numberOfDataRecords; record += 1) {
    const recordStart =
      header.dataRecordsOffset + record * header.recordSizeBytes;
    const signalStart = recordStart + byteOffsetWithinRecordForSignal;

    out.set(
      bytes.subarray(signalStart, signalStart + bytesPerRecordForSignal),
      record * bytesPerRecordForSignal
    );
  }

  return out;
}
