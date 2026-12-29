// Akatsuki Page (docs/redesign/PAGE.md): your mail, written as a page. README.md says how it is put together.
import "@akatsuki/tokens/tokens.css";
import "@akatsuki/tokens/fonts.css";
import "./styles/base.css";
import "./styles/page.css";
import "./styles/conversation.css";
import "./styles/line.css";
import "./styles/letter.css";
import "./styles/alone.css";
import "./styles/index.css";
import "./styles/settings.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BackendProvider } from "../backend/context.tsx";
import type { UiProps } from "../ui.ts";
import { App } from "./App.tsx";

export function mount(root: HTMLElement, { backend, syncOrigin }: UiProps): void {
  createRoot(root).render(
    <StrictMode>
      <BackendProvider backend={backend} syncOrigin={syncOrigin}>
        <App />
      </BackendProvider>
    </StrictMode>,
  );
}
