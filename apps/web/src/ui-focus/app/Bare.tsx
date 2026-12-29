// The frame before there is mail to show around it: the dot, and at most two quiet words on the right.
import type { ReactNode } from "react";

export function Bare({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="fo-app">
      <header className="fo-head">
        <span className="fo-dot" data-calm>
          <span />
        </span>
        <span className="fo-head__name">Akatsuki</span>
        {aside && <div className="fo-head__nav">{aside}</div>}
      </header>
      <main className="fo-main">{children}</main>
    </div>
  );
}
