/**
 * Parses the fixed-layout EDF/EDF+ header. Field offsets and widths are the
 * ones the EDF specification (Kemp & Olivan, 2003) defines; EDF+ reuses the
 * same 256-byte-per-signal layout and only narrows what a few fields mean.
 */

const GENERAL_HEADER_BYTES = 256;
const SIGNAL_HEADER_FIELD_BYTES = {
  digitalMax: 8,
  digitalMin: 8,
  label: 16,
  physicalDimension: 8,
  physicalMax: 8,
  physicalMin: 8,
  prefiltering: 80,
  reserved: 32,
  samplesPerRecord: 8,
  transducerType: 80,
} as const;

export interface EdfSignalHeader {
  digitalMax: number;
  digitalMin: number;
  label: string;
  physicalMax: number;
  physicalMin: number;
  samplesPerRecord: number;
}

export interface EdfHeader {
  /** Byte offset where the first data record begins. */
  dataRecordsOffset: number;
  numberOfDataRecords: number;
  recordDurationSeconds: number;
  /** Total bytes in one data record, across all signals. */
  recordSizeBytes: number;
  signals: EdfSignalHeader[];
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return new TextDecoder("windows-1252")
    .decode(bytes.subarray(offset, offset + length))
    .trim();
}

function readAsciiNumber(
  bytes: Uint8Array,
  offset: number,
  length: number
): number {
  return Number(readAscii(bytes, offset, length));
}

/**
 * Reads one field across every signal at once, matching how EDF lays the
 * header out: all labels first, then all transducer types, and so on, rather
 * than one signal's fields grouped together.
 */
function readPerSignalField(
  bytes: Uint8Array,
  fieldOffset: number,
  fieldWidth: number,
  signalCount: number
): string[] {
  return Array.from({ length: signalCount }, (_, index) =>
    readAscii(bytes, fieldOffset + index * fieldWidth, fieldWidth)
  );
}

export function parseEdfHeader(bytes: Uint8Array): EdfHeader {
  const signalCount = readAsciiNumber(bytes, 252, 4);
  const numberOfDataRecords = readAsciiNumber(bytes, 236, 8);
  const recordDurationSeconds = readAsciiNumber(bytes, 244, 8);

  let fieldOffset = GENERAL_HEADER_BYTES;
  const labels = readPerSignalField(
    bytes,
    fieldOffset,
    SIGNAL_HEADER_FIELD_BYTES.label,
    signalCount
  );

  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.label * signalCount;
  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.transducerType * signalCount;
  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.physicalDimension * signalCount;

  const physicalMins = readPerSignalField(
    bytes,
    fieldOffset,
    SIGNAL_HEADER_FIELD_BYTES.physicalMin,
    signalCount
  );

  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.physicalMin * signalCount;

  const physicalMaxes = readPerSignalField(
    bytes,
    fieldOffset,
    SIGNAL_HEADER_FIELD_BYTES.physicalMax,
    signalCount
  );

  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.physicalMax * signalCount;

  const digitalMins = readPerSignalField(
    bytes,
    fieldOffset,
    SIGNAL_HEADER_FIELD_BYTES.digitalMin,
    signalCount
  );

  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.digitalMin * signalCount;

  const digitalMaxes = readPerSignalField(
    bytes,
    fieldOffset,
    SIGNAL_HEADER_FIELD_BYTES.digitalMax,
    signalCount
  );

  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.digitalMax * signalCount;
  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.prefiltering * signalCount;

  const samplesPerRecords = readPerSignalField(
    bytes,
    fieldOffset,
    SIGNAL_HEADER_FIELD_BYTES.samplesPerRecord,
    signalCount
  );

  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.samplesPerRecord * signalCount;
  fieldOffset += SIGNAL_HEADER_FIELD_BYTES.reserved * signalCount;

  const signals: EdfSignalHeader[] = labels.map((label, index) => ({
    digitalMax: Number(digitalMaxes[index]),
    digitalMin: Number(digitalMins[index]),
    label,
    physicalMax: Number(physicalMaxes[index]),
    physicalMin: Number(physicalMins[index]),
    samplesPerRecord: Number(samplesPerRecords[index]),
  }));

  const recordSizeBytes =
    signals.reduce((sum, signal) => sum + signal.samplesPerRecord, 0) * 2;

  // `numberOfDataRecords` is legitimately -1 in some EDF+ writers ("unknown
  // count"); the remaining file size is the only reliable source then.
  const actualNumberOfDataRecords =
    numberOfDataRecords >= 0
      ? numberOfDataRecords
      : Math.floor((bytes.length - fieldOffset) / recordSizeBytes);

  return {
    dataRecordsOffset: fieldOffset,
    numberOfDataRecords: actualNumberOfDataRecords,
    recordDurationSeconds,
    recordSizeBytes,
    signals,
  };
}

export function findSignalIndex(
  header: EdfHeader,
  predicate: (label: string) => boolean
): number {
  return header.signals.findIndex((signal) => predicate(signal.label));
}

const PPG_LABEL_PATTERN = /pleth|ppg/i;
const ANNOTATIONS_LABEL = "EDF Annotations";

export function findPpgSignalIndex(header: EdfHeader): number {
  return findSignalIndex(header, (label) => PPG_LABEL_PATTERN.test(label));
}

export function findAnnotationsSignalIndex(header: EdfHeader): number {
  return findSignalIndex(header, (label) => label === ANNOTATIONS_LABEL);
}
