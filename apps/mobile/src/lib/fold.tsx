// The fold of an iPhone Duo (or an Android foldable): UIKit reserved division regions / Jetpack FoldingFeature
// through react-native-reserved-regions. A `FoldProvider` defines the coordinate space; `useFold()` reads the
// vertical fold inside it, or null on a flat screen, a folded Duo, web, and SDKs before iOS 27.1.
import { useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { ReservedRegionsProvider, useReservedRegions } from "react-native-reserved-regions";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type Fold, overlayFrame } from "../vm/split";

export const FoldProvider = ReservedRegionsProvider;

export function useFold(): Fold | null {
  const regions = useReservedRegions();
  return useMemo(() => {
    const d = regions.find((r) => r.kind === "division" && r.frame.height > r.frame.width);
    return d ? { x: d.frame.x, width: d.frame.width } : null;
  }, [regions]);
}

/**
 * Left and right edges for a sheet, menu or toast that spans the window: clear of the vertical bar rail, and on
 * an open Duo on the trailing side of the fold so nothing is read across the crease. Call it under the root
 * `FoldProvider` (window coordinates).
 */
export function useOverlayFrame(): { left: number; right: number } {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const fold = useFold();
  return useMemo(
    () => overlayFrame(width, { left: insets.left, right: insets.right }, fold),
    [width, insets.left, insets.right, fold],
  );
}
