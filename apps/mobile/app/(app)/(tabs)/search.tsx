// Search (§11): the shared grammar parsed on the device for chips and errors, `search.threads` on Convex for
// headers and snippets, and "Search the full mailbox" through the worker's provider search for the rest.
// "Search with AI" (§11 NL search, feature `nl_search`) turns a sentence into the same grammar, shown as an
// editable query with the model's explanation and where the sentence went; it never runs anything else.

import { AiFeatureError, nlSearchToQuery } from "@akatsuki/ai";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useFocusEffect } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { EgressLine } from "../../../src/components/Egress";
import { EmptyState } from "../../../src/components/EmptyState";
import { Glass, GlassGroup } from "../../../src/components/Glass";
import { HeaderButton } from "../../../src/components/Header";
import { Icon } from "../../../src/components/Icon";
import { useTabBottom } from "../../../src/components/MailNavigation";
import { ReadingSplit } from "../../../src/components/ReadingSplit";
import { ThreadList } from "../../../src/components/ThreadList";
import {
  AppTextInput,
  Button,
  Chip,
  NO_OUTLINE,
  Row,
  Screen,
  Section,
  Spinner,
  Txt,
} from "../../../src/components/ui";
import { aiStatusText, useAiEnv } from "../../../src/lib/ai";
import { worker } from "../../../src/lib/clients";
import { errorText } from "../../../src/lib/errors";
import { useShortcuts } from "../../../src/state/keyboard";
import { useMail } from "../../../src/state/mail";
import { useReading } from "../../../src/state/reading";
import { leaveMailTab, useHideTabBar } from "../../../src/state/tabBar";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { displayName } from "../../../src/vm/format";
import {
  additionalHits,
  insertOperator,
  MAX_QUERY_LENGTH,
  OPERATOR_HINTS,
  SEARCH_DEBOUNCE_MS,
  searchModel,
  searchNow,
  unsupportedNotice,
} from "../../../src/vm/search";
import type { ThreadRowLike } from "../../../src/vm/threadList";

function ProviderHit({ threadId }: { threadId: string }) {
  const reading = useReading();
  const r = useQuery(api.mail.getThread, { threadId: threadId as Id<"threads"> });
  if (!r) return null;
  return (
    <Row
      title={r.thread.subject || "(no subject)"}
      detail={displayName(r.thread.lastFrom)}
      onPress={() => reading?.open(threadId)}
    />
  );
}

