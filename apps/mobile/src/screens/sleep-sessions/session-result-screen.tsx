import { Chip } from "heroui-native/chip";
import { ScrollView, Text, View } from "react-native";

import type {
  SleepSession,
  WakeSleepStage,
} from "@/features/sleep-sessions/api/sessions";
import { useSession } from "@/features/sleep-sessions/query/sessions";

const STAGE_CLASS_NAME: Record<WakeSleepStage, string> = {
  sleep: "bg-accent",
  wake: "bg-warning",
};
const UNSCORED_CLASS_NAME = "bg-surface";

function HypnogramRow({
  label,
  stages,
}: {
  label: string;
  stages: (WakeSleepStage | null)[];
}) {
  return (
    <View className="gap-1.5">
      <Text className="text-muted text-xs">{label}</Text>
      <View
        accessibilityLabel={`${label} 수면 그래프`}
        className="h-8 flex-row overflow-hidden rounded-md"
      >
        {stages.map((stage, index) => (
          <View
            className={`h-full flex-1 ${
              stage ? STAGE_CLASS_NAME[stage] : UNSCORED_CLASS_NAME
            }`}
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed epoch position, never reordered
            key={index}
          />
        ))}
      </View>
    </View>
  );
}

function formatAgreementRatio(ratio: number | null): string {
  return ratio === null
    ? "실제 레이블과 비교할 수 있는 구간이 없어요."
    : `일치율 ${Math.round(ratio * 100)}%`;
}

function SessionComparison({ session }: { session: SleepSession }) {
  const predicted = session.predictedStages ?? [];
  const actual = session.actualStages ?? predicted.map(() => null);

  return (
    <View className="gap-5">
      <View className="flex-row gap-4">
        <View className="flex-row items-center gap-1.5">
          <Chip color="warning" size="sm" variant="soft">
            각성
          </Chip>
        </View>
        <View className="flex-row items-center gap-1.5">
          <Chip color="accent" size="sm" variant="soft">
            수면
          </Chip>
        </View>
      </View>
      <HypnogramRow label="예측" stages={predicted} />
      <HypnogramRow label="실제" stages={actual} />
      <Text className="text-base text-foreground">
        {formatAgreementRatio(session.agreementRatio)}
      </Text>
    </View>
  );
}

export function SessionResultScreen({ sessionId }: { sessionId: string }) {
  const { data: session, isPending } = useSession(sessionId);

  if (isPending || !session) {
    return null;
  }

  return (
    <ScrollView
      className="bg-background"
      contentContainerClassName="gap-4 px-5 pt-5 pb-6"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Text className="font-semibold text-base text-foreground">
        {session.sourceFilename}
      </Text>
      {session.status === "completed" ? (
        <SessionComparison session={session} />
      ) : (
        <Text className="text-danger">
          {session.errorReason ?? "분류하지 못했어요."}
        </Text>
      )}
    </ScrollView>
  );
}
