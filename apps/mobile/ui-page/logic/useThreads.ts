// The conversations of one view, page by page. A place that is only a part of what the server lists (the archive)
// fetches on until there is something to show.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { usePaginatedQuery } from "convex/react";
import { useEffect, useMemo } from "react";
import { useMail } from "../../src/state/mail";
import type { Row } from "./PageProvider";
import { belongs, type PlaceInfo } from "./places";

const PAGE = 60;

export function useThreads(place: PlaceInfo, accountId: string | null, want: number) {
  const mail = useMail();
  const { labelKey, id } = place;
  const { results, status, loadMore } = usePaginatedQuery(
    api.mail.listThreads,
    mail.entitled && labelKey
      ? { view: { labelKey, ...(accountId ? { accountId: accountId as Id<"mailAccounts"> } : {}) } }
      : "skip",
    { initialNumItems: PAGE },
  );
  const rows = useMemo(() => (results as unknown as Row[]).filter((r) => belongs(id, r)), [results, id]);
  const short = rows.length < want;
  useEffect(() => {
    if (short && status === "CanLoadMore") loadMore(PAGE);
  }, [short, status, loadMore]);
  return {
    rows,
    loading: !!labelKey && status === "LoadingFirstPage",
    fetching: status === "LoadingMore",
    /** There is older mail that is not here yet. */
    older: status === "CanLoadMore" || status === "LoadingMore",
    more: () => status === "CanLoadMore" && loadMore(PAGE),
  };
}
