// Use the system symbol weight and silhouette on iOS. The SVG set covers the same actions elsewhere.
import { type SFSymbol, SymbolView } from "expo-symbols";
import { Platform } from "react-native";
import Svg, { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { ICON_DATA, type IconName } from "./_generated/iconData";

const symbols: Record<IconName, SFSymbol> = {
  "alert-circle": "exclamationmark.circle",
  all: "tray.2",
  appearance: "circle.lefthalf.filled",
  archive: "archivebox",
  "arrow-left": "arrow.left",
  "arrow-up": "arrow.up",
  bell: "bell",
  bookmark: "bookmark",
  check: "checkmark",
  "chevron-down": "chevron.down",
  "chevron-left": "chevron.left",
  "chevron-right": "chevron.right",
  "chevron-up": "chevron.up",
  clock: "clock",
  close: "xmark",
  compose: "square.and.pencil",
  download: "arrow.down.to.line",
  expand: "arrow.up.right.and.arrow.down.left",
  external: "arrow.up.right.square",
  file: "doc",
  home: "house",
  image: "photo",
  inbox: "tray",
  info: "info.circle",
  keyboard: "keyboard",
  link: "link",
  mail: "envelope",
  message: "envelope.open",
  mic: "mic",
  minimize: "minus",
  more: "ellipsis",
  octagon: "exclamationmark.octagon",
  paperclip: "paperclip",
  plus: "plus",
  reply: "arrowshape.turn.up.left",
  restore: "arrow.down.left.and.arrow.up.right",
  search: "magnifyingglass",
  send: "paperplane",
  settings: "gearshape",
  sparkle: "sparkles",
  star: "star",
  tag: "tag",
  trash: "trash",
  "triangle-alert": "exclamationmark.triangle",
  undo: "arrow.uturn.backward",
  user: "person.crop.circle",
};
const filledSymbols: Partial<Record<IconName, SFSymbol>> = {
  star: "star.fill",
  home: "house.fill",
  inbox: "tray.fill",
  bookmark: "bookmark.fill",
};

const TAGS = {
  path: Path,
  rect: Rect,
  circle: Circle,
  line: Line,
  polyline: Polyline,
  polygon: Polygon,
  ellipse: Ellipse,
};

export function Icon({
  name,
  size = 20,
  color,
  filled = false,
  strokeWidth = 1.75,
}: {
  name: IconName;
  size?: number;
  color?: string;
  /** Fill the shape too (a starred star). */
  filled?: boolean;
  strokeWidth?: number;
}) {
  const t = useTheme();
  const c = color ?? t.colors.text;
  if (Platform.OS === "ios") {
    return (
      <SymbolView
        name={(filled && filledSymbols[name]) || symbols[name]}
        size={size}
        weight={strokeWidth >= 2 || name.startsWith("chevron") ? "semibold" : "regular"}
        tintColor={c}
        accessibilityElementsHidden
        pointerEvents="none"
      />
    );
  }
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={c}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      // The browser preview passes unknown names on to the DOM, which React reports as errors.
      {...(Platform.OS === "web"
        ? { "aria-hidden": true }
        : { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" as const })}
      pointerEvents="none"
    >
      {ICON_DATA[name].map(([tag, attrs], i) => {
        const El = TAGS[tag as keyof typeof TAGS];
        if (!El) return null;
        // biome-ignore lint/suspicious/noArrayIndexKey: static geometry, never reordered
        return <El key={i} {...(attrs as object)} {...(filled ? { fill: c } : {})} />;
      })}
    </Svg>
  );
}

export type { IconName };
