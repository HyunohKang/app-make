import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  deleteSession,
  type EdfFileToUpload,
  readSession,
  readSessions,
  type SleepSession,
  uploadEdfFile,
} from "@/features/sleep-sessions/api/sessions";
import { getSupabaseClient } from "@/shared/supabase/client";

export function sessionsQueryKey(participantId: string) {
  return ["sleep-sessions", participantId] as const;
}

export function sessionQueryKey(sessionId: string) {
  return ["sleep-session", sessionId] as const;
}

export function useSessions(participantId: string) {
  return useQuery(
    queryOptions<SleepSession[]>({
      queryFn: () => readSessions(getSupabaseClient(), participantId),
      queryKey: sessionsQueryKey(participantId),
    })
  );
}

export function useSession(sessionId: string) {
  return useQuery(
    queryOptions<SleepSession>({
      queryFn: () => readSession(getSupabaseClient(), sessionId),
      queryKey: sessionQueryKey(sessionId),
    })
  );
}

export function useUploadSession(
  participantId: string,
  accessToken: string | undefined
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: EdfFileToUpload) =>
      uploadEdfFile(accessToken ?? "", participantId, file),
    onSuccess: (session) => {
      queryClient.setQueryData<SleepSession[]>(
        sessionsQueryKey(participantId),
        (previous) => [session, ...(previous ?? [])]
      );
    },
  });
}

export function useDeleteSession(participantId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (sessionId: string) =>
      deleteSession(getSupabaseClient(), sessionId),
    onSuccess: (_result, sessionId) => {
      queryClient.setQueryData<SleepSession[]>(
        sessionsQueryKey(participantId),
        (previous) =>
          (previous ?? []).filter((session) => session.id !== sessionId)
      );
    },
  });
}
