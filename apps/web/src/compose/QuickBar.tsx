// The idle bar and the live editor share their controls. Browsing a conversation never creates a draft.
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@akatsuki/ui";
import { type ReactNode, useRef } from "react";
import { useAi } from "../ai/useAi.ts";
import type { ThreadDetail } from "../backend/types.ts";
import {
  IconArrowRight,
  IconChevronDown,
  IconDots,
  IconForward,
  IconPaperclip,
  IconPencil,
  IconReply,
  IconReplyAll,
  IconSparkles,
} from "../components/Icons.tsx";
import { type BuildContext, type ComposeMode, draftFor, replyRecipients, replyTarget } from "./model.ts";
import { composer } from "./store.ts";
import type { Addr } from "./text.ts";

export type ReplyMode = Exclude<ComposeMode, "new">;
const actions = {
  reply: { title: "Reply", Icon: IconReply, shortcut: "thread.reply" },
  reply_all: { title: "Reply all", Icon: IconReplyAll, shortcut: "thread.replyAll" },
  forward: { title: "Forward", Icon: IconForward, shortcut: "thread.forward" },
} as const;

export function ReplyOptions({
  mode,
  to,
  others = 0,
  onSelect,
  onDetails,
  details = false,
  disabled,
}: {
  mode: ReplyMode;
  to: Addr[];
  others?: number;
  onSelect: (mode: ReplyMode) => void;
  onDetails?: () => void;
  details?: boolean;
  disabled?: boolean;
}) {
  const { Icon, title } = actions[mode];
  const first = to[0];
  const name = first?.name?.trim().split(/\s+/)[0] || first?.email || title;
  const count = Math.max(0, to.length - 1) + others;
  const selected = useRef(false);
  return (
    <Menu modal={false}>
      <MenuTrigger>
        <button
          type="button"
          className="ak-quick__recipient"
          aria-label="Reply options"
          title={[title, ...to.map((a) => a.email)].join(" · ")}
          disabled={disabled}
        >
          <Icon />
          <span>{name}</span>
          {count > 0 && <small>+{count}</small>}
          <IconChevronDown width={12} height={12} />
        </button>
      </MenuTrigger>
      <MenuContent
        side="top"
        onCloseAutoFocus={(e) => {
          if (selected.current) e.preventDefault();
          selected.current = false;
        }}
      >
        {(Object.keys(actions) as ReplyMode[]).map((key) => {
          const { title, Icon, shortcut } = actions[key];
          return (
            <MenuItem
              key={key}
              icon={<Icon />}
              shortcut={shortcut}
              onSelect={() => {
                selected.current = true;
                onSelect(key);
              }}
            >
              {title}
            </MenuItem>
          );
        })}
        {onDetails && (
          <>
            <MenuSeparator />
            <MenuItem
              icon={<IconPencil />}
              onSelect={() => {
                selected.current = true;
                onDetails();
              }}
            >
              {details ? "Hide recipients" : "Edit recipients"}
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}

export function WritingTools({
  onAttach,
  onWrite,
  writing,
  busy,
  children,
}: {
  onAttach: () => void;
  onWrite?: (() => void) | undefined;
  writing?: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <IconButton
        label="Attach files"
        icon={<IconPaperclip />}
        shortcut="compose.attach"
        onClick={onAttach}
      />
      {onWrite && (
        <IconButton
          label="Write with AI"
          icon={<IconSparkles />}
          shortcut="compose.aiWrite"
          aria-expanded={!!writing}
          pressed={!!writing}
          disabled={busy}
          onClick={onWrite}
        />
      )}
      {children}
    </>
  );
}

export function QuickSend({ onSend, disabled }: { onSend: () => void; disabled?: boolean }) {
  return (
    <Button
      className="ak-quick__send"
      variant="ink"
      aria-label="Send"
      title="Send"
      icon={<IconArrowRight className="ak-rot-up" width={19} height={19} />}
      onClick={onSend}
      disabled={disabled}
      shortcut="compose.send"
    />
  );
}

export function QuickStart({ thread, ctx }: { thread: ThreadDetail; ctx: BuildContext }) {
  const ai = useAi();
  const target = replyTarget(thread.messages);
  const to = target ? replyRecipients(target, "reply", ctx.myEmails).to : [];
  function start(mode: ReplyMode = "reply", action?: "attach" | "ai_write" | "more" | "recipients") {
    composer.open(draftFor(thread, mode, ctx));
    if (action) composer.ask(action);
  }
  return (
    <div className="ak-replybox">
      <ReplyOptions mode="reply" to={to} onSelect={start} onDetails={() => start("reply", "recipients")} />
      <button
        type="button"
        className="ak-quick__start"
        aria-label="Write a reply"
        aria-keyshortcuts="r"
        onClick={() => start()}
      >
        Write a reply…
      </button>
      <div className="ak-compose__footer">
        <WritingTools
          onAttach={() => start("reply", "attach")}
          onWrite={ai.status("write") === "ready" ? () => start("reply", "ai_write") : undefined}
        >
          <IconButton label="More" icon={<IconDots />} onClick={() => start("reply", "more")} />
        </WritingTools>
        <QuickSend onSend={() => start()} />
      </div>
    </div>
  );
}
