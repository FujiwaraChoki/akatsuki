// A person: their address, what you have with them, and a letter to them.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Image, View } from "react-native";
import { useAvatars } from "../../src/lib/avatars";
import { useMail } from "../../src/state/mail";
import { type Row, usePageState } from "../logic/PageProvider";
import { type Addr, cleanSubject, nameOf } from "../logic/pilot";
import { rowDate } from "../logic/when";
import { usePage } from "../theme";
import { unread } from "./a11y";
import { FACE, LeafBody, LeafLine, useLeaf } from "./Leaf";
import { Type } from "./Type";

export function PersonLeaf({
  person,
  threadId,
  onOpen,
}: {
  person: Addr;
  /** The conversation on screen is not listed. */
  threadId?: string;
  onOpen: (threadId: string) => void;
}) {
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const [rows, setRows] = useState<Row[] | null>(null);
  const { search } = page;
  useEffect(() => {
    let live = true;
    void search(`from:${person.email}`)
      .then((r) => live && setRows(r))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [search, person.email]);
  const others = (rows ?? []).filter((r) => r._id !== threadId).slice(0, 5);
  return (
    <LeafBody title={nameOf(person)} face={<Face email={person.email} />}>
      {person.name ? (
        <Type as="note" ink="faint" selectable style={{ marginTop: -8, marginBottom: 10 }}>
          {person.email}
        </Type>
      ) : null}
      <LeafLine
        title="Write a new letter"
        onPress={() => {
          leaf.close();
          router.navigate({ pathname: "/compose", params: { to: person.email, name: person.name ?? "" } });
        }}
      />
      {others.map((r) => (
        <LeafLine
          key={r._id}
          ink="soft"
          title={cleanSubject(r.subject) || r.snippet}
          detail={rowDate(r.lastMessageAt, page.now, mail.timeZone)}
          onPress={() => {
            leaf.close();
            onOpen(r._id);
          }}
        />
      ))}
    </LeafBody>
  );
}

/** Their picture from the contacts, or the mark of a company. Without one there is nothing: a name needs no initials. */
function Face({ email }: { email: string }) {
  const p = usePage();
  const avatar = useAvatars([email]).get(email.trim().toLowerCase());
  const [failed, setFailed] = useState(false);
  if (!avatar || failed) return null;
  const logo = avatar.kind === "logo";
  return (
    <View
      {...unread()}
      style={{
        width: FACE,
        height: FACE,
        borderRadius: logo ? 12 : FACE / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: p.wash,
      }}
    >
      <Image
        source={{ uri: avatar.url }}
        onError={() => setFailed(true)}
        resizeMode={logo ? "contain" : "cover"}
        style={logo ? { width: 28, height: 28 } : { width: FACE, height: FACE }}
      />
    </View>
  );
}
