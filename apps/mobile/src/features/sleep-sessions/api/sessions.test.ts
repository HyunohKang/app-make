import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "@jest/globals";

import { uploadEdfFile } from "./sessions";

function jsonResponse(body: unknown, status: number): Response {
  return {
    json: () => Promise.resolve(body),
    ok: status >= 200 && status < 300,
    status,
  } as Response;
}

/**
 * Expo's real FormData polyfill is shared global state, and something about
 * running the full Jest suite together (not this file alone) leaves it in a
 * state where `.append()` throws. This test only needs to know what was
 * appended, so a small stand-in sidesteps that shared state entirely.
 */
class RecordingFormData {
  entries: [string, unknown][] = [];

  append(key: string, value: unknown) {
    this.entries.push([key, value]);
  }
}

const OriginalFormData = global.FormData;

beforeEach(() => {
  global.FormData = RecordingFormData as unknown as typeof FormData;
});

afterEach(() => {
  global.FormData = OriginalFormData;
  jest.restoreAllMocks();
});

describe("uploadEdfFile", () => {
  test("보낸 참가자 id와 파일을 multipart 본문에 담아 인증 헤더와 함께 요청한다", async () => {
    const fetchMock = jest.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(
        jsonResponse(
          {
            actual_stages: ["wake"],
            agreement_ratio: 1,
            created_at: "2026-08-20T00:00:00.000Z",
            error_reason: null,
            id: "session-1",
            participant_id: "participant-1",
            predicted_stages: ["wake"],
            source_filename: "night1.edf",
            status: "completed",
          },
          201
        )
      )
    );

    global.fetch = fetchMock as unknown as typeof fetch;

    const session = await uploadEdfFile("token-abc", "participant-1", {
      mimeType: null,
      name: "night1.edf",
      uri: "file:///night1.edf",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    const body = init.body as unknown as RecordingFormData;

    expect(url).toBe("http://127.0.0.1:3900/sleep-sessions");
    expect(init.headers).toEqual({ Authorization: "Bearer token-abc" });
    expect(body.entries).toEqual([
      ["participantId", "participant-1"],
      [
        "file",
        {
          name: "night1.edf",
          type: "application/octet-stream",
          uri: "file:///night1.edf",
        },
      ],
    ]);
    expect(session.status).toBe("completed");
    expect(session.sourceFilename).toBe("night1.edf");
    expect(session.agreementRatio).toBe(1);
  });

  test("서버가 오류를 응답하면 그 이유를 담은 에러를 던진다", async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve(
        jsonResponse({ error: "참가자를 확인할 수 없습니다" }, 400)
      )
    ) as unknown as typeof fetch;

    await expect(
      uploadEdfFile("token-abc", "participant-1", {
        mimeType: null,
        name: "night1.edf",
        uri: "file:///night1.edf",
      })
    ).rejects.toThrow("참가자를 확인할 수 없습니다");
  });
});
