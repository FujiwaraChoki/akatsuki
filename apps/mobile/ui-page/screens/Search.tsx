// A search is written: "Two conversations from Ines Duarte, labelled Contracts." The underlined parts are what
// Akatsuki understood; each can be changed. Under the sentence stands the same in search operators, for those who
// think in them, then what was found.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { parseQuery, SYS } from "@akatsuki/mail-model";
import { useStore } from "@akatsuki/pilot/react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAiEnv } from "../../src/lib/ai";
import { convex, worker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import { useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import { additionalHits, MAX_QUERY_LENGTH, searchModel, searchNow } from "../../src/vm/search";
import { useStaged } from "../logic/demo";
import { growFrom } from "../logic/heading";
import { type Row, usePageState } from "../logic/PageProvider";
import { capitalize, countOf, listSome, nameOf, personOf } from "../logic/pilot";
import { lineOf } from "../logic/places";
import { CONDITIONS, joinTerms, splitTerms, type Term, type TermContext, writeSearch } from "../logic/terms";
import { useActs } from "../logic/useActs";
import { found, useCommand } from "../logic/useCommand";
import { entryDate } from "../logic/when";
import { ActionLeaf } from "../parts/ActionLeaf";
import { Appear } from "../parts/Appear";
import { Button } from "../parts/Button";
import { CHAPTER_TOP, ChapterTop, useChapterScroll } from "../parts/Chapter";
import { CommandLine, LINE_ROOM } from "../parts/CommandLine";
import { Entry } from "../parts/Entry";
import { Field } from "../parts/Field";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { Screen } from "../parts/Screen";
import { TermLeaf } from "../parts/TermLeaf";
import { TimeLeaf } from "../parts/TimeLeaf";
import { Inline, Type, Word } from "../parts/Type";
import { MARGIN, MEASURE, MOTION } from "../theme";

const PAGE = 30;
const EXAMPLES = [
  "The contract from Halden",
  "Unread newsletters",
  "Photos from Sofia",
  "Invoices that were paid",
];

export function Search() {
  return (
    <Screen>
      <Results />
    </Screen>
  );
}

type Wide = { q: string; state: "busy" | "done" | "error"; rows: Row[]; problem?: string };

function Results() {
  const mail = useMail();
  const page = usePageState();
  const acts = useActs();
  const leaf = useLeaf();
  const ai = useAiEnv();
  const insets = useSafeAreaInsets();
  const staged = useStaged();
  const command = useCommand(acts, { elsewhere: true });
  const params = useLocalSearchParams<{ q?: string }>();
  const { y, onScroll } = useChapterScroll();
  const { now } = page;
  const { timeZone, selfEmails } = mail;

  const query = (params.q ?? "").trim();
  const [nowAt, setNowAt] = useState(() => searchNow(Date.now()));
  // biome-ignore lint/correctness/useExhaustiveDependencies: another search is asked as of now
  useEffect(() => setNowAt(searchNow(Date.now())), [query]);
  const model = useMemo(() => searchModel(query, nowAt, timeZone), [query, nowAt, timeZone]);
  const runs = mail.entitled && !model.empty && !model.tooLong;
  const results = usePaginatedQuery(api.search.threads, runs ? { q: model.query, nowAt } : "skip", {
    initialNumItems: PAGE,
  });
  const skipped =
    useQuery(
      api.search.threads,
      runs ? { q: model.query, nowAt, paginationOpts: { numItems: 1, cursor: null } } : "skip",
    )?.unsupported ?? [];
  const mine = results.results as unknown as Row[];

  // ───────────── the rest of the mailbox, asked of the provider ─────────────
  const [wide, setWide] = useState<Wide | null>(null);
  const beyond = wide?.q === query ? wide : null;
  const farther = mail.accounts.filter((a) => a.caps.serverSearch);
  const searchAll = async () => {
    const w = worker;
    if (!w || !runs || beyond?.state === "busy") return;
    setWide({ q: query, state: "busy", rows: [] });
    try {
      const all = await Promise.all(
        farther.map((a) => w.search({ accountId: a._id as Id<"mailAccounts">, q: query })),
      );
      const ids = additionalHits(
        mine.map((r) => r._id),
        all.flatMap((r) => r.threadIds as string[]),
      );
      const rows = await Promise.all(
        ids.map(
          async (id) =>
            page.rowOf(id) ??
            ((await convex
              ?.query(api.mail.getThread, { threadId: id as Id<"threads"> })
              .then((r) => r?.thread as unknown as Row | undefined)
              .catch(() => undefined)) as Row | undefined),
        ),
      );
      setWide((s) =>
        s?.q === query ? { q: query, state: "done", rows: rows.filter((r): r is Row => !!r) } : s,
      );
    } catch (e) {
      setWide((s) => (s?.q === query ? { q: query, state: "error", rows: [], problem: errorText(e) } : s));
    }
  };

  const rows = useMemo(() => {
    const known = new Set(mine.map((r) => r._id));
    return beyond ? [...mine, ...beyond.rows.filter((r) => !known.has(r._id))] : mine;
  }, [mine, beyond]);
  const loading = runs && results.status === "LoadingFirstPage";
  const older = results.status === "CanLoadMore" || results.status === "LoadingMore";

  // ───────────── the sentence ─────────────
  const terms = useMemo(() => splitTerms(query), [query]);
  const ctx = useMemo<TermContext>(
    () => ({
      people: page.people,
      now,
      timeZone,
      dayOf: (v) => {
        const { ast } = parseQuery(`after:${v}`, { nowAt, timezone: timeZone });
        return "at" in ast ? ast.at : null;
      },
    }),
    [page.people, now, timeZone, nowAt],
  );
  const sentence = writeSearch(terms, { count: loading ? null : rows.length, more: older }, ctx);
  const last = useStore(found);
  /** The words this search was made from, when Akatsuki made it. */
  const from = last?.query === query && last.sentence.toLowerCase() !== query.toLowerCase() ? last : null;
  const byAi = from?.explanation ? ai.egress("nl_search") : null;

  const ask = useCallback((next: string) => router.setParams({ q: next }), []);
  const put = (at: number | null, term: Term | null) =>
    ask(
      joinTerms(
        at === null
          ? [...terms, ...(term ? [term] : [])]
          : terms.flatMap((t, i) => (i === at ? (term ? [term] : []) : [t])),
      ),
    );
  const change = (at: number) =>
    leaf.open(<TermLeaf term={terms[at] as Term} ctx={ctx} onDone={(t) => put(at, t)} />, {
      label: "Change this part",
    });
  const add = () =>
    leaf.open(
      <LeafBody title="Only the ones">
        {CONDITIONS.filter((c) => c.ask || !terms.some((t) => t.raw === c.term)).map((c) => (
          <LeafLine
            key={c.term}
            title={c.title}
            onPress={() => {
              if (!c.ask) {
                leaf.close();
                return put(null, splitTerms(c.term)[0] ?? null);
              }
              const term: Term = { raw: c.term, not: false, field: c.term.slice(0, -1), value: "" };
              leaf.open(<TermLeaf fresh term={term} ctx={ctx} onDone={(t) => t && put(null, t)} />, {
                label: c.title,
              });
            }}
          />
        ))}
      </LeafBody>,
      { label: "Narrow it down" },
    );
  const write = () =>
    leaf.open(<OperatorsLeaf query={query} timeZone={timeZone} onDone={ask} />, {
      label: "Search operators",
    });

  useShortcuts("search", { "search.fullMailbox": () => void searchAll() });

  const once = useRef(false);
  useEffect(() => {
    if (once.current || loading) return;
    once.current = true;
    if (staged.leaf === "term") change(0);
    else if (staged.leaf === "add") add();
    else if (staged.leaf === "operators") write();
  });

  // ───────────── what a row can do ─────────────
  const open = (threadId: string) => {
    growFrom(null);
    router.navigate({ pathname: "/thread/[threadId]", params: { threadId } });
  };
  const later = (row: Row) =>
    leaf.open(<TimeLeaf purpose="later" note={lineOf(row)} onPick={(at) => acts.later([row], at, true)} />, {
      label: "Later",
    });
  const more = (row: Row) =>
    leaf.open(<ActionLeaf row={row} acts={acts} away first title={nameOf(personOf(row, selfEmails))} />, {
      label: "Actions",
    });

  const none = runs && !loading && rows.length === 0;
  const wider =
    runs && !loading && farther.length > 0 ? (
      <View style={{ paddingHorizontal: MARGIN, paddingTop: none ? 6 : 18 }}>
        {beyond?.state === "done" ? (
          <Type as="note" ink="faint" accessibilityLiveRegion="polite">
            {beyond.rows.length === 0
              ? "The whole mailbox holds nothing more."
              : `${capitalize(countOf(beyond.rows.length, "conversation", "conversations"))} came from further back.`}
          </Type>
        ) : (
          <>
            <Word
              ink={none ? "full" : "soft"}
              disabled={beyond?.state === "busy"}
              onPress={() => void searchAll()}
            >
              {beyond?.state === "busy" ? "Searching the whole mailbox" : "Search the whole mailbox"}
            </Word>
            <Type as="note" ink={beyond?.problem ? "accent" : "faint"}>
              {beyond?.problem ??
                (skipped.length > 0
                  ? `This phone cannot look for ${listSome(skipped)}. The mailbox can.`
                  : "Only the recent mail is on this phone.")}
            </Type>
          </>
        )}
      </View>
    ) : null;

  const head = (
    <View style={{ paddingHorizontal: MARGIN, paddingTop: insets.top + CHAPTER_TOP, paddingBottom: 14 }}>
      {model.empty ? (
        <>
          <Type as="title" accessibilityRole="header" style={{ paddingBottom: 22 }}>
            What are you looking for?
          </Type>
          {EXAMPLES.map((e) => (
            <Word key={e} as="past" ink="soft" onPress={() => void command.run(e)}>
              {e}
            </Word>
          ))}
        </>
      ) : (
        <>
          <Type
            as="page"
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            {...(loading && { ink: "soft" as const })}
          >
            {sentence.map((s, i) =>
              s.term === null ? (
                s.text
              ) : (
                <Inline
                  // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no other identity
                  key={i}
                  accessibilityHint="Changes this part of the search"
                  onPress={() => change(s.term as number)}
                >
                  {s.text}
                </Inline>
              ),
            )}
          </Type>
          <Type as="note" ink="faint" style={{ paddingTop: 12 }}>
            {from ? `You asked for “${from.sentence}”, read as ` : "In operators: "}
            <Inline accessibilityHint="Opens the search operators" onPress={write}>
              {query}
            </Inline>
            {`.${byAi ? ` ${byAi}.` : ""}`}
          </Type>
          {none ? null : (
            <Word ink="soft" onPress={add} style={{ alignSelf: "flex-start" }}>
              Narrow it down
            </Word>
          )}
          {[...model.errors, ...(model.tooLong ? ["A search can be 500 characters long."] : [])].map((e) => (
            <Type key={e} as="note" ink="accent">
              {e}
            </Type>
          ))}
          {none ? (
            <Appear duration={MOTION.turn} style={{ paddingTop: 22 }}>
              <Type as="past" ink="soft">
                {terms.length > 1
                  ? "Take a part of the sentence away, or look further back."
                  : "Say it with other words, or look further back."}
              </Type>
            </Appear>
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <Animated.FlatList
        data={model.empty ? [] : rows}
        keyExtractor={(r) => r._id}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={16}
        onEndReachedThreshold={1}
        onEndReached={() => results.status === "CanLoadMore" && results.loadMore(PAGE)}
        style={{ width: "100%", maxWidth: MEASURE, alignSelf: "center" }}
        contentContainerStyle={{ paddingBottom: insets.bottom + LINE_ROOM + 24 }}
        ListHeaderComponent={head}
        ListFooterComponent={wider ?? undefined}
        renderItem={({ item: r }) => (
          <Entry
            id={r._id}
            name={nameOf(personOf(r, selfEmails))}
            line={lineOf(r)}
            date={entryDate(r.lastMessageAt, now, timeZone, true)}
            fresh={r.unreadCount > 0}
            onOpen={() => open(r._id)}
            onHold={() => more(r)}
            near={{ title: "Later", run: () => later(r) }}
            far={
              r.labelKeys.includes(SYS.inbox)
                ? { title: "Archive", run: () => void acts.archive([r], undefined, true) }
                : undefined
            }
          />
        )}
      />
      <ChapterTop y={y} title={model.empty ? "Search" : (from?.sentence ?? query)} />
      <CommandLine
        command={command}
        placeholder={model.empty ? "Find something" : "Find something else"}
        examples={EXAMPLES}
        initial={{ text: staged.line, focus: staged.focus === "line" }}
      />
    </View>
  );
}

/** The query itself, for those who know the operators. */
function OperatorsLeaf({
  query,
  timeZone,
  onDone,
}: {
  query: string;
  timeZone: string;
  onDone: (q: string) => void;
}) {
  const leaf = useLeaf();
  const [text, setText] = useState(query);
  const model = searchModel(text, Date.now(), timeZone);
  const problem = model.tooLong
    ? `A search can be ${MAX_QUERY_LENGTH} characters long.`
    : (model.errors[0] ?? null);
  const go = () => {
    if (model.empty || model.tooLong) return;
    leaf.close();
    onDone(model.query);
  };
  return (
    <LeafBody
      title="In operators"
      footer={<Button title="Search" disabled={model.empty || model.tooLong} onPress={go} />}
    >
      <Field
        label="Search operators"
        bare
        autoFocus
        value={text}
        onChangeText={setText}
        returnKeyType="search"
        onSubmitEditing={go}
        problem={problem}
        note="from:ines has:attachment after:2026-11-01, a minus before what should not be there, OR between two."
      />
    </LeafBody>
  );
}
