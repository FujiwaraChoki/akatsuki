// The look of Focus (docs/redesign/FOCUS.md): Geist only, five sizes, two weights, grey steps, one sheet of paper.
// Every colour comes from @akatsuki/tokens through the app's theme; nothing here names one.
import { rgba } from "@akatsuki/tokens";
import { useMemo } from "react";
import { Easing } from "react-native-reanimated";
import { useTheme } from "../src/theme/ThemeProvider";
import { blend, FONT_FAMILIES, type Theme } from "../src/theme/theme";

/** 13 / 15 / 17 / 22 / 34. A size that is not here does not exist. */
export const TYPE = {
  small: { fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  label: { fontSize: 15, lineHeight: 20, letterSpacing: -0.1 },
  body: { fontSize: 17, lineHeight: 25, letterSpacing: -0.2 },
  ask: { fontSize: 22, lineHeight: 28, letterSpacing: -0.5 },
  title: { fontSize: 34, lineHeight: 40, letterSpacing: -1.2 },
} as const;
export type TypeSize = keyof typeof TYPE;

export const FONT = { regular: FONT_FAMILIES.sans400, medium: FONT_FAMILIES.sans500 } as const;

/** The 8 pt grid, by role. */
export const SPACE = {
  /** The text edge of every screen, and of the paper's content plus its inset. */
  edge: 24,
  /** Between the screen and the paper. */
  inset: 8,
  /** The text edge inside the paper: with `inset` it is the page's own edge, so both texts share one line. */
  paper: 16,
  /** The smallest target. */
  hit: 44,
} as const;

export const RADIUS = { paper: 32, field: 24, card: 40, menu: 24, thumb: 8 } as const;

/** How long a change of state takes, in ms, and the curves it follows. */
export const MOTION = {
  quick: 160,
  base: 240,
  next: 320,
  out: Easing.bezier(0.22, 0.8, 0.24, 1),
  leave: Easing.bezier(0.4, 0, 0.7, 0.4),
  /** Something that was held and is let go. */
  spring: { duration: 340, dampingRatio: 0.9 },
} as const;

export interface FocusColors {
  /** The page their words are on. */
  page: string;
  /** What lies under the pages: the edge at the bottom of the screen. */
  desk: string;
  /** The page that waits under the one in front. */
  lip: string;
  /** The sheet your words are on, and what floats above everything (sheets, menus without glass). */
  paper: string;
  paperLine: string;
  /** A control resting on paper: fields, quiet buttons. */
  well: string;
  wellPressed: string;
  ink: string;
  soft: string;
  faint: string;
  line: string;
  /** The one thing that moves you forward. */
  go: string;
  goPressed: string;
  onGo: string;
  /** The same red as text: a blank that holds Send, an error, a destructive choice. */
  alert: string;
  alertWash: string;
  scrim: string;
  shadow: string;
  shadowHigh: string;
  /** Under a whole page of the deck. */
  shadowPage: string;
}

export function focusColors(t: Theme): FocusColors {
  const dark = t.mode === "dark";
  const c = t.colors;
  return {
    page: c.background,
    desk: blend(t.mode, dark ? 0.1 : 0.07),
    lip: blend(t.mode, dark ? 0.05 : 0.025),
    paper: dark ? blend("dark", 0.07) : c.background,
    paperLine: dark ? blend("dark", 0.16) : blend("light", 0.07),
    well: blend(t.mode, dark ? 0.13 : 0.05),
    wellPressed: blend(t.mode, dark ? 0.2 : 0.1),
    ink: c.text,
    soft: c.tertiary,
    faint: blend(t.mode, dark ? 0.62 : 0.62),
    line: c.borderSubtle,
    go: c.accent,
    goPressed: dark ? rgba("dark", "accent", 0.75) : rgba("light", "accent", 0.85),
    onGo: c.onAccent,
    alert: c.accentText,
    alertWash: c.accentWash,
    scrim: c.scrim,
    shadow: dark
      ? "none"
      : `0 1px 2px ${rgba("light", "foreground", 0.05)}, 0 12px 40px ${rgba("light", "foreground", 0.12)}`,
    shadowHigh: dark
      ? `0 24px 64px ${rgba("dark", "background", 0.8)}`
      : `0 24px 64px ${rgba("light", "foreground", 0.2)}`,
    shadowPage: dark
      ? `0 2px 16px ${rgba("dark", "background", 0.7)}`
      : `0 1px 16px ${rgba("light", "foreground", 0.1)}`,
  };
}

export interface Focus {
  c: FocusColors;
  dark: boolean;
  /** The app's theme, for shared helpers that want it. */
  base: Theme;
}

export function useFocus(): Focus {
  const base = useTheme();
  return useMemo(() => ({ c: focusColors(base), dark: base.mode === "dark", base }), [base]);
}
