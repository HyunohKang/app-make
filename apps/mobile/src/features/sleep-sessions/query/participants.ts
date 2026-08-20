import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  createParticipant,
  deleteParticipant,
  type Participant,
  readParticipants,
} from "@/features/sleep-sessions/api/participants";
import { getSupabaseClient } from "@/shared/supabase/client";

/** Keyed by owner so signing in as someone else cannot read the previous account's list. */
export function participantsQueryKey(ownerId: string) {
  return ["sleep-participants", ownerId] as const;
}

function participantsQueryOptions(ownerId: string) {
  return queryOptions<Participant[]>({
    queryFn: () => readParticipants(getSupabaseClient(), ownerId),
    queryKey: participantsQueryKey(ownerId),
  });
}

export function useParticipants(ownerId: string | undefined) {
  return useQuery({
    ...participantsQueryOptions(ownerId ?? ""),
    enabled: ownerId !== undefined,
  });
}

export function useCreateParticipant(ownerId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (label: string) =>
      createParticipant(getSupabaseClient(), ownerId ?? "", label),
    onSuccess: (participant) => {
      queryClient.setQueryData<Participant[]>(
        participantsQueryKey(ownerId ?? ""),
        (previous) => [participant, ...(previous ?? [])]
      );
    },
  });
}

export function useDeleteParticipant(ownerId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (participantId: string) =>
      deleteParticipant(getSupabaseClient(), participantId),
    onSuccess: (_result, participantId) => {
      queryClient.setQueryData<Participant[]>(
        participantsQueryKey(ownerId ?? ""),
        (previous) =>
          (previous ?? []).filter(
            (participant) => participant.id !== participantId
          )
      );
    },
  });
}
