import { router } from "expo-router";
import { useCallback } from "react";

import { ParticipantsListScreen } from "@/screens/sleep-sessions/participants-list-screen";

export default function SleepSessionsIndexRoute() {
  const openParticipant = useCallback(
    (participantId: string, label: string) => {
      router.push({
        params: { label, participantId },
        pathname: "/sleep-sessions/[participantId]",
      });
    },
    []
  );

  return <ParticipantsListScreen onOpenParticipant={openParticipant} />;
}
