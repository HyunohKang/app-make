import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";

import { useAuthSession } from "@/features/auth/state/auth-session";
import {
  createTestQueryClient,
  renderWithHeroUI,
} from "@/shared/test/render-with-heroui";
import { ParticipantsListScreen } from "./participants-list-screen";

jest.mock("@/features/auth/state/auth-session", () => ({
  useAuthSession: jest.fn(),
}));

interface ParticipantRow {
  created_at: string;
  id: string;
  label: string;
}

let rows: ParticipantRow[] = [];
let nextId = 1;

function mockParticipantsClient() {
  return {
    from: (table: string) => {
      if (table !== "sleep_participants") {
        throw new Error(`Unexpected table ${table}`);
      }

      return {
        delete: () => ({
          eq: (_column: string, id: string) => {
            rows = rows.filter((row) => row.id !== id);

            return Promise.resolve({ error: null });
          },
        }),
        insert: (values: { label: string; owner_id: string }) => ({
          select: () => ({
            single: () => {
              const row: ParticipantRow = {
                created_at: new Date(0).toISOString(),
                id: `participant-${nextId}`,
                label: values.label,
              };

              nextId += 1;
              rows = [row, ...rows];

              return Promise.resolve({ data: row, error: null });
            },
          }),
        }),
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({ data: rows, error: null }),
          }),
        }),
      };
    },
  };
}

jest.mock("@/shared/supabase/client", () => ({
  getSupabaseClient: () => mockParticipantsClient(),
}));

const mockUseAuthSession = useAuthSession as jest.MockedFunction<
  typeof useAuthSession
>;

beforeEach(() => {
  rows = [];
  nextId = 1;
  mockUseAuthSession.mockReturnValue({
    session: { access_token: "token", user: { id: "owner-1" } } as never,
    status: "signedIn",
  });
});

async function type(testId: string, text: string) {
  await act(() => {
    fireEvent.changeText(screen.getByTestId(testId), text);
  });
}

function findPressTarget(matcher: string, by: "testId" | "text" | "label") {
  if (by === "text") {
    return screen.getByText(matcher);
  }

  if (by === "label") {
    return screen.getByLabelText(matcher);
  }

  return screen.getByTestId(matcher);
}

async function press(
  matcher: string,
  by: "testId" | "text" | "label" = "testId"
) {
  const element = findPressTarget(matcher, by);

  await act(() => {
    fireEvent.press(element);
  });
}

async function renderParticipantsList(
  initialRows: ParticipantRow[],
  onOpenParticipant: (participantId: string, label: string) => void = () => {
    // Most tests are about something else on this screen.
  }
) {
  rows = [...initialRows];

  return await renderWithHeroUI(
    <QueryClientProvider client={createTestQueryClient()}>
      <ParticipantsListScreen onOpenParticipant={onOpenParticipant} />
    </QueryClientProvider>
  );
}

describe("ParticipantsListScreen", () => {
  test("참가자가 없으면 빈 상태 문구를 보여준다", async () => {
    await renderParticipantsList([]);

    await waitFor(() => {
      expect(
        screen.getByText("아직 추가한 참가자가 없어요.")
      ).toBeOnTheScreen();
    });
  });

  test("이름을 입력하고 추가하면 목록에 나타나고 입력칸이 비워진다", async () => {
    await renderParticipantsList([]);

    await type("new-participant-label", "P001");
    await press("add-participant-button");

    await waitFor(() => {
      expect(screen.getByText("P001")).toBeOnTheScreen();
    });
    expect(screen.getByTestId("new-participant-label").props.value).toBe("");
  });

  test("삭제를 누르면 참가자가 목록에서 사라진다", async () => {
    await renderParticipantsList([
      {
        created_at: new Date(0).toISOString(),
        id: "participant-1",
        label: "P001",
      },
    ]);

    await waitFor(() => {
      expect(screen.getByText("P001")).toBeOnTheScreen();
    });

    await press("P001 삭제", "label");

    await waitFor(() => {
      expect(screen.queryByText("P001")).toBeNull();
    });
  });

  test("참가자를 누르면 id와 이름을 그대로 전달한다", async () => {
    const onOpenParticipant = jest.fn();

    await renderParticipantsList(
      [
        {
          created_at: new Date(0).toISOString(),
          id: "participant-1",
          label: "P001",
        },
      ],
      onOpenParticipant
    );

    await waitFor(() => {
      expect(screen.getByText("P001")).toBeOnTheScreen();
    });

    await press("P001", "text");

    expect(onOpenParticipant).toHaveBeenCalledWith("participant-1", "P001");
  });
});
