import type { ReactNode } from "react";
import { ScrollView } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { Header, HeaderButton } from "./Header";
import { SheetModal } from "./SheetModal";
import { Screen } from "./ui";

/** Measure the sheet's own safe area and keep Cancel accessible even on long forms. */
export function SettingsSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <SheetModal visible presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaProvider>
        <Screen edges={["top", "bottom", "left", "right"]}>
          <Header
            title={title}
            variant="bar"
            right={<HeaderButton label="Cancel" icon="close" onPress={onClose} />}
          />
          <ScrollView
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: t.space[2], gap: t.space[2] }}
          >
            {children}
          </ScrollView>
        </Screen>
      </SafeAreaProvider>
    </SheetModal>
  );
}
