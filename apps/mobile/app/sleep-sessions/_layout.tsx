import { Stack } from "expo-router";

import { useAppTheme } from "@/core/theme/app-theme-bridge";

/** 참가자별 PPG(EDF) 세션을 불러오고 분류 결과를 비교하는 스택. */
export default function SleepSessionsLayout() {
  const { background } = useAppTheme();

  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: background } }}>
      <Stack.Screen name="index" options={{ title: "참가자" }} />
      <Stack.Screen name="[participantId]" options={{ title: "참가자" }} />
      <Stack.Screen
        name="session/[sessionId]"
        options={{ title: "분류 결과" }}
      />
    </Stack>
  );
}
