/**
 * Parses EDF+ "Time-stamped Annotations Lists" (TAL) out of the raw bytes of
 * an "EDF Annotations" signal.
 *
 * Layout (EDF+ specification): the byte stream is a sequence of TALs, each
 * terminated by 0x00 and padded with extra 0x00 up to the signal's fixed
 * width. A TAL is `onset[0x15duration]0x14(text0x14)*0x00`: an onset in
 * seconds (ASCII, optionally signed), an optional duration introduced by
 * 0x15, then 0x14-separated annotation text(s). The very first TAL in the
 * file is a timekeeping TAL with no annotation text and is skipped.
 */

export interface EdfAnnotation {
  durationSeconds: number | null;
  onsetSeconds: number;
  text: string;
}

const TAL_TERMINATOR = "\x00";
const DURATION_MARKER = "\x15";
const FIELD_SEPARATOR = "\x14";

export function parseAnnotations(rawBytes: Uint8Array): EdfAnnotation[] {
  const text = new TextDecoder("windows-1252").decode(rawBytes);
  const tals = text.split(TAL_TERMINATOR).filter((tal) => tal.length > 0);
  const annotations: EdfAnnotation[] = [];

  for (const tal of tals) {
    const segments = tal.split(FIELD_SEPARATOR);
    const onsetField = segments[0] ?? "";
    const [onsetPart, durationPart] = onsetField.split(DURATION_MARKER);
    const onsetSeconds = Number.parseFloat(onsetPart ?? "");

    if (!Number.isFinite(onsetSeconds)) {
      continue;
    }

    const durationSeconds =
      durationPart === undefined ? null : Number.parseFloat(durationPart);
    const annotationTexts = segments.slice(1).filter((part) => part.length > 0);

    // A pure timekeeping TAL has no annotation text at all; it marks a data
    // record's start time and carries no sleep-stage information.
    for (const annotationText of annotationTexts) {
      annotations.push({
        durationSeconds:
          durationSeconds !== null && Number.isFinite(durationSeconds)
            ? durationSeconds
            : null,
        onsetSeconds,
        text: annotationText,
      });
    }
  }

  return annotations;
}
