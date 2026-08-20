import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";

import { ParticipantDetailScreen } from "@/screens/sleep-sessions/participant-detail-screen";

export default function ParticipantDetailRoute() {
  const { label, participantId } = useLocalSearchParams<{
    label?: string;
    participantId: string;
  }>();
  const openSession = useCallback((sessionId: string) => {
    router.push({
      params: { sessionId },
      pathname: "/sleep-sessions/session/[sessionId]",
    });
  }, []);

  return (
    <>
      <Stack.Screen options={{ title: label ?? "참가자" }} />
      <ParticipantDetailScreen
        onOpenSession={openSession}
        participantId={participantId}
      />
    </>
  );
}
