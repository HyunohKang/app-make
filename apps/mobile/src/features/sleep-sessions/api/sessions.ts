import { getMobileEnv } from "@env";
import type { Database } from "@repo/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

export type WakeSleepStage = "wake" | "sleep";

export interface SleepSession {
  actualStages: (WakeSleepStage | null)[] | null;
  agreementRatio: number | null;
  createdAt: string;
  errorReason: string | null;
  id: string;
  participantId: string;
  predictedStages: WakeSleepStage[] | null;
  sourceFilename: string;
  status: "completed" | "failed";
}

const SESSION_COLUMNS =
  "id, participant_id, source_filename, status, predicted_stages, actual_stages, agreement_ratio, error_reason, created_at";

interface SleepSessionRow {
  actual_stages: unknown;
  agreement_ratio: number | null;
  created_at: string;
  error_reason: string | null;
  id: string;
  participant_id: string;
  predicted_stages: unknown;
  source_filename: string;
  status: string;
}

function toSleepSession(row: SleepSessionRow): SleepSession {
  return {
    actualStages:
      (row.actual_stages as (WakeSleepStage | null)[] | null) ?? null,
    agreementRatio: row.agreement_ratio,
    createdAt: row.created_at,
    errorReason: row.error_reason,
    id: row.id,
    participantId: row.participant_id,
    predictedStages: (row.predicted_stages as WakeSleepStage[] | null) ?? null,
    sourceFilename: row.source_filename,
    status: row.status === "completed" ? "completed" : "failed",
  };
}

export async function readSessions(
  client: SupabaseClient<Database>,
  participantId: string
): Promise<SleepSession[]> {
  const { data, error } = await client
    .from("sleep_sessions")
    .select(SESSION_COLUMNS)
    .eq("participant_id", participantId)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return (data ?? []).map((row) => toSleepSession(row as SleepSessionRow));
}

export async function readSession(
  client: SupabaseClient<Database>,
  sessionId: string
): Promise<SleepSession> {
  const { data, error } = await client
    .from("sleep_sessions")
    .select(SESSION_COLUMNS)
    .eq("id", sessionId)
    .single();

  if (error || !data) {
    throw error ?? new Error("세션을 찾을 수 없습니다");
  }

  return toSleepSession(data as SleepSessionRow);
}

export async function deleteSession(
  client: SupabaseClient<Database>,
  sessionId: string
): Promise<void> {
  const { error } = await client
    .from("sleep_sessions")
    .delete()
    .eq("id", sessionId);

  if (error) {
    throw error;
  }
}

export interface EdfFileToUpload {
  mimeType?: string | null;
  name: string;
  uri: string;
}

const TRAILING_SLASHES = /\/+$/;
const UPLOAD_PATH = "/sleep-sessions";

/**
 * Uploads one EDF file for a participant to `apps/api`, which parses,
 * classifies, and stores the result in the same request — see
 * docs/specs/ppg-sleep-stage-classification/spec.md.
 */
export async function uploadEdfFile(
  accessToken: string,
  participantId: string,
  file: EdfFileToUpload
): Promise<SleepSession> {
  const { EXPO_PUBLIC_API_URL: baseUrl } = getMobileEnv();
  const formData = new FormData();

  formData.append("participantId", participantId);
  // React Native's fetch recognizes this `{ uri, name, type }` shape as a file
  // part; it is not a real Blob, so the cast is the documented escape hatch
  // rather than a type mismatch to fix.
  formData.append("file", {
    name: file.name,
    type: file.mimeType ?? "application/octet-stream",
    uri: file.uri,
  } as unknown as Blob);

  const response = await fetch(
    `${baseUrl.replace(TRAILING_SLASHES, "")}${UPLOAD_PATH}`,
    {
      body: formData,
      headers: { Authorization: `Bearer ${accessToken}` },
      method: "POST",
    }
  );
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
        ? body.error
        : "업로드에 실패했습니다";

    throw new Error(message);
  }

  return toSleepSession(body as SleepSessionRow);
}
