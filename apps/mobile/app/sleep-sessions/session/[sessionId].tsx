import { useLocalSearchParams } from "expo-router";

import { SessionResultScreen } from "@/screens/sleep-sessions/session-result-screen";

export default function SessionResultRoute() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();

  return <SessionResultScreen sessionId={sessionId} />;
}
