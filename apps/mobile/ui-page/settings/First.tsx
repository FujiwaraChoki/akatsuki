// The first page of the settings, as sentences: how a letter begins, how the page looks, what this phone says when
// mail arrives, and whether Akatsuki reads. Then the contents: everything that is a list has its own page.
import { api } from "@akatsuki/convex";
import { useStore } from "@akatsuki/pilot/react";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { api as billing } from "../../src/lib/clients";
import { appVersion, deviceName, getDeviceId } from "../../src/lib/device";
import { easProjectId, obtainPushToken, type PushPermission, pushPermission } from "../../src/lib/push";
import { signOutEverywhereOnDevice } from "../../src/lib/session";
import { useMail } from "../../src/state/mail";
import { FULL_MODE_WARNING, type NotificationMode, needsWarning } from "../../src/vm/notifications";
import { planStatus } from "../../src/vm/plan";
import { countOf, nameOf, numberWord } from "../logic/pilot";
import { blankStart, setBlankStart } from "../logic/state";
import { useAiChoice } from "../logic/useAiChoice";
import { AskLeaf } from "../parts/AskLeaf";
import { Chapter } from "../parts/Chapter";
import { Field } from "../parts/Field";
import { useLeaf } from "../parts/Leaf";
import { Type, Word } from "../parts/Type";
import { Aside, Change, fail, goTo, Line, type Option, Para, usePick } from "./parts";

const SECONDS = [0, 5, 10, 20, 30];
const waits = (s: number) => (s === 0 ? "goes at once" : `waits ${s > 10 ? s : numberWord(s)} seconds`);

const THEMES: readonly Option<"system" | "light" | "dark">[] = [
  { value: "system", title: "As light or dark as the phone" },
  { value: "light", title: "Always light" },
  { value: "dark", title: "Always dark" },
];
const THEME_WORDS = { system: "as light or dark as the phone", light: "always light", dark: "always dark" };

const NEWS: readonly Option<NotificationMode>[] = [
  {
    value: "private",
    title: "Only that there is mail",
    note: "“Three new messages”. No name, subject or word of it leaves Akatsuki.",
  },
  {
    value: "full",
    title: "Who wrote, and the subject",
    note: "This text passes through Expo and Apple, and stands on the lock screen.",
  },
  { value: "off", title: "Nothing", note: "On none of your devices." },
];
const NEWS_WORDS: Record<NotificationMode, string> = {
  private: "only that there is mail",
  full: "who wrote, and the subject",
  off: "nothing",
};

