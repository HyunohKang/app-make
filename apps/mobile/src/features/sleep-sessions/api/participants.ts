import type { Database } from "@repo/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface Participant {
  createdAt: string;
  id: string;
  label: string;
}

function toParticipant(row: {
  id: string;
  label: string;
  created_at: string;
}): Participant {
  return { createdAt: row.created_at, id: row.id, label: row.label };
}

/**
 * The signed-in researcher's own participants, newest first.
 *
 * The `owner_id` filter narrows this to one account's rows; the
 * `sleep_participants_select_own` policy is what actually keeps another
 * account's participants unreachable even without it.
 */
export async function readParticipants(
  client: SupabaseClient<Database>,
  ownerId: string
): Promise<Participant[]> {
  const { data, error } = await client
    .from("sleep_participants")
    .select("id, label, created_at")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return (data ?? []).map(toParticipant);
}

export async function createParticipant(
  client: SupabaseClient<Database>,
  ownerId: string,
  label: string
): Promise<Participant> {
  const { data, error } = await client
    .from("sleep_participants")
    .insert({ label, owner_id: ownerId })
    .select("id, label, created_at")
    .single();

  if (error || !data) {
    throw error ?? new Error("참가자를 추가하지 못했습니다");
  }

  return toParticipant(data);
}

export async function deleteParticipant(
  client: SupabaseClient<Database>,
  participantId: string
): Promise<void> {
  const { error } = await client
    .from("sleep_participants")
    .delete()
    .eq("id", participantId);

  if (error) {
    throw error;
  }
}