export default function Search() {
  const t = useTheme();
  const mail = useMail();
  const input = useRef<ComponentRef<typeof AppTextInput>>(null);
  const revision = useRef(0);
  const focusOnEntry = useRef(true);
  const bottomInset = useTabBottom() + 16;
  const [selecting, setSelecting] = useState(false);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [nowAt, setNowAt] = useState(() => searchNow(Date.now()));
  const [provider, setProvider] = useState<{
    state: "idle" | "busy" | "done" | "error";
    ids: string[];
    error?: string;
  }>({ state: "idle", ids: [] });

  const ai = useAiEnv();
  const splits = useQuery(api.splits.list, mail.entitled ? {} : "skip");
  const [nl, setNl] = useState<{ state: "idle" | "busy" | "done" | "error"; text?: string; from?: string }>({
    state: "idle",
  });
  // Native tabs can mount Search in the background. Only show the keyboard on
  // entry, and leave existing results readable when returning from a thread.
  useFocusEffect(
    useCallback(() => {
      const frame = requestAnimationFrame(() => {
        if (focusOnEntry.current) input.current?.focus();
      });
      return () => {
        cancelAnimationFrame(frame);
        input.current?.blur();
      };
    }, []),
  );

  const edit = (value: string) => {
    // An edit supersedes both asynchronous searches, even when the user retypes a previous query.
    revision.current++;
    setText(value);
    setProvider({ state: "idle", ids: [] });
    setNl({ state: "idle" });
    focusOnEntry.current = !value.trim();
    if (!value.trim()) {
      setQuery("");
      setSelecting(false);
    }
  };
  const submit = () => {
    setQuery(text);
    setNowAt(searchNow(Date.now()));
    input.current?.blur();
  };
  const askAi = async () => {
    const sentence = text.trim();
    if (!sentence || nl.state === "busy") return;
    const version = revision.current;
    setNl({ state: "busy" });
    try {
      const status = await ai.check("nl_search");
      if (version !== revision.current) return;
      if (status !== "ready") {
        setNl({ state: "error", text: aiStatusText(status) });
        return;
      }
      const context = await ai.context();
      if (version !== revision.current) return;
      const out = await nlSearchToQuery(
        {
          query: sentence,
          timezone: mail.timeZone,
          labels: [...new Set(mail.labels.filter((l) => l.labelKey.startsWith("l:")).map((l) => l.name))],
          splits: (splits ?? []).map((sp) => sp.name),
        },
        context,
      );
      if (version !== revision.current) return;
      edit(out.query);
      setNl({ state: "done", text: out.explanation, from: sentence });
    } catch (e) {
      if (version !== revision.current) return;
      setNl({ state: "error", text: e instanceof AiFeatureError ? e.message : errorText(e) });
    }
  };

  useEffect(() => {
    const id = setTimeout(() => {
      setQuery(text);
      setNowAt(searchNow(Date.now()));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text]);

  const model = useMemo(() => searchModel(query, nowAt, mail.timeZone), [query, nowAt, mail.timeZone]);
  const results = usePaginatedQuery(
    api.search.threads,
    mail.entitled && !model.empty && !model.tooLong ? { q: model.query, nowAt } : "skip",
    { initialNumItems: 30 },
  );

  const { more, order } = useMemo(() => {
    const local = results.results.map((r) => r._id as string);
    const more = additionalHits(local, provider.ids);
    return { more, order: [...more, ...local] };
  }, [results.results, provider.ids]);
  useHideTabBar(selecting && !model.empty);
  const close = () => {
    input.current?.blur();
    edit("");
    leaveMailTab();
  };

  // `unsupported` and the AST come with every page; read them from the latest page result.
  const unsupported =
    useQuery(
      api.search.threads,
      mail.entitled && !model.empty && !model.tooLong
        ? { q: model.query, nowAt, paginationOpts: { numItems: 1, cursor: null } }
        : "skip",
    )?.unsupported ?? [];

  const searchFullMailbox = async () => {
    const q = text.trim();
    if (!worker || !mail.entitled || !q || q.length > MAX_QUERY_LENGTH || provider.state === "busy") return;
    const version = revision.current;
    submit();
    setProvider({ state: "busy", ids: [] });
    try {
      const accounts = mail.accounts.filter((a) => a.caps.serverSearch);
      const all = await Promise.all(
        accounts.map((a) => worker!.search({ accountId: a._id as Id<"mailAccounts">, q })),
      );
      if (version !== revision.current) return;
      setProvider({ state: "done", ids: all.flatMap((r) => r.threadIds as string[]) });
    } catch (err) {
      if (version !== revision.current) return;
      setProvider({ state: "error", ids: [], error: errorText(err) });
    }
  };

  useShortcuts("search", {
    "search.open": () => input.current?.focus(),
    "search.ai": () => void askAi(),
    "search.fullMailbox": () => void searchFullMailbox(),
    "search.close": close,
    "search.submit": submit,
  });

  const uniqueChips = useMemo(
    () => [...new Map(model.chips.map((c) => [`${c.negated ? "-" : ""}${c.label}`, c])).entries()],
    [model.chips],
  );
  const onEndReached = useCallback(() => {
    if (results.status === "CanLoadMore") results.loadMore(30);
  }, [results.status, results.loadMore]);
  const notice = unsupportedNotice(unsupported);
  const nlEgress = ai.egress("nl_search");
  const aiRow =
    !model.empty && (nl.state !== "idle" || /\s/.test(text.trim())) ? (
      <View style={{ paddingHorizontal: t.space[2], gap: t.space["0_5"] }}>
        {nl.state === "done" ? (
          <Txt variant="meta" tone="secondary">
            {`From “${nl.from}”: ${nl.text}`}
          </Txt>
        ) : nl.state === "error" ? (
          <Txt variant="meta" tone="error">
            {nl.text}
          </Txt>
        ) : (
          <Button
            title="Search with AI"
            variant="ghost"
            compact
            busy={nl.state === "busy"}
            accessibilityLabel="Turn this sentence into a search with AI"
            onPress={() => void askAi()}
          />
        )}
        {nlEgress && nl.state !== "error" ? <EgressLine text={nlEgress} /> : null}
      </View>
    ) : null;
  const header = (
    <View style={{ gap: t.space[1], paddingBottom: t.space[1] }}>
      {aiRow}
      {uniqueChips.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: t.space["0_5"], paddingHorizontal: t.space[2] }}
        >
          {uniqueChips.map(([k, c]) => (
            <Chip key={k} label={c.negated ? `not ${c.label}` : c.label} />
          ))}
        </ScrollView>
      ) : null}
      {model.errors.map((e) => (
        <Txt key={e} variant="meta" tone="error" style={{ paddingHorizontal: t.space[2] }}>
          {e}
        </Txt>
      ))}
      {model.tooLong ? (
        <Txt variant="meta" tone="error" style={{ paddingHorizontal: t.space[2] }}>
          Searches are limited to 500 characters.
        </Txt>
      ) : null}
      {notice ? (
        <Txt variant="meta" tone="muted" style={{ paddingHorizontal: t.space[2] }}>
          {notice}
        </Txt>
      ) : null}
      {!model.empty && !model.tooLong && mail.accounts.some((a) => a.caps.serverSearch) ? (
        <View style={{ paddingHorizontal: t.space[2] }}>
          <Button
            title={
              provider.state === "done"
                ? `${more.length} more from the full mailbox`
                : "Search the full mailbox"
            }
            variant="ghost"
            compact
            busy={provider.state === "busy"}
            disabled={provider.state === "done"}
            onPress={searchFullMailbox}
          />
          {provider.error ? (
            <Txt variant="meta" tone="error">
              {provider.error}
            </Txt>
          ) : null}
        </View>
      ) : null}
      {more.map((id) => (
        <ProviderHit key={id} threadId={id} />
      ))}
    </View>
  );

  return (
    <ReadingSplit owner="search" order={order}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Screen>
          <GlassGroup
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: 20,
              paddingVertical: 8,
            }}
          >
            <Glass
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingLeft: 15,
                paddingRight: 6,
                borderRadius: 24,
              }}
            >
              <Icon name="search" color={t.colors.muted} size={20} />
              <AppTextInput
                ref={input}
                accessibilityLabel="Search mail"
                value={text}
                onChangeText={edit}
                onSubmitEditing={submit}
                placeholder="Search mail"
                placeholderTextColor={t.colors.muted}
                selectionColor={t.colors.dawn}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                maxLength={600}
                style={[
                  t.text.reading,
                  {
                    flex: 1,
                    minHeight: 44,
                    color: t.colors.text,
                    paddingRight: 8,
                  },
                  NO_OUTLINE,
                ]}
              />
            </Glass>
            <Glass interactive style={{ borderRadius: 22 }}>
              <HeaderButton icon="close" label="Cancel" onPress={close} />
            </Glass>
          </GlassGroup>
          {model.empty ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ paddingBottom: bottomInset }}
            >
              <Section title="Filters">
                {OPERATOR_HINTS.map((h) => (
                  <Row
                    key={h.insert}
                    title={h.label}
                    icon={<Icon name={h.icon} color={t.colors.tertiary} />}
                    onPress={() => {
                      edit(insertOperator(text, h.insert));
                      if (h.insert.endsWith(":")) input.current?.focus();
                      else input.current?.blur();
                    }}
                  />
                ))}
              </Section>
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>
              <ThreadList
                onSelectingChange={setSelecting}
                bottomInset={bottomInset}
                rows={results.results as ThreadRowLike[]}
                viewLabelKey="all"
                header={header}
                onEndReached={onEndReached}
                empty={
                  model.tooLong || more.length > 0 ? null : results.status === "LoadingFirstPage" ||
                    provider.state === "busy" ? (
                    <View style={{ padding: t.space[4], alignItems: "center" }}>
                      <Spinner />
                    </View>
                  ) : (
                    <EmptyState title="No results" body="Try fewer words, or search the full mailbox." />
                  )
                }
              />
            </View>
          )}
        </Screen>
      </KeyboardAvoidingView>
    </ReadingSplit>
  );
}
