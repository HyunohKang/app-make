import { parseAnnotations } from "../edf/annotations";
import {
  findAnnotationsSignalIndex,
  findPpgSignalIndex,
  parseEdfHeader,
} from "../edf/header";
import { extractPhysicalSignal, extractRawSignalBytes } from "../edf/signal";
import { extractHeartRatePerSecond } from "../ppg/heart-rate";
import {
  classifyWakeSleepEpochs,
  computeAgreementRatio,
  mapAnnotationsToEpochs,
  type WakeSleepStage,
} from "./wake-sleep";

export type ProcessedEdfFile =
  | {
      ok: true;
      predictedStages: WakeSleepStage[];
      actualStages: (WakeSleepStage | null)[];
      agreementRatio: number | null;
    }
  | { ok: false; errorReason: string };

function describeMissingSignals(
  ppgFound: boolean,
  annotationsFound: boolean
): string {
  if (!(ppgFound || annotationsFound)) {
    return "PPG 채널과 수면단계 레이블 채널을 찾을 수 없습니다.";
  }

  if (!ppgFound) {
    return "PPG 채널을 찾을 수 없습니다.";
  }

  return "수면단계 레이블 채널을 찾을 수 없습니다.";
}

/** Parses one EDF+ file's PPG and label channels into predicted vs. actual wake/sleep epochs. */
export function processEdfFile(bytes: Uint8Array): ProcessedEdfFile {
  let header: ReturnType<typeof parseEdfHeader>;

  try {
    header = parseEdfHeader(bytes);
  } catch {
    return { errorReason: "EDF 파일을 읽을 수 없습니다.", ok: false };
  }

  const ppgSignalIndex = findPpgSignalIndex(header);
  const annotationsSignalIndex = findAnnotationsSignalIndex(header);

  if (ppgSignalIndex === -1 || annotationsSignalIndex === -1) {
    return {
      errorReason: describeMissingSignals(
        ppgSignalIndex !== -1,
        annotationsSignalIndex !== -1
      ),
      ok: false,
    };
  }

  const { samples, sampleRateHz } = extractPhysicalSignal(
    bytes,
    header,
    ppgSignalIndex
  );

  // A signal header with samplesPerRecord 0 (or a record duration of 0)
  // passes the label check above but leaves nothing to classify.
  if (!(sampleRateHz > 0) || samples.length === 0) {
    return { errorReason: "PPG 신호를 읽을 수 없습니다.", ok: false };
  }

  const durationSeconds = Math.floor(samples.length / sampleRateHz);
  const heartRatePerSecond = extractHeartRatePerSecond(
    samples,
    sampleRateHz,
    durationSeconds
  );
  const predictedStages = classifyWakeSleepEpochs(heartRatePerSecond);

  // A recording under one epoch long produces zero epochs. Checked before
  // mapping labels so that case is reported for what it is, rather than as
  // "every label was unparseable" on an empty array.
  if (predictedStages.length === 0) {
    return {
      errorReason: "녹음 길이가 30초보다 짧아 분류할 수 없습니다.",
      ok: false,
    };
  }

  const annotationsRawBytes = extractRawSignalBytes(
    bytes,
    header,
    annotationsSignalIndex
  );
  const annotations = parseAnnotations(annotationsRawBytes);
  const actualStages = mapAnnotationsToEpochs(
    annotations,
    predictedStages.length
  );

  if (actualStages.every((stage) => stage === null)) {
    return {
      errorReason: "수면단계 레이블 값을 해석할 수 없습니다.",
      ok: false,
    };
  }

  return {
    actualStages,
    agreementRatio: computeAgreementRatio(predictedStages, actualStages),
    ok: true,
    predictedStages,
  };
}
