/**
 * Builds a minimal synthetic EDF+ file for tests: one PPG-labelled signal and
 * one "EDF Annotations" signal carrying sleep-stage TALs. Real research
 * datasets are access-restricted, so this is what the parser tests exercise
 * against instead.
 */

const SIGNAL_HEADER_BYTES_PER_SIGNAL = 256;

function writeAscii(
  bytes: Uint8Array,
  offset: number,
  length: number,
  value: string
): void {
  const padded = value.slice(0, length).padEnd(length, " ");

  bytes.set(new TextEncoder().encode(padded), offset);
}

export interface TestAnnotationSpec {
  durationSeconds?: number;
  onsetSeconds: number;
  text: string;
}

export function buildTestEdfPlusFile(options: {
  recordDurationSeconds?: number;
  numberOfDataRecords: number;
  ppgSampleRateHz: number;
  ppgSamples: number[];
  annotations: TestAnnotationSpec[];
  annotationsSamplesPerRecord?: number;
}): Uint8Array {
  const recordDurationSeconds = options.recordDurationSeconds ?? 1;
  const ppgSamplesPerRecord = options.ppgSampleRateHz * recordDurationSeconds;
  const annotationsSamplesPerRecord = options.annotationsSamplesPerRecord ?? 60;
  const signalCount = 2;
  const headerBytes = 256 + SIGNAL_HEADER_BYTES_PER_SIGNAL * signalCount;
  const recordSizeBytes =
    (ppgSamplesPerRecord + annotationsSamplesPerRecord) * 2;
  const bytes = new Uint8Array(
    headerBytes + recordSizeBytes * options.numberOfDataRecords
  );

  const ppgDigitalMin = -32_768;
  const ppgDigitalMax = 32_767;
  const ppgPhysicalMin = -1;
  const ppgPhysicalMax = 1;

  writeAscii(bytes, 0, 8, "0");
  writeAscii(bytes, 192, 44, "EDF+C");
  writeAscii(bytes, 236, 8, String(options.numberOfDataRecords));
  writeAscii(bytes, 244, 8, String(recordDurationSeconds));
  writeAscii(bytes, 252, 4, String(signalCount));

  let offset = 256;

  writeAscii(bytes, offset, 16, "Pleth");
  writeAscii(bytes, offset + 16, 16, "EDF Annotations");
  offset += 16 * signalCount;
  offset += 80 * signalCount; // transducer type, unused by the parser
  offset += 8 * signalCount; // physical dimension, unused by the parser

  writeAscii(bytes, offset, 8, String(ppgPhysicalMin));
  writeAscii(bytes, offset + 8, 8, "-1");
  offset += 8 * signalCount;

  writeAscii(bytes, offset, 8, String(ppgPhysicalMax));
  writeAscii(bytes, offset + 8, 8, "1");
  offset += 8 * signalCount;

  writeAscii(bytes, offset, 8, String(ppgDigitalMin));
  writeAscii(bytes, offset + 8, 8, "-32768");
  offset += 8 * signalCount;

  writeAscii(bytes, offset, 8, String(ppgDigitalMax));
  writeAscii(bytes, offset + 8, 8, "32767");
  offset += 8 * signalCount;

  offset += 80 * signalCount; // prefiltering, unused by the parser

  writeAscii(bytes, offset, 8, String(ppgSamplesPerRecord));
  writeAscii(bytes, offset + 8, 8, String(annotationsSamplesPerRecord));
  offset += 8 * signalCount;

  const view = new DataView(bytes.buffer);
  const scale =
    (ppgDigitalMax - ppgDigitalMin) / (ppgPhysicalMax - ppgPhysicalMin);
  let sampleIndex = 0;

  const encoder = new TextEncoder();
  const talText = options.annotations
    .map((annotation) => {
      const durationPart =
        annotation.durationSeconds === undefined
          ? ""
          : `\x15${annotation.durationSeconds}`;

      return `+${annotation.onsetSeconds}${durationPart}\x14${annotation.text}\x14\x00`;
    })
    .join("");
  const talBytes = encoder.encode(talText);

  for (let record = 0; record < options.numberOfDataRecords; record += 1) {
    const recordStart = headerBytes + record * recordSizeBytes;

    for (let i = 0; i < ppgSamplesPerRecord; i += 1) {
      const physical = options.ppgSamples[sampleIndex] ?? 0;

      sampleIndex += 1;

      const digital = Math.round(
        ppgDigitalMin + (physical - ppgPhysicalMin) * scale
      );

      view.setInt16(recordStart + i * 2, digital, true);
    }

    if (record === 0) {
      const annotationsStart = recordStart + ppgSamplesPerRecord * 2;
      const available = annotationsSamplesPerRecord * 2;

      bytes.set(
        talBytes.subarray(0, Math.min(talBytes.length, available)),
        annotationsStart
      );
    }
  }

  return bytes;
}
