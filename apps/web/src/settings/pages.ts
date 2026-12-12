// Shared by the settings sidebar, shortcuts and palette without loading the settings chunk.
export const SETTINGS_GROUPS = [
  {
    label: "Preferences",
    pages: [
      {
        id: "accounts",
        label: "Accounts",
        keywords: ["mailbox", "gmail", "outlook", "imap", "contact photos"],
      },
      {
        id: "identities",
        label: "Addresses & signatures",
        keywords: ["identities", "signature", "alias", "send as", "from"],
      },
      { id: "mail", label: "Mail", keywords: ["undo send", "images", "read receipts", "cache"] },
      { id: "appearance", label: "Appearance", keywords: ["theme", "dark", "density"] },
      { id: "shortcuts", label: "Shortcuts", keywords: ["keymap", "gmail keys", "keyboard"] },
      { id: "notifications", label: "Notifications", keywords: ["push"] },
      { id: "ai", label: "AI", keywords: ["provider", "model", "ollama", "key", "openrouter", "anthropic"] },
    ],
  },
  {
    label: "Organize mail",
    pages: [
      { id: "splits", label: "Split inbox", keywords: ["tabs", "vip"] },
      { id: "rules", label: "Rules", keywords: ["filters", "automation"] },
      {
        id: "labels",
        label: "Labels",
        keywords: ["categories", "keywords", "rename label", "delete label", "folders"],
      },
      { id: "snippets", label: "Snippets", keywords: ["templates"] },
      { id: "senders", label: "Senders", keywords: ["block", "vip", "images"] },
    ],
  },
  {
    label: "Account management",
    pages: [
      { id: "billing", label: "Billing", keywords: ["plan", "pro", "trial", "subscription"] },
      { id: "devices", label: "Devices and sessions", keywords: ["sign out", "browser"] },
      { id: "data", label: "Your data", keywords: ["export", "delete account"] },
    ],
  },
] as const;

type SettingsPage = (typeof SETTINGS_GROUPS)[number]["pages"][number];
export const SETTINGS_PAGES = SETTINGS_GROUPS.flatMap<SettingsPage>((group) => group.pages);
export type SettingsPageId = SettingsPage["id"];