export function First() {
  const mail = useMail();
  const leaf = useLeaf();
  const pick = usePick();
  const ai = useAiChoice();
  const update = useMutation(api.me.updatePrefs);
  const register = useMutation(api.devices.register);
  const rules = useQuery(api.rules.list, mail.entitled ? {} : "skip");
  const snippets = useQuery(api.snippets.list, mail.entitled ? {} : "skip");
  const devices = useQuery(api.devices.list, {});
  const blank = useStore(blankStart);
  const [permission, setPermission] = useState<PushPermission>("undetermined");
  useEffect(() => {
    void pushPermission()
      .then(setPermission)
      .catch(() => setPermission("unavailable"));
  }, []);

  const { me, prefs } = mail;
  const patch = (p: Parameters<typeof update>[0]["patch"]) => update({ patch: p }).catch(fail);
  const undo = prefs?.undoSendSeconds ?? 10;
  const theme = prefs?.theme ?? "system";
  const news = prefs?.notifications ?? "private";
  const images = prefs?.remoteImages ?? "block";
  const kept = prefs?.cacheBodiesOnDevice ?? true;
  const photos = prefs?.contactPhotos === true;
  const from = mail.defaultIdentity;
  const reads = ai.status === "ready" || ai.status === "loading";

  const notify = (mode: NotificationMode) => {
    const apply = async () => {
      await patch({ notifications: mode });
      if (mode === "off") return;
      const { token, permission: now } = await obtainPushToken().catch(() => ({
        token: null,
        permission: "unavailable" as const,
      }));
      setPermission(now);
      if (token)
        await register({
          deviceId: await getDeviceId(),
          kind: "mobile",
          name: deviceName(),
          appVersion: appVersion(),
          expoPushToken: token,
        }).catch(fail);
    };
    if (!needsWarning(news, mode)) return void apply();
    leaf.open(
      <AskLeaf
        title={FULL_MODE_WARNING.title}
        text={FULL_MODE_WARNING.body}
        yes="Show who wrote"
        no={FULL_MODE_WARNING.cancel}
        onYes={() => void apply()}
      />,
      { label: FULL_MODE_WARNING.title },
    );
  };
  // The words of vm/notifications.ts are for developers; here it is only said that nothing will be heard, and why.
  const blocked =
    news === "off"
      ? null
      : permission === "denied"
        ? "Notifications are turned off for Akatsuki in the settings of this phone."
        : easProjectId() === null || permission === "unavailable"
          ? "This phone cannot get notifications from this version of Akatsuki."
          : null;
  const plan = planStatus(me?.entitlement, me?.billing, Date.now(), mail.timeZone);
  const count = (n: number | undefined) => (n ? numberWord(n) : null);

  return (
    <Chapter title="Settings" lead={me ? me.email : ""}>
      {reads || ai.status === "consent" ? (
        <Para first>
          {"A conversation opens with "}
          <Change
            onPress={() =>
              pick(
                "How should a letter begin?",
                [
                  {
                    value: false,
                    title: "With a reply already written",
                    note: "“Write it myself” is on every letter.",
                  },
                  {
                    value: true,
                    title: "With a blank message",
                    note: "You write. “Let Akatsuki write it” brings its version.",
                  },
                ],
                blank,
                setBlankStart,
              )
            }
          >
            {blank ? "a blank message" : "a reply already written"}
          </Change>
          {from ? (
            <>
              {", from "}
              <Change onPress={() => goTo("mailboxes")}>{nameOf(from)}</Change>
            </>
          ) : null}
          {". After you press Send it "}
          <Undo />
          {undo > 0 ? ", so you can take it back." : "."}
        </Para>
      ) : (
        <Para first>
          {"You write every letter yourself"}
          {from ? (
            <>
              {", from "}
              <Change onPress={() => goTo("mailboxes")}>{nameOf(from)}</Change>
            </>
          ) : null}
          {". After you press Send it "}
          <Undo />
          {undo > 0 ? ", so you can take it back." : "."}
        </Para>
      )}
      <Para>
        {"Akatsuki "}
        <Change onPress={() => goTo("ai")}>
          {reads ? "reads your mail and writes for you" : "does not read your mail"}
        </Change>
        {". Your mail is with "}
        <Change onPress={() => goTo("mailboxes")}>
          {mail.accounts.length === 0 ? "nobody yet" : countOf(mail.accounts.length, "mailbox", "mailboxes")}
        </Change>
        .
      </Para>
      <Para>
        {"The page is "}
        <Change
          onPress={() => pick("How should the page look?", THEMES, theme, (v) => void patch({ theme: v }))}
        >
          {THEME_WORDS[theme]}
        </Change>
        {". Pictures in letters "}
        <Change
          onPress={() =>
            pick<"block" | "proxy">(
              "Pictures from the web",
              [
                {
                  value: "block",
                  title: "Wait until I ask for them",
                  note: "Whoever wrote does not learn that you opened it.",
                },
                {
                  value: "proxy",
                  title: "Come by themselves",
                  note: "Through Akatsuki, so nobody sees your address or where you are.",
                },
              ],
              images,
              (v) => void patch({ remoteImages: v }),
            )
          }
        >
          {images === "block" ? "wait until you ask for them" : "come by themselves"}
        </Change>
        {", and faces from your contacts "}
        <Change
          onPress={() =>
            pick(
              "Faces from your contacts",
              [
                {
                  value: true,
                  title: "Show them",
                  note: "When you open a person. Google and Outlook ask you once for each mailbox.",
                },
                { value: false, title: "Do not look them up" },
              ],
              photos,
              (v) => {
                void patch({ contactPhotos: v });
                if (v) goTo("mailboxes");
              },
            )
          }
        >
          {photos ? "are shown" : "are not looked up"}
        </Change>
        .
      </Para>
      <Para>
        {"When mail arrives, this phone says "}
        <Change onPress={() => pick("When mail arrives", NEWS, news, notify)}>{NEWS_WORDS[news]}</Change>
        {". What you opened "}
        <Change
          onPress={() =>
            pick(
              "Letters you opened",
              [
                {
                  value: true,
                  title: "Stay on this phone",
                  note: "Up to 300 MB, for the train and for speed.",
                },
                {
                  value: false,
                  title: "Do not stay on this phone",
                  note: "They are fetched again each time.",
                },
              ],
              kept,
              (v) => void patch({ cacheBodiesOnDevice: v }),
            )
          }
        >
          {kept ? "stays on it" : "does not stay on it"}
        </Change>
        , to be read without a connection.
      </Para>
      {blocked ? <Aside>{blocked}</Aside> : null}

      <View style={{ paddingTop: 34 }}>
        <Line title="Mailboxes and signatures" onPress={() => goTo("mailboxes")} />
        <Line title="Labels" onPress={() => goTo("labels")} />
        <Line title="Rules" detail={count(rules?.length)} onPress={() => goTo("rules")} />
        <Line title="Snippets" detail={count(snippets?.length)} onPress={() => goTo("snippets")} />
        <Line title="What Akatsuki remembers" onPress={() => goTo("memory")} />
        <Line title="Gestures and keys" onPress={() => goTo("help")} />
        <Line title="Devices" detail={count(devices?.length)} onPress={() => goTo("devices")} />
        <Line title="Plan" detail={plan.title} onPress={() => goTo("plan")} />
      </View>

      <Leaving />
    </Chapter>
  );

  function Undo() {
    return (
      <Change
        onPress={() =>
          pick(
            "After you press Send",
            SECONDS.map((s) => ({
              value: s,
              title: s === 0 ? "It goes at once" : `It waits ${s > 10 ? s : numberWord(s)} seconds`,
            })),
            undo,
            (v) => void patch({ undoSendSeconds: v }),
          )
        }
      >
        {waits(undo)}
      </Change>
    );
  }
}

