import { escapeHtml } from "./escapeHtml.ts";

const SAFE_HREF = /^(https?:|mailto:|\/|#)/;
const BULLET = /^[-*] +(.*)$/;
const NUMBERED = /^\d+\. +(.*)$/;
const RULE = /^(-{3,}|\*{3,})$/;
const TABLE_SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

function inline(text: string): string {
  const held: string[] = [];
  const hold = (html: string) => `\0${held.push(html) - 1}\0`;
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, (_, code: string) => hold(`<code>${code}</code>`))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) =>
      SAFE_HREF.test(href) ? `${hold(`<a href="${href}">`)}${label}${hold("</a>")}` : match)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\0(\d+)\0/g, (_, i: string) => held[Number(i)]!);
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const row = (line: string, tag: "th" | "td") => `<tr>${cells(line).map((c) => `<${tag}>${inline(c)}</${tag}>`).join("")}</tr>`;

const startsBlock = (line: string) =>
  /^#{1,6} /.test(line) || line.startsWith(">") || line.startsWith("|") || line.startsWith("```") || RULE.test(line) || BULLET.test(line) || NUMBERED.test(line);

/** Line-based: the headings, lists, quotes, tables, rules, emphasis, code, fenced blocks and links the legal documents use. Everything else is text. */
export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trimEnd();
    const heading = /^(#{1,6}) +(.*)$/.exec(line);
    const list = BULLET.test(line) ? BULLET : NUMBERED.test(line) ? NUMBERED : null;
    if (line.trim() === "") {
      i++;
    } else if (heading) {
      out.push(`<h${heading[1]!.length}>${inline(heading[2]!)}</h${heading[1]!.length}>`);
      i++;
    } else if (line.startsWith("```")) {
      const fenced: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) fenced.push(lines[i]!);
      i++;
      out.push(`<pre>${escapeHtml(fenced.join("\n"))}</pre>`);
    } else if (RULE.test(line)) {
      out.push("<hr>");
      i++;
    } else if (line.startsWith(">")) {
      const quoted: string[] = [];
      for (; i < lines.length && lines[i]!.startsWith(">"); i++) quoted.push(lines[i]!.replace(/^> ?/, ""));
      out.push(`<blockquote>${markdownToHtml(quoted.join("\n"))}</blockquote>`);
    } else if (line.startsWith("|") && TABLE_SEPARATOR.test((lines[i + 1] ?? "").trim())) {
      const body: string[] = [];
      let j = i + 2;
      for (; j < lines.length && lines[j]!.startsWith("|"); j++) body.push(row(lines[j]!, "td"));
      out.push(`<table><thead>${row(line, "th")}</thead><tbody>${body.join("")}</tbody></table>`);
      i = j;
    } else if (list) {
      const items: string[] = [];
      for (; i < lines.length; i++) {
        const text = lines[i]!.trimEnd();
        const item = list.exec(text);
        if (item) items.push(item[1]!);
        else if (/^\s+\S/.test(text) && items.length) items[items.length - 1] += ` ${text.trim()}`;
        else break;
      }
      const tag = list === BULLET ? "ul" : "ol";
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
    } else {
      const paragraph: string[] = [];
      for (; i < lines.length && lines[i]!.trim() !== "" && (paragraph.length === 0 || !startsBlock(lines[i]!)); i++) {
        paragraph.push(lines[i]!.trim());
      }
      out.push(`<p>${inline(paragraph.join(" "))}</p>`);
    }
  }
  return out.join("\n");
}
