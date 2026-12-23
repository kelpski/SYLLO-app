/**
 * iOS Live Activity for a running focus session (Lock Screen + Dynamic Island).
 * The layout function is compiled by the `'widget'` directive into a string rendered by
 * expo-widgets' SwiftUI runtime; it may only use the SwiftUI components/modifiers in scope.
 */
import { HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, padding } from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";

export interface FocusActivityProps {
  title: string;
  phaseLabel: string;
  /** Epoch ms when the current phase ends, or null when paused / counting up. */
  endsAt: number | null;
  startedAt: number;
  paused: boolean;
  pausedLabel: string;
  accent: string;
}

function FocusActivity(props: FocusActivityProps, env: LiveActivityEnvironment) {
  "widget";
  const fg = env.colorScheme === "dark" ? "#F5F7FF" : "#111827";
  const timer = props.paused ? (
    <Text modifiers={[font({ size: 28, weight: "semibold", design: "rounded" }), foregroundStyle(fg)]}>{props.pausedLabel}</Text>
  ) : props.endsAt ? (
    <Text date={new Date(props.endsAt)} dateStyle="timer" modifiers={[font({ size: 28, weight: "semibold", design: "rounded" }), foregroundStyle(fg)]} />
  ) : (
    <Text date={new Date(props.startedAt)} dateStyle="timer" modifiers={[font({ size: 28, weight: "semibold", design: "rounded" }), foregroundStyle(fg)]} />
  );
  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 })]}>
        <Image systemName="timer" color={props.accent} size={24} />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 13, weight: "medium" }), foregroundStyle(props.accent)]}>{props.phaseLabel}</Text>
          <Text modifiers={[font({ size: 16, weight: "semibold" }), foregroundStyle(fg)]}>{props.title}</Text>
        </VStack>
        <Spacer />
        {timer}
      </HStack>
    ),
    compactLeading: <Image systemName="timer" color={props.accent} />,
    compactTrailing: props.endsAt && !props.paused ? <Text date={new Date(props.endsAt)} dateStyle="timer" modifiers={[font({ size: 14, weight: "semibold" })]} /> : <Image systemName="pause.fill" />,
    minimal: <Image systemName="timer" color={props.accent} />,
    expandedLeading: <Image systemName="timer" color={props.accent} size={22} />,
    expandedCenter: <Text modifiers={[font({ size: 15, weight: "semibold" })]}>{props.title}</Text>,
    expandedTrailing: timer,
    expandedBottom: <Text modifiers={[font({ size: 13 }), foregroundStyle(props.accent)]}>{props.phaseLabel}</Text>,
  };
}

export const focusActivity = createLiveActivity<FocusActivityProps>("SylloFocus", FocusActivity);
