// SF Symbols on iOS; elsewhere (the browser preview, Android) the closest icon of the app's own set.
import { type SFSymbol, SymbolView } from "expo-symbols";
import { Platform } from "react-native";
import Svg, { Circle, Line, Path, Polyline, Rect } from "react-native-svg";
import { ICON_DATA, type IconName } from "../../src/components/_generated/iconData";

const NAMES = {
  archive: ["archivebox", "archive"],
  back: ["chevron.backward", "chevron-left"],
  bell: ["bell", "bell"],
  check: ["checkmark", "check"],
  clip: ["paperclip", "paperclip"],
  clock: ["clock", "clock"],
  close: ["xmark", "close"],
  compose: ["square.and.pencil", "compose"],
  down: ["chevron.down", "chevron-down"],
  file: ["doc", "file"],
  pass: ["arrowshape.turn.up.right", "external"],
  forward: ["chevron.forward", "chevron-right"],
  gear: ["gearshape", "settings"],
  image: ["photo", "image"],
  mail: ["tray.full", "all"],
  mic: ["mic", "mic"],
  micOn: ["mic.fill", "mic"],
  more: ["ellipsis", "more"],
  plus: ["plus", "plus"],
  redo: ["arrow.uturn.forward", "restore"],
  search: ["magnifyingglass", "search"],
  spam: ["exclamationmark.octagon", "octagon"],
  star: ["star", "star"],
  starred: ["star.fill", "star"],
  stop: ["stop.fill", "minimize"],
  tag: ["tag", "tag"],
  trash: ["trash", "trash"],
  undo: ["arrow.uturn.backward", "undo"],
  unread: ["envelope.badge", "message"],
  up: ["arrow.up", "arrow-up"],
  block: ["hand.raised", "octagon"],
  inbox: ["tray", "inbox"],
  move: ["tray.and.arrow.down", "inbox"],
  read: ["envelope.open", "mail"],
  select: ["checkmark.circle", "check"],
  send: ["paperplane", "send"],
  draft: ["square.and.pencil", "compose"],
} as const satisfies Record<string, readonly [SFSymbol, IconName]>;
export type GlyphName = keyof typeof NAMES;

const TAGS = { path: Path, rect: Rect, circle: Circle, line: Line, polyline: Polyline } as const;

export function Glyph({
  name,
  size = 18,
  color,
  strong = false,
}: {
  name: GlyphName;
  size?: number;
  color: string;
  strong?: boolean;
}) {
  const [ios, other] = NAMES[name];
  if (Platform.OS === "ios")
    return (
      <SymbolView
        name={ios}
        size={size}
        weight={strong ? "semibold" : "regular"}
        tintColor={color}
        accessibilityElementsHidden
        pointerEvents="none"
      />
    );
  const filled = name === "starred" || name === "micOn" || name === "stop";
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? color : "none"}
      stroke={color}
      strokeWidth={strong ? 2.2 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
    >
      {ICON_DATA[other].map(([tag, attrs]) => {
        const El = TAGS[tag as keyof typeof TAGS];
        return El ? <El key={JSON.stringify(attrs)} {...(attrs as object)} /> : null;
      })}
    </Svg>
  );
}
