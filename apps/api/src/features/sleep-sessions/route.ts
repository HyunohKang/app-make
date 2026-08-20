import { withSupabase } from "@supabase/server/adapters/hono";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type Context, Hono, type MiddlewareHandler } from "hono";

import { processEdfFile } from "./classification/process-edf-file";

export interface SleepSessionsDependencies {
  /**
   * Authentication middleware for this route. Tests replace it to reach the
   * handler without a real Supabase project; nothing else should.
   */
  authMiddleware?: MiddlewareHandler;
}

async function insertFailedSession(
  supabase: SupabaseClient,
  c: Context,
  participantId: string,
  sourceFilename: string,
  errorReason: string
) {
  const { data, error } = await supabase
    .from("sleep_sessions")
    .insert({
      error_reason: errorReason,
      participant_id: participantId,
      source_filename: sourceFilename,
      status: "failed",
    })
    .select()
    .single();

  if (error || !data) {
    return c.json(
      { error: "참가자를 확인할 수 없거나 저장에 실패했습니다." },
      400
    );
  }

  return c.json(data, 201);
}

export function createSleepSessionsRoutes(
  dependencies: SleepSessionsDependencies = {}
) {
  // Same workaround as the AI chat route: `@supabase/server@1.4.1` builds
  // `supabaseAdmin` eagerly even for `auth: "user"`, so a placeholder stands
  // in for a secret key this route never actually needs — it only ever acts
  // as the caller's own RLS-scoped client.
  const requireUser =
    dependencies.authMiddleware ??
    withSupabase({
      auth: "user",
      env: {
        secretKeys: { default: "unused-sleep-sessions-never-calls-admin" },
      },
    });

  const requireCurrentUser: MiddlewareHandler = async (c, next) => {
    const { data, error } = await c.var.supabaseContext.supabase.auth.getUser();

    if (error || !data.user) {
      return c.json({ error: "Unauthorized." }, 401);
    }

    await next();
  };

  return new Hono().post("/", requireUser, requireCurrentUser, async (c) => {
    const supabase = c.var.supabaseContext.supabase as SupabaseClient;

    // Vercel Functions cap a serverless request body well under what a full
    // overnight EDF recording can reach; a file large enough to hit that
    // limit fails at the platform before this handler runs at all. Left as a
    // known risk (see docs/specs/ppg-sleep-stage-classification/spec.md,
    // "보류") rather than solved here.
    const formData = await c.req.formData().catch(() => null);
    const participantId = formData?.get("participantId");
    const file = formData?.get("file");

    if (
      typeof participantId !== "string" ||
      participantId.length === 0 ||
      !(file instanceof File)
    ) {
      return c.json({ error: "참가자와 EDF 파일이 필요합니다." }, 400);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = processEdfFile(bytes);

    if (!result.ok) {
      return await insertFailedSession(
        supabase,
        c,
        participantId,
        file.name,
        result.errorReason
      );
    }

    const { data, error } = await supabase
      .from("sleep_sessions")
      .insert({
        actual_stages: result.actualStages,
        agreement_ratio: result.agreementRatio,
        participant_id: participantId,
        predicted_stages: result.predictedStages,
        source_filename: file.name,
        status: "completed",
      })
      .select()
      .single();

    if (error || !data) {
      return c.json(
        { error: "참가자를 확인할 수 없거나 저장에 실패했습니다." },
        400
      );
    }

    return c.json(data, 201);
  });
}
