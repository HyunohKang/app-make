import { describe, expect, test } from "bun:test";
import type { MiddlewareHandler } from "hono";

import { createApp } from "../../app";
import { buildTestEdfPlusFile } from "./edf/test-support";

const SLEEP_SESSIONS_PATH = "/sleep-sessions";
const CURRENT_USER_ID = "user-1";

type InsertedRow = Record<string, unknown>;

interface SessionResponseBody {
  actual_stages?: unknown[];
  agreement_ratio?: number | null;
  predicted_stages?: unknown[];
  status: string;
}

function createFakeSupabase(insertedRows: InsertedRow[]) {
  return {
    auth: {
      getUser: () =>
        Promise.resolve({
          data: { user: { id: CURRENT_USER_ID } },
          error: null,
        }),
    },
    from: () => ({
      insert: (row: InsertedRow) => {
        insertedRows.push(row);

        return {
          select: () => ({
            single: () =>
              Promise.resolve({
                data: { id: "session-1", ...row },
                error: null,
              }),
          }),
        };
      },
    }),
  };
}

function createAuthMiddleware(insertedRows: InsertedRow[]): MiddlewareHandler {
  return (c, next) => {
    c.set("supabaseContext", {
      supabase: createFakeSupabase(insertedRows),
    } as never);

    return next();
  };
}

const unauthenticatedMiddleware: MiddlewareHandler = (c, next) => {
  c.set("supabaseContext", {
    supabase: {
      auth: {
        getUser: () => Promise.resolve({ data: { user: null }, error: null }),
      },
    },
  } as never);

  return next();
};

function createUploadRequest(fields: {
  participantId?: string;
  file?: File;
}): Request {
  const formData = new FormData();

  if (fields.participantId !== undefined) {
    formData.set("participantId", fields.participantId);
  }

  if (fields.file !== undefined) {
    formData.set("file", fields.file);
  }

  return new Request(`http://localhost${SLEEP_SESSIONS_PATH}`, {
    body: formData,
    method: "POST",
  });
}

describe("POST /sleep-sessions", () => {
  test("rejects an unauthenticated request", async () => {
    const app = createApp({ authMiddleware: unauthenticatedMiddleware });
    const file = new File([new Uint8Array(768)], "test.edf");

    const response = await app.request(
      createUploadRequest({ file, participantId: "participant-1" })
    );

    expect(response.status).toBe(401);
  });

  test("rejects a request missing the participant or the file", async () => {
    const insertedRows: InsertedRow[] = [];
    const app = createApp({
      authMiddleware: createAuthMiddleware(insertedRows),
    });

    const response = await app.request(
      createUploadRequest({ participantId: "participant-1" })
    );

    expect(response.status).toBe(400);
    expect(insertedRows).toHaveLength(0);
  });

  test("stores a failed session when the file has no PPG or label channel", async () => {
    const insertedRows: InsertedRow[] = [];
    const app = createApp({
      authMiddleware: createAuthMiddleware(insertedRows),
    });
    const fileWithNoRecognizedSignals = buildTestEdfPlusFile({
      annotations: [],
      numberOfDataRecords: 1,
      ppgSampleRateHz: 10,
      ppgSamples: new Array(10).fill(0),
    });
    const header = fileWithNoRecognizedSignals;

    // Relabel the PPG signal so neither expected channel is findable, the
    // same failure a genuinely mislabeled research file would produce.
    const relabeled = new Uint8Array(header);
    const label = new TextEncoder().encode("ECG             ");

    relabeled.set(label, 256);

    const response = await app.request(
      createUploadRequest({
        file: new File([relabeled], "no-ppg.edf"),
        participantId: "participant-1",
      })
    );

    expect(response.status).toBe(201);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]?.status).toBe("failed");
    expect(insertedRows[0]?.error_reason).toContain("찾을 수 없습니다");

    const body = (await response.json()) as SessionResponseBody;

    expect(body.status).toBe("failed");
  });

  test("classifies a valid EDF+ file and stores a completed session", async () => {
    const insertedRows: InsertedRow[] = [];
    const app = createApp({
      authMiddleware: createAuthMiddleware(insertedRows),
    });
    const sampleRateHz = 64;
    const durationSeconds = 60;
    const samples = Array.from(
      { length: sampleRateHz * durationSeconds },
      (_, i) => {
        const t = i / sampleRateHz;

        return Math.max(0, Math.sin(2 * Math.PI * 1.2 * t)) ** 4;
      }
    );
    const file = buildTestEdfPlusFile({
      annotations: [
        { durationSeconds: 30, onsetSeconds: 0, text: "Sleep stage W" },
        { durationSeconds: 30, onsetSeconds: 30, text: "Sleep stage 2" },
      ],
      numberOfDataRecords: 1,
      ppgSampleRateHz: sampleRateHz * durationSeconds,
      ppgSamples: samples,
      recordDurationSeconds: durationSeconds,
    });

    const response = await app.request(
      createUploadRequest({
        file: new File([file], "participant-1-night1.edf"),
        participantId: "participant-1",
      })
    );

    expect(response.status).toBe(201);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]?.status).toBe("completed");

    const body = (await response.json()) as SessionResponseBody;

    expect(body.status).toBe("completed");
    expect(body.predicted_stages).toHaveLength(2);
    expect(body.actual_stages).toEqual(["wake", "sleep"]);
    expect(
      typeof body.agreement_ratio === "number" || body.agreement_ratio === null
    ).toBe(true);
  });
});
