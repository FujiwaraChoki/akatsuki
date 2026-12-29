// The plan: what a command will do, before it does it. It rises out of the line. Every conversation can be taken out;
// one button says what happens, and nothing happens without it.
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { LinearTransition, useReducedMotion } from "react-native-reanimated";
import * as haptics from "../../src/lib/haptics";
import { type ActPlan, type Intent, withoutItem } from "../logic/pilot";
import type { Waiting } from "../logic/useCommand";
import { HIT, MOTION, usePage } from "../theme";
import { Button } from "./Button";
import { Glyph } from "./Glyph";
import { LeafLine } from "./Leaf";
import { Type, Word } from "./Type";

export function PlanCard({
  plan,
  onChange,
  onRun,
  onChoose,
  onAgain,
  onDismiss,
}: {
  plan: Waiting;
  onChange: (plan: ActPlan | null) => void;
  onRun: (plan: ActPlan) => void;
  onChoose: (intent: Intent) => void;
  onAgain: () => void;
  onDismiss: () => void;
}) {
  const p = usePage();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  return (
    <View
      accessibilityRole="summary"
      accessibilityLiveRegion="polite"
      style={{
        borderRadius: 30,
        borderCurve: "continuous",
        backgroundColor: p.leaf,
        boxShadow: p.shadow,
        overflow: "hidden",
      }}
    >
      <Type
        as="past"
        accessibilityRole="header"
        style={{ paddingHorizontal: 22, paddingTop: 18, paddingBottom: 6 }}
      >
        {plan.title}
      </Type>
      {plan.kind === "act" ? (
        <>
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={{ flexGrow: 0, maxHeight: Math.min(height * 0.42, 6.5 * 54) }}
            contentContainerStyle={{ paddingLeft: 22, paddingRight: 8, paddingBottom: 6 }}
          >
            {plan.items.map((item) => (
              <Animated.View
                key={item.threadIds[0]}
                layout={reduced ? undefined : LinearTransition.duration(MOTION.turn)}
                style={{ flexDirection: "row", alignItems: "center", minHeight: 54 }}
              >
                <View style={{ flex: 1 }}>
                  <Type as="word" numberOfLines={1} style={{ fontSize: 15, lineHeight: 20 }}>
                    {item.name}
                  </Type>
                  <Type as="note" ink="faint" numberOfLines={1}>
                    {item.line}
                  </Type>
                </View>
                {plan.items.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Leave out ${item.name}, ${item.line}`}
                    onPress={() => {
                      haptics.tick();
                      onChange(withoutItem(plan, item.threadIds[0]!));
                    }}
                    style={({ pressed }) => ({
                      width: HIT,
                      height: HIT,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: pressed ? 0.4 : 1,
                    })}
                  >
                    <Glyph name="close" size={13} color={p.ink.faint} />
                  </Pressable>
                ) : null}
              </Animated.View>
            ))}
          </ScrollView>
          {plan.partial ? (
            <Type as="note" ink="faint" style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
              Only the mail on this phone was looked at. There may be more.
            </Type>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 20, padding: 10, paddingLeft: 22 }}>
            <Word onPress={onDismiss} ink="soft">
              Cancel
            </Word>
            <Button title={plan.button} onPress={() => onRun(plan)} style={{ flex: 1 }} />
          </View>
        </>
      ) : plan.kind === "question" ? (
        <View style={{ paddingHorizontal: 22, paddingBottom: 12 }}>
          {plan.choices.map((c) => (
            <LeafLine
              key={`${c.label} ${c.detail}`}
              title={c.label}
              note={c.detail}
              onPress={() => onChoose(c.intent)}
            />
          ))}
        </View>
      ) : (
        <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
          {plan.kind === "error" && plan.retryable ? (
            <Word onPress={onAgain}>Try again</Word>
          ) : (
            <View style={{ height: 8 }} />
          )}
        </View>
      )}
    </View>
  );
}
