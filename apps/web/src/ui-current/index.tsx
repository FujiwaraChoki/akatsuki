// The current interface: its stylesheets and `App`, as one chunk.
import "@akatsuki/tokens/tokens.css";
import "@akatsuki/tokens/fonts.css";
import "@akatsuki/ui/styles.css";
import "../styles/app.css";
import "../styles/features.css";
import "../styles/home.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../app/App.tsx";
import type { UiProps } from "../ui.ts";

export function mount(root: HTMLElement, { backend, syncOrigin }: UiProps): void {
  createRoot(root).render(
    <StrictMode>
      <App backend={backend} syncOrigin={syncOrigin} />
    </StrictMode>,
  );
}
