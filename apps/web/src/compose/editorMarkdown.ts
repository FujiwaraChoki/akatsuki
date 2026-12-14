// The editor and the outgoing MIME part share the mail Markdown dialect (D-141).
// No pasted markup or editor DOM is stored in a draft.
import { markdownToHtml } from "@akatsuki/mail-model";
import { DOMParser, type Mark, type Node, Schema, Slice } from "prosemirror-model";
import { marks, nodes } from "prosemirror-schema-basic";
import { bulletList, listItem, orderedList } from "prosemirror-schema-list";

export function validLink(href: string) {
  return /^(?:https?:\/\/|mailto:)[^\s<>]+$/i.test(href);
}

export const schema = new Schema({
  nodes: {
    doc: nodes.doc,
    paragraph: nodes.paragraph,
    heading: { ...nodes.heading, parseDOM: nodes.heading.parseDOM!.slice(0, 3) },
    blockquote: nodes.blockquote,
    code_block: nodes.code_block,
    bullet_list: { ...bulletList, content: "list_item+", group: "block" },
    ordered_list: { ...orderedList, content: "list_item+", group: "block" },
    list_item: { ...listItem, content: "paragraph" },
    text: nodes.text,
    hard_break: nodes.hard_break,
  },
  marks: {
    link: {
      ...marks.link,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs(el) {
            const href = el.getAttribute("href")!;
            return validLink(href) ? { href } : false;
          },
        },
      ],
    },
    strong: marks.strong,
    em: marks.em,
    strike: {
      parseDOM: [{ tag: "del" }, { tag: "s" }, { tag: "strike" }],
      toDOM: () => ["del", 0],
    },
    code: marks.code,
  },
});

const parser = DOMParser.fromSchema(schema);

function parseHtml(html: string, preserveWhitespace = false) {
  // An inert template also keeps remote resources in provider drafts from loading.
  const template = document.createElement("template");
  template.innerHTML = html;
  return parser.parse(template.content, { preserveWhitespace });
}

export function parseMarkdown(markdown: string) {
  return parseHtml(markdownToHtml(markdown), true);
}

export function markdownSlice(text: string) {
  const doc = parseMarkdown(text);
  return Slice.maxOpen(doc.content);
}

export function htmlToMarkdown(html: string) {
  return serializeMarkdown(parseHtml(html));
}

function delimiters(mark: Mark, nested: boolean): [string, string] {
  switch (mark.type.name) {
    case "link":
      return ["[", `](${mark.attrs.href})`];
    case "strong":
      return ["**", "**"];
    case "em":
      return nested ? ["_", "_"] : ["*", "*"];
    case "strike":
      return ["~~", "~~"];
    default:
      return ["", ""];
  }
}

// A mark can span several nodes (e.g. bold with an italic word inside).
// Serialize each run together, keeping whitespace outside emphasis delimiters.
function inline(block: Node, start = 0, end = block.childCount, depth = 0): string {
  let result = "";
  for (let i = start; i < end; ) {
    const node = block.child(i++);
    if (!node.isText) {
      result += "\n";
      continue;
    }
    const text = node.text!;
    const mark = node.marks[depth];
    if (!mark) {
      result += text.replace(/\\|[*`]|~(?=~)|\[(?=.*\]\()|(?<![\p{L}\p{N}])_/gu, "\\$&");
      continue;
    }
    if (mark.type === schema.marks.code) {
      result += `\`${text}\``;
      continue;
    }
    const first = i - 1;
    while (i < end && block.child(i).marks[depth]?.eq(mark)) i++;
    if (
      i === first + 1 &&
      node.marks.length === 1 &&
      mark.type === schema.marks.link &&
      mark.attrs.href === text &&
      /^https?:/i.test(text)
    ) {
      result += text;
      continue;
    }
    const content = inline(block, first, i, depth + 1);
    const [open, close] = delimiters(mark, depth > 0);
    const trimmed = content.trim();
    if (!trimmed) result += content;
    else result += content.replace(trimmed, () => open + trimmed + close);
  }
  return result;
}

export function serializeMarkdown(doc: Node): string {
  if (!doc.textContent.trim()) return doc.textContent;
  const blocks: string[] = [];
  doc.forEach((node) => {
    switch (node.type.name) {
      case "heading":
        blocks.push(node.textContent.trim() ? `${"#".repeat(node.attrs.level)} ${inline(node)}` : "");
        break;
      case "code_block":
        blocks.push(`\`\`\`\n${node.textContent}\n\`\`\``);
        break;
      case "blockquote":
        blocks.push(serializeMarkdown(node).replace(/^/gm, "> "));
        break;
      case "bullet_list":
      case "ordered_list": {
        const items: string[] = [];
        node.forEach((item, _, i) => {
          const marker = node.type === schema.nodes.bullet_list ? "-" : `${node.attrs.order + i}.`;
          items.push(`${marker} ${inline(item.firstChild!).replaceAll("\n", "\n  ")}`);
        });
        blocks.push(items.join("\n"));
        break;
      }
      default:
        blocks.push(
          inline(node)
            .replace(/^(?=[>#]|[-+] )/gm, "\\")
            .replace(/^(\d{1,9})([.)]) /gm, "$1\\$2 "),
        );
    }
  });
  return blocks.join("\n\n");
}
