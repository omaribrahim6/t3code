import type { EnvironmentId, ThreadId, VcsStatusResult } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { use, useRef, useState, type ReactNode } from "react";
import { Keyboard, Platform, Pressable, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  clamp,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { WindowOverlay } from "../../components/ui/WindowOverlay";
import { useWorkspacePaneState } from "../layout/adaptive-workspace-context";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { ThreadAgentsSheet } from "./ThreadAgentsSheet";
import { compactMenuStatus } from "./ThreadGitControls.logic";

const ACTIVATE_DISTANCE = 16;
const FLING_VELOCITY = 500;
const SCRIM_OPACITY = 0.32;
const PANEL_RADIUS = 28;

/** Wraps the thread screen so swiping left pulls `panel` in over it; swiping right puts it back. */
export function ThreadSidePanel(props: {
  readonly panel: ReactNode;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  // Wide layouts already have an inspector column for the same content.
  const { fileInspector } = useWorkspacePaneState();
  const enabled = Platform.OS === "ios" && props.panel !== null && !fileInspector.supported;
  const panelWidth = Math.min(Math.round(windowWidth * 0.86), 400);
  const [shown, setShown] = useState(false);
  const afterClose = useRef<(() => void) | null>(null);
  const reveal = useSharedValue(0);

  const show = () => {
    Keyboard.dismiss();
    setShown(true);
  };
  const hide = () => {
    setShown(false);
    const then = afterClose.current;
    afterClose.current = null;
    then?.();
  };
  const settle = (open: boolean, velocityX: number) => {
    "worklet";
    reveal.set(
      withSpring(
        open ? 1 : 0,
        {
          duration: 300,
          dampingRatio: 1,
          overshootClamping: true,
          velocity: -velocityX / panelWidth,
          reduceMotion: ReduceMotion.System,
        },
        (finished) => {
          if (finished && !open) runOnJS(hide)();
        },
      ),
    );
  };
  const close = (then?: () => void) => {
    afterClose.current = then ?? null;
    settle(false, 0);
  };

  // Failing on rightward movement leaves the native back swipe alone.
  const openGesture = usePanGesture({
    enabled,
    activeOffsetX: -ACTIVATE_DISTANCE,
    failOffsetX: ACTIVATE_DISTANCE / 2,
    failOffsetY: [-12, 12],
    onActivate: () => {
      runOnJS(show)();
    },
    onUpdate: (event) => {
      reveal.set(clamp((-event.translationX - ACTIVATE_DISTANCE) / panelWidth, 0, 1));
    },
    onDeactivate: (event) => {
      settle(
        !event.canceled &&
          (event.velocityX < -FLING_VELOCITY ||
            (reveal.value > 0.4 && event.velocityX < FLING_VELOCITY)),
        event.velocityX,
      );
    },
  });
  const closeGesture = usePanGesture({
    activeOffsetX: ACTIVATE_DISTANCE,
    failOffsetX: -ACTIVATE_DISTANCE,
    failOffsetY: [-12, 12],
    onUpdate: (event) => {
      reveal.set(clamp(1 - (event.translationX - ACTIVATE_DISTANCE) / panelWidth, 0, 1));
    },
    onDeactivate: (event) => {
      settle(
        event.canceled ||
          (event.velocityX < FLING_VELOCITY &&
            (reveal.value > 0.6 || event.velocityX < -FLING_VELOCITY)),
        event.velocityX,
      );
    },
  });
  const scrimStyle = useAnimatedStyle(() => ({ opacity: reveal.value * SCRIM_OPACITY }));
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - reveal.value) * panelWidth }],
  }));

  return (
    <>
      <GestureDetector gesture={openGesture}>
        <View collapsable={false} className="flex-1">
          {props.children}
        </View>
      </GestureDetector>
      {shown && enabled ? (
        <WindowOverlay
          onRequestClose={() => close()}
          background={<Animated.View className="absolute inset-0 bg-black" style={scrimStyle} />}
        >
          <GestureDetector gesture={closeGesture}>
            <View collapsable={false} className="flex-1 flex-row">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Close`}
                className="flex-1"
                onPress={() => close()}
              />
              <Animated.View
                className="overflow-hidden border-continuous bg-sheet-solid"
                style={[
                  {
                    width: panelWidth,
                    borderTopLeftRadius: PANEL_RADIUS,
                    borderBottomLeftRadius: PANEL_RADIUS,
                    paddingTop: insets.top,
                    paddingBottom: Math.max(insets.bottom, 16),
                  },
                  panelStyle,
                ]}
              >
                <InspectorSheetContext value={close}>{props.panel}</InspectorSheetContext>
              </Animated.View>
            </View>
          </GestureDetector>
        </WindowOverlay>
      ) : null}
    </>
  );
}

/** What the desktop right sidebar holds: the thread's agents, then its changes, files and terminal. */
export function ThreadSidePanelContent(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly gitStatus: VcsStatusResult | null;
  readonly onOpenChanges: (() => void) | null;
  readonly onOpenFiles: (() => void) | null;
  readonly onOpenTerminal: (() => void) | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const closePanel = use(InspectorSheetContext);
  const { onOpenChanges, onOpenFiles, onOpenTerminal } = props;
  const leaveTo = (open: () => void) => () => (closePanel === null ? open() : closePanel(open));
  return (
    <View className="flex-1">
      <ThreadAgentsSheet
        presentation="panel"
        route={{ params: { environmentId: props.environmentId, threadId: props.threadId } }}
      />
      {onOpenChanges || onOpenFiles || onOpenTerminal ? (
        <View className="px-4 pt-3">
          <ListSection separated>
            {onOpenChanges ? (
              <ListRow
                key="changes"
                icon="arrow.triangle.branch"
                label={gt`Changes`}
                detail={compactMenuStatus(props.gitStatus, messages)}
                onPress={leaveTo(onOpenChanges)}
              />
            ) : null}
            {onOpenFiles ? (
              <ListRow key="files" icon="folder" label={gt`Files`} onPress={leaveTo(onOpenFiles)} />
            ) : null}
            {onOpenTerminal ? (
              <ListRow
                key="terminal"
                icon="terminal"
                label={gt`Terminal`}
                onPress={leaveTo(onOpenTerminal)}
              />
            ) : null}
          </ListSection>
        </View>
      ) : null}
    </View>
  );
}
