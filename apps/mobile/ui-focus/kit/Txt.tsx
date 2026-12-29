// Text in one of the five sizes. Dynamic Type scales it; chrome that must stay on one line caps the scale.
import { Text, type TextProps, type TextStyle } from "react-native";
import { FONT, type FocusColors, TYPE, type TypeSize, useFocus } from "../theme";

export type Tone = "ink" | "soft" | "faint" | "alert" | "onGo";

export interface TxtProps extends TextProps {
  size?: TypeSize;
  tone?: Tone;
  medium?: boolean;
  /** Controls and one-line labels: grows with Dynamic Type only this far. */
  chrome?: boolean;
}

export const toneColor = (c: FocusColors, tone: Tone): string => c[tone];

export function typeStyle(size: TypeSize, medium = false): TextStyle {
  return { ...TYPE[size], fontFamily: medium ? FONT.medium : FONT.regular };
}

export function Txt({ size = "label", tone = "ink", medium, chrome, style, ...props }: TxtProps) {
  const { c } = useFocus();
  return (
    <Text
      maxFontSizeMultiplier={chrome ? 1.3 : 2}
      style={[typeStyle(size, medium), { color: toneColor(c, tone) }, style]}
      {...props}
    />
  );
}
