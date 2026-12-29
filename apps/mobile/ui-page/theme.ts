// The design tokens of Page (docs/redesign/PAGE.md, iOS). Colours come from @akatsuki/tokens through src/theme; this
// file adds Page's own type scale, inks and motion. Nothing in ui-page writes a colour, a font or a duration itself.
import { rgba, type ThemeMode } from "@akatsuki/tokens";
import { useMemo } from "react";
import { Platform } from "react-native";
import { Easing } from "react-native-reanimated";
import { useTheme } from "../src/theme/ThemeProvider";
import { blend, FONT_FAMILIES } from "../src/theme/theme";

/** The page is set in Instrument Serif, machinery in Geist. Sizes are exact: nothing in between. */
export const TYPE = {
  /** The day at the top of the page, and the question a new letter starts with. */
  title: { fontFamily: FONT_FAMILIES.serif, fontSize: 40, lineHeight: 44, letterSpacing: -0.5 },
  /** Today: what needs you, and the sentence a conversation opens with. */
  page: { fontFamily: FONT_FAMILIES.serif, fontSize: 27, lineHeight: 36, letterSpacing: -0.15 },
  /** Days in the past, set-aside mail, leaf titles. */
  past: { fontFamily: FONT_FAMILIES.serif, fontSize: 22, lineHeight: 30, letterSpacing: -0.05 },
  /** Letters: theirs and yours. */
  text: { fontFamily: FONT_FAMILIES.sans400, fontSize: 16, lineHeight: 25, letterSpacing: 0 },
  /** Words that do something. */
  word: { fontFamily: FONT_FAMILIES.sans500, fontSize: 16, lineHeight: 22, letterSpacing: -0.1 },
  /** Bylines, times, file names, provenance. */
  note: { fontFamily: FONT_FAMILIES.sans400, fontSize: 13, lineHeight: 18, letterSpacing: 0.05 },
} as const;
export type TypeName = keyof typeof TYPE;

/** How far Dynamic Type may go before a line of the page holds too few words to read. */
export const MAX_SCALE: Record<TypeName, number> = {
  title: 1.25,
  page: 1.4,
  past: 1.5,
  text: 2,
  word: 1.5,
  note: 1.7,
};

/** `full` needs you, `soft` is worth reading, `faint` may be skipped. */
export type InkName = "full" | "soft" | "faint" | "accent" | "onAccent" | "clear";

/** The page's side margin, and the measure it stops at on wide windows. */
export const MARGIN = 24;
export const MEASURE = 620;
export const HIT = 44;
/** Height of the command line at rest. */
export const LINE = 52;

export const MOTION = {
  quick: 140,
  turn: 220,
  unfold: 320,
  ease: Easing.bezier(0.22, 0.8, 0.24, 1),
  /** The curve of the iOS keyboard. */
  keyboard: Easing.bezier(0.38, 0.7, 0.125, 1),
  spring: { damping: 26, stiffness: 260, mass: 0.9 },
} as const;

function make(mode: ThemeMode) {
  return {
    ink: {
      full: blend(mode, 1),
      soft: blend(mode, 0.76),
      faint: blend(mode, 0.6),
      accent: "",
      onAccent: "",
      clear: rgba(mode, "foreground", 0),
    } as Record<InkName, string>,
    /** A leaf laid on the page: the same paper, lifted by a shadow in light and by its tone in dark. */
    leaf: mode === "dark" ? blend(mode, 0.075) : blend(mode, 0),
    /** Pressed, and the ground of a field. */
    wash: blend(mode, mode === "dark" ? 0.13 : 0.05),
    /** Under a word that is still missing. */
    missing: rgba(mode, "foreground", mode === "dark" ? 0.2 : 0.11),
    rule: rgba(mode, "foreground", 0.12),
    /** The underline of words inside a sentence. */
    thread: rgba(mode, "foreground", 0.3),
    /** Over the page while a leaf is open: it falls to a quarter of its ink. */
    veil: rgba(mode, "background", mode === "dark" ? 0.7 : 0.78),
    paper: blend(mode, 0),
    paperClear: rgba(mode, "background", 0),
    shadow:
      mode === "dark"
        ? `0 24px 60px -12px ${rgba(mode, "background", 0.9)}, 0 0 0 0.5px ${rgba(mode, "foreground", 0.1)}`
        : `0 24px 60px -16px ${rgba(mode, "foreground", 0.28)}, 0 0 0 0.5px ${rgba(mode, "foreground", 0.08)}`,
  };
}
const INKS = { light: make("light"), dark: make("dark") };

export function usePage() {
  const t = useTheme();
  return useMemo(() => {
    const page = INKS[t.mode];
    return {
      ...page,
      ink: { ...page.ink, accent: t.colors.accentText, onAccent: t.colors.onAccent },
      accent: t.colors.accent,
      dawn: t.colors.dawn,
      mode: t.mode,
      theme: t,
    };
  }, [t]);
}
export type PageTheme = ReturnType<typeof usePage>;

/** A scroll edge: paper that covers what passes under it and lets go of it over `from` to `to` (points). */
export function edge(p: PageTheme, side: "top" | "bottom", from: number, to: number): object {
  const image = `linear-gradient(to ${side === "top" ? "bottom" : "top"}, ${p.paper} ${from}px, ${p.paperClear} ${to}px)`;
  return Platform.OS === "web" ? { backgroundImage: image } : { experimental_backgroundImage: image };
}
