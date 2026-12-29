// "Are you sure" for what cannot be taken back: what happens, and a button that names it. Everything else is done at
// once and has an undo.
import type { ReactNode } from "react";
import { Button } from "./Button";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";
import { Type } from "./Type";

export function AskLeaf({
  title,
  text,
  yes,
  no = "Cancel",
  onYes,
  children,
  disabled,
}: {
  title: string;
  text: string;
  yes: string;
  no?: string;
  onYes: () => void;
  children?: ReactNode;
  disabled?: boolean;
}) {
  const leaf = useLeaf();
  return (
    <LeafBody
      title={title}
      footer={
        <Button
          title={yes}
          disabled={disabled ?? false}
          onPress={() => {
            leaf.close();
            onYes();
          }}
        />
      }
    >
      <Type ink="soft" style={{ marginBottom: 8 }}>
        {text}
      </Type>
      {children}
      <LeafLine title={no} ink="soft" onPress={leaf.close} />
    </LeafBody>
  );
}
