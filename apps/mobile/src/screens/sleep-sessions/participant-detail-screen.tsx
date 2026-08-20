import { Card } from "heroui-native/card";
import { Chip } from "heroui-native/chip";
import { Spinner } from "heroui-native/spinner";
import { useCallback } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { useAuthSession } from "@/features/auth/state/auth-session";
import { pickEdfFile } from "@/features/sleep-sessions/api/pick-edf-file";
import type { SleepSession } from "@/features/sleep-sessions/api/sessions";
import {
  useDeleteSession,
  useSessions,
  useUploadSession,
} from "@/features/sleep-sessions/query/sessions";
import { Icon } from "@/shared/ui/icon";

function formatCreatedAt(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", {
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    month: "long",
  });
}

function formatAgreementRatio(ratio: number | null): string | null {
  if (ratio === null) {
    return null;
  }

  return `일치율 ${Math.round(ratio * 100)}%`;
}

function SessionRow({
  onDelete,
  onOpen,
  session,
}: {
  onDelete: (sessionId: string) => void;
  onOpen: (sessionId: string) => void;
  session: SleepSession;
}) {
  const isCompleted = session.status === "completed";
  const agreementLabel = formatAgreementRatio(session.agreementRatio);
  const handleOpen = useCallback(
    () => onOpen(session.id),
    [onOpen, session.id]
  );
  const handleDelete = useCallback(
    () => onDelete(session.id),
    [onDelete, session.id]
  );

  return (
    <Card
      accessibilityLabel={`세션 ${session.sourceFilename}`}
      accessible
      className="gap-2 p-4"
    >
      <View className="flex-row items-center justify-between">
        <Chip
          color={isCompleted ? "success" : "danger"}
          size="sm"
          variant="soft"
        >
          {isCompleted ? "완료" : "실패"}
        </Chip>
        <Pressable
          accessibilityLabel="세션 삭제"
          accessibilityRole="button"
          hitSlop={8}
          onPress={handleDelete}
        >
          <Icon name="delete" tone="muted" />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={!isCompleted}
        onPress={handleOpen}
      >
        <Card.Title>{session.sourceFilename}</Card.Title>
        <Card.Description>
          {formatCreatedAt(session.createdAt)}
        </Card.Description>
        {isCompleted && agreementLabel ? (
          <Card.Description>{agreementLabel}</Card.Description>
        ) : null}
        {!isCompleted && session.errorReason ? (
          <Card.Description>{session.errorReason}</Card.Description>
        ) : null}
      </Pressable>
    </Card>
  );
}

function SessionList({
  onDelete,
  onOpen,
  sessions,
}: {
  onDelete: (sessionId: string) => void;
  onOpen: (sessionId: string) => void;
  sessions: SleepSession[];
}) {
  if (sessions.length === 0) {
    return (
      <Text className="text-center text-muted">
        아직 불러온 EDF 파일이 없어요.
      </Text>
    );
  }

  return (
    <>
      {sessions.map((item) => (
        <SessionRow
          key={item.id}
          onDelete={onDelete}
          onOpen={onOpen}
          session={item}
        />
      ))}
    </>
  );
}

export function ParticipantDetailScreen({
  onOpenSession,
  participantId,
}: {
  onOpenSession: (sessionId: string) => void;
  participantId: string;
}) {
  const { session } = useAuthSession();
  const { data: sessions, isPending } = useSessions(participantId);
  const uploadSession = useUploadSession(participantId, session?.access_token);
  const deleteSession = useDeleteSession(participantId);

  const addFile = useCallback(async () => {
    const file = await pickEdfFile();

    if (!file) {
      return;
    }

    uploadSession.mutate(file, {
      onSuccess: (uploaded) => {
        // A failed classification stays on this screen, where its reason is
        // already visible in the list; only a completed one has a
        // comparison worth opening.
        if (uploaded.status === "completed") {
          onOpenSession(uploaded.id);
        }
      },
    });
  }, [onOpenSession, uploadSession]);

  return (
    <ScrollView
      className="bg-background"
      contentContainerClassName="gap-4 px-5 pt-5 pb-6"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Pressable
        accessibilityLabel="EDF 파일 불러오기"
        accessibilityRole="button"
        className="flex-row items-center justify-center gap-2 rounded-xl bg-accent p-3"
        disabled={uploadSession.isPending}
        onPress={addFile}
        testID="upload-edf-button"
      >
        {uploadSession.isPending ? (
          <Spinner size="sm" />
        ) : (
          <Icon name="upload" tone="accentForeground" />
        )}
        <Text className="font-medium text-accent-foreground">
          {uploadSession.isPending ? "분류하는 중" : "EDF 파일 불러오기"}
        </Text>
      </Pressable>
      {uploadSession.isError ? (
        <Text className="text-danger text-sm">
          {uploadSession.error instanceof Error
            ? uploadSession.error.message
            : "파일을 불러오지 못했어요."}
        </Text>
      ) : null}

      {isPending ? null : (
        <SessionList
          onDelete={deleteSession.mutate}
          onOpen={onOpenSession}
          sessions={sessions ?? []}
        />
      )}
    </ScrollView>
  );
}