function Leaving() {
  const mail = useMail();
  const leaf = useLeaf();
  const remove = useMutation(api.me.deleteAccount);
  const out = () =>
    leaf.open(
      <AskLeaf
        title="Sign out?"
        text="Mail, letters and AI keys that are kept on this phone are removed from it. Letters in Drafts stay with your provider."
        yes="Sign out"
        no="Stay"
        onYes={() =>
          void signOutEverywhereOnDevice()
            .catch(() => {})
            .then(() => router.replace("/sign-in"))
        }
      />,
      { label: "Sign out" },
    );
  const drop = async () => {
    if (mail.me?.entitlement.state !== "selfhost")
      try {
        if (!billing) throw new Error("no billing");
        await billing.cancel({ immediately: true });
      } catch {
        return fail("Your plan could not be cancelled, so the account was not deleted. Try again.");
      }
    try {
      await remove({ confirm: "DELETE" });
      await signOutEverywhereOnDevice().catch(() => {});
      router.replace("/sign-in");
    } catch (e) {
      fail(e);
    }
  };
  return (
    <View style={{ paddingTop: 34 }}>
      <Word onPress={out} style={{ alignSelf: "flex-start" }}>
        Sign out
      </Word>
      <Word
        ink="faint"
        onPress={() => leaf.open(<Gone onYes={() => void drop()} />, { label: "Delete account" })}
        style={{ alignSelf: "flex-start" }}
      >
        Delete the account
      </Word>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 20, paddingTop: 18 }}>
        <Type as="note" ink="faint">
          {`Akatsuki ${appVersion()}`}
        </Type>
        {(["Terms", "Privacy"] as const).map((x) => (
          <Word
            key={x}
            as="note"
            ink="faint"
            accessibilityRole="link"
            onPress={() => void Linking.openURL(`https://akatsuki.vc/${x.toLowerCase()}`)}
          >
            {x}
          </Word>
        ))}
      </View>
    </View>
  );
}

/** The only thing here that nothing brings back: it is written, not tapped. */
function Gone({ onYes }: { onYes: () => void }) {
  const [typed, setTyped] = useState("");
  return (
    <AskLeaf
      title="Delete your Akatsuki account?"
      text="Your mailboxes are disconnected, and your settings, rules and everything Akatsuki keeps for you are deleted. The mail at your providers is not touched. This cannot be undone."
      yes="Delete the account"
      no="Keep it"
      disabled={typed.trim().toLowerCase() !== "delete"}
      onYes={onYes}
    >
      <Field
        label="Write “delete” to go on"
        value={typed}
        onChangeText={setTyped}
        style={{ marginBottom: 6 }}
      />
    </AskLeaf>
  );
}
