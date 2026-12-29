// What is read, where it goes and what is kept: all of it, wherever the permission is asked for.
import { View } from "react-native";
import { Txt } from "./Txt";

export function ConsentWords({ managed }: { managed: boolean }) {
  return (
    <View style={{ gap: 14 }}>
      {[
        "To know who waits for you, Akatsuki looks at the sender, the subject and the preview of new mail. To have an answer ready, it reads the conversations that need one before you open them, and the ones you open.",
        managed
          ? "They are sent to Akatsuki to be read and are not stored or used for training. What you dictate goes to OpenAI, which may keep the sound for up to 30 days."
          : "They are sent to the provider you choose, with your own key, or to a computer on your own network.",
        "From the mail you send it learns how you write and who you write to. That is encrypted on your devices, so our servers cannot read it, and you can read, change and erase it in Settings.",
      ].map((text) => (
        <Txt key={text} size="body" tone="soft">
          {text}
        </Txt>
      ))}
    </View>
  );
}
