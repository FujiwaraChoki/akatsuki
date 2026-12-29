// The table of contents of a part of the app: words in the left margin, the one that is open in full ink. Where there
// is no margin, the title itself leads to the others.
import type { ReactNode } from "react";
import { Link, navigate } from "../../app/router.tsx";
import { Item, Menu, useMenu } from "./Menu.tsx";
import { useNarrow } from "./motion.ts";
import { Word } from "./Word.tsx";

export interface Entry {
  id: string;
  name: string;
  href: string;
}
interface Props {
  label: string;
  lists: readonly (readonly Entry[])[];
  at: string;
}

export function Contents({ label, lists, at }: Props) {
  if (useNarrow()) return null;
  return (
    <nav className="pa-toc pa-dims" aria-label={label}>
      <div className="pa-toc__in">
        {lists.map(
          (list) =>
            list.length > 0 && (
              <ul key={list[0]!.id}>
                {list.map((x) => (
                  <li key={x.id}>
                    <Link
                      className="pa-toc__item"
                      href={x.href}
                      title={x.name}
                      aria-current={x.id === at ? "page" : undefined}
                    >
                      {x.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ),
        )}
      </div>
    </nav>
  );
}

export function ContentsTitle({ label, lists, at, children }: Props & { children: ReactNode }) {
  const narrow = useNarrow();
  const menu = useMenu();
  if (!narrow) return <h1 className="pa-date__day pa-index__title">{children}</h1>;
  return (
    <h1 className="pa-date__day pa-index__title">
      <Word inline ref={menu.anchor} aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}>
        {children}
      </Word>
      {menu.open && (
        <Menu label={label} anchor={menu.anchor.current} onClose={menu.close}>
          {lists.map(
            (list, i) =>
              list.length > 0 && (
                // biome-ignore lint/a11y/useSemanticElements: a group of menu items
                <div key={list[0]!.id} role="group">
                  {i > 0 && <div className="pa-menu__gap" />}
                  {list.map((x) => (
                    <Item
                      key={x.id}
                      checked={x.id === at}
                      autoFocus={x.id === at}
                      onSelect={() => {
                        menu.close();
                        navigate(x.href);
                      }}
                    >
                      {x.name}
                    </Item>
                  ))}
                </div>
              ),
          )}
        </Menu>
      )}
    </h1>
  );
}
