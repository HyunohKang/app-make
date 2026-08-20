import { Card } from "heroui-native/card";
import { Input } from "heroui-native/input";
import { Label } from "heroui-native/label";
import { TextField } from "heroui-native/text-field";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { useAuthSession } from "@/features/auth/state/auth-session";
import type { Participant } from "@/features/sleep-sessions/api/participants";
import {
  useCreateParticipant,
  useDeleteParticipant,
  useParticipants,
} from "@/features/sleep-sessions/query/participants";
import { Icon } from "@/shared/ui/icon";

function formatCreatedAt(iso: string): string {
  return new Date(iso).toLocaleDateString("ko-KR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function ParticipantRow({
  onDelete,
  onOpen,
  participant,
}: {
  onDelete: (participantId: string) => void;
  onOpen: (participantId: string, label: string) => void;
  participant: Participant;
}) {
  const handleOpen = useCallback(
    () => onOpen(participant.id, participant.label),
    [onOpen, participant.id, participant.label]
  );
  const handleDelete = useCallback(
    () => onDelete(participant.id),
    [onDelete, participant.id]
  );

  return (
    <Card
      accessibilityLabel={`참가자 ${participant.label}`}
      accessible
      className="flex-row items-center justify-between gap-3 p-4"
    >
      <Pressable
        accessibilityRole="button"
        className="flex-1"
        onPress={handleOpen}
      >
        <Card.Title>{participant.label}</Card.Title>
        <Card.Description>
          {formatCreatedAt(participant.createdAt)}
        </Card.Description>
      </Pressable>
      <Pressable
        accessibilityLabel={`${participant.label} 삭제`}
        accessibilityRole="button"
        hitSlop={8}
        onPress={handleDelete}
      >
        <Icon name="delete" tone="muted" />
      </Pressable>
    </Card>
  );
}

function ParticipantList({
  onDelete,
  onOpen,
  participants,
}: {
  onDelete: (participantId: string) => void;
  onOpen: (participantId: string, label: string) => void;
  participants: Participant[];
}) {
  if (participants.length === 0) {
    return (
      <Text className="text-center text-muted">
        아직 추가한 참가자가 없어요.
      </Text>
    );
  }

  return (
    <>
      {participants.map((participant) => (
        <ParticipantRow
          key={participant.id}
          onDelete={onDelete}
          onOpen={onOpen}
          participant={participant}
        />
      ))}
    </>
  );
}

export function ParticipantsListScreen({
  onOpenParticipant,
}: {
  onOpenParticipant: (participantId: string, label: string) => void;
}) {
  const { session } = useAuthSession();
  const ownerId = session?.user.id;
  const { data: participants, isPending } = useParticipants(ownerId);
  const createParticipant = useCreateParticipant(ownerId);
  const deleteParticipant = useDeleteParticipant(ownerId);
  const [label, setLabel] = useState("");

  const submitNewParticipant = useCallback(() => {
    const trimmed = label.trim();

    if (trimmed.length === 0) {
      return;
    }

    createParticipant.mutate(trimmed, {
      onSuccess: () => setLabel(""),
    });
  }, [createParticipant, label]);

  return (
    <ScrollView
      className="bg-background"
      contentContainerClassName="gap-4 px-5 pt-5 pb-6"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View className="gap-2">
        <TextField>
          <Label>참가자 이름 또는 ID</Label>
          <Input
            accessibilityLabel="참가자 이름 또는 ID"
            onChangeText={setLabel}
            onSubmitEditing={submitNewParticipant}
            placeholder="예: P001"
            returnKeyType="done"
            testID="new-participant-label"
            value={label}
          />
        </TextField>
        <Pressable
          accessibilityLabel="참가자 추가"
          accessibilityRole="button"
          className="flex-row items-center justify-center gap-2 rounded-xl bg-accent p-3"
          disabled={label.trim().length === 0 || createParticipant.isPending}
          onPress={submitNewParticipant}
          testID="add-participant-button"
        >
          <Icon name="add" tone="accentForeground" />
          <Text className="font-medium text-accent-foreground">
            참가자 추가
          </Text>
        </Pressable>
        {createParticipant.isError ? (
          <Text className="text-danger text-sm">
            참가자를 추가하지 못했어요. 다시 시도해 주세요.
          </Text>
        ) : null}
      </View>

      {isPending ? null : (
        <ParticipantList
          onDelete={deleteParticipant.mutate}
          onOpen={onOpenParticipant}
          participants={participants ?? []}
        />
      )}
    </ScrollView>
  );
}
