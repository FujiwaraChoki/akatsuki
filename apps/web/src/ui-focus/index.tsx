// Akatsuki Focus (docs/redesign/FOCUS.md): you do not have an inbox, you have a short run of decisions, one on screen
// at a time, each already answered. README.md in this folder says what is where.
import "@akatsuki/tokens/tokens.css";
import "@akatsuki/tokens/fonts.css";
import "./styles/base.css";
import "./styles/kit.css";
import "./styles/stage.css";
import "./styles/sheet.css";
import "./styles/pages.css";
import "./styles/enter.css";
import "./styles/list.css";
import "./styles/settings.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { UiProps } from "../ui.ts";
import { App } from "./app/App.tsx";

export function mount(root: HTMLElement, { backend, syncOrigin }: UiProps): void {
  createRoot(root).render(
    <StrictMode>
      <App backend={backend} syncOrigin={syncOrigin} />
    </StrictMode>,
  );
}
