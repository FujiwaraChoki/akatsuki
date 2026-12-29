// The search field, where the thumb is. It rides on the keyboard, and Return hands a sentence to Akatsuki.
import { type ComponentRef, type Ref, useImperativeHandle, useRef } from "react";
import { TextInput, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "../../src/components/Glass";
import { fieldStyle, IconButton } from "../kit/Button";
import { Glyph } from "../kit/Glyph";
import { useKeyboard } from "../kit/keyboard";
import { useFocus } from "../theme";
import type { Search } from "./useSearch";

export const DOCK = 52;

export interface DockHandle {
  focus(): void;
  blur(): void;
}

export function SearchDock({
  search,
  onFocus,
  onBlur,
  onClose,
  open,
  ref,
}: {
  search: Search;
  onFocus: () => void;
  onBlur: () => void;
  /** Leaves the search: the field is empty again and the place is back. */
  onClose: () => void;
  open: boolean;
  ref?: Ref<DockHandle>;
}) {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
  }));
  const rest = Math.max(insets.bottom - 6, 16);
  const lift = useAnimatedStyle(() => ({ bottom: Math.max(rest, keyboard.height.get() + 8) }));
  return (
    <Animated.View style={[{ position: "absolute", left: 16, right: 16, zIndex: 12 }, lift]}>
      <Glass style={{ borderRadius: DOCK / 2 }}>
        <View
          style={{
            height: DOCK,
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: 18,
            paddingRight: 4,
          }}
        >
          <Glyph name="search" size={18} color={c.soft} />
          <TextInput
            ref={input}
            testID="search"
            accessibilityLabel="Search your mail"
            accessibilityHint={search.canRead ? "Write a sentence and press Search" : undefined}
            value={search.line}
            onChangeText={search.type}
            onFocus={onFocus}
            onBlur={onBlur}
            onSubmitEditing={() => {
              void search.submit();
              input.current?.blur();
            }}
            submitBehavior="submit"
            placeholder={search.canRead ? "Say what you are looking for" : "Search"}
            placeholderTextColor={c.faint}
            selectionColor={c.ink}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            enterKeyHint="search"
            maxLength={500}
            maxFontSizeMultiplier={1.3}
            style={[fieldStyle(c.ink), { flex: 1, height: DOCK, marginLeft: 12 }]}
          />
          {open || search.active ? (
            <IconButton
              testID="search-close"
              name="close"
              size={15}
              color={c.soft}
              label={search.active ? "Clear the search" : "Close the search"}
              onPress={onClose}
            />
          ) : null}
        </View>
      </Glass>
    </Animated.View>
  );
}
