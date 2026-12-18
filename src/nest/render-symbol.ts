import { bold, wrapText } from "../core/render/ansi.ts";
import type { RenderOptions } from "../core/render/ansi.ts";
import type { MemberRecord, SymbolRecord } from "../core/extract/types.ts";
import type { AliasFile } from "./aliases.ts";
import { resolveSeeUrl } from "./guides/index.ts";
import type { GuidesFile } from "./guides/types.ts";
import { docBlocks, plainText } from "./doc-text.ts";
import { renderCodeLines } from "../core/render/code.ts";

const NO_DOC_LINE = "No documentation available in this package.";

// Splits a joined "<name> <description>" @param tag back apart to column-align them.
function splitParamTag(text: string): { name: string; description: string } {
  const spaceIndex = text.indexOf(" ");
  if (spaceIndex === -1) return { name: text, description: "" };
  return { name: text.slice(0, spaceIndex), description: text.slice(spaceIndex + 1) };
}

// Real @param descriptions can carry embedded newlines from the source .d.ts's own wrapping; wrapText re-flows them to the terminal width instead.
function renderParameters(tags: { name: string; text: string }[], width: number): string[] {
  const params = tags.filter((t) => t.name === "param").map((t) => splitParamTag(t.text));
  if (params.length === 0) return [];

  const nameColWidth = Math.max(...params.map((p) => p.name.length)) + 4;
  const descWidth = Math.max(1, width - 4 - nameColWidth);
  const continuationIndent = " ".repeat(4 + nameColWidth);

  const lines: string[] = ["  Parameters"];
  for (const param of params) {
    const wrapped = param.description ? wrapText(plainText(param.description), descWidth) : [""];
    lines.push(`    ${param.name.padEnd(nameColWidth)}${wrapped[0]}`);
    for (const cont of wrapped.slice(1)) lines.push(`${continuationIndent}${cont}`);
  }
  return lines;
}

// Only entries that resolve to a local guide are shown — an external link has no `nest-doc` equivalent and is silently dropped.
function renderSeeAlso(see: { url: string }[], guidesFile: GuidesFile, aliasFile: AliasFile): string[] {
  const paths = see.map((link) => resolveSeeUrl(link.url, guidesFile, aliasFile)).filter((p): p is string => p !== undefined);
  if (paths.length === 0) return [];

  const lines = ["  See also"];
  for (const path of paths) lines.push(`    nest-doc ${path}`);
  return lines;
}

// Renders a doc body at `indent` columns: wrapped paragraphs, bold headings, bulleted lists with a hanging indent, highlighted code examples indented a further four.
function renderDocBody(doc: string, options: RenderOptions, indent = 4): string[] {
  const pad = " ".repeat(indent);
  const sections = docBlocks(doc).map((block) => {
    if (block.kind === "paragraph") return wrapText(plainText(block.text), Math.max(1, options.width - indent)).map((l) => `${pad}${l}`);
    if (block.kind === "heading") return wrapText(plainText(block.text), Math.max(1, options.width - indent)).map((l) => `${pad}${bold(l, options)}`);
    if (block.kind === "list") {
      return block.items.flatMap((item) =>
        wrapText(plainText(item), Math.max(1, options.width - indent - 2)).map((l, i) => (i === 0 ? `${pad}• ${l}` : `${pad}  ${l}`)),
      );
    }
    return renderCodeLines(block.code, { ...options, width: Math.max(1, options.width - indent - 4) }).map((l) => `${pad}    ${l}`);
  });
  return sections.flatMap((section, i) => (i === 0 ? section : ["", ...section]));
}

// A member's leading modifiers include `protected` — subclass API, listed only under --all.
function isProtectedMember(member: MemberRecord): boolean {
  return /^(?:(?:public|static|readonly|abstract|declare|override|accessor)\s+)*protected\s/.test(member.signature);
}

// The tags worth a line under a member: its default value and any deprecation; @remarks text reads as more prose.
function memberNotes(member: MemberRecord): { remarks: string[]; lines: string[] } {
  const remarks = member.tags.filter((t) => t.name === "remarks" && t.text.trim()).map((t) => t.text);
  const lines: string[] = [];
  for (const tag of member.tags) {
    if (tag.name === "default" || tag.name === "defaultValue") lines.push(`Default: ${tag.text.trim()}`);
    else if (tag.name === "deprecated") lines.push(tag.text.trim() ? `Deprecated: ${tag.text.trim()}` : "Deprecated.");
  }
  return { remarks, lines };
}

// One line per member signature (overloads each on their own), wrapped with a hanging indent; a documented member's prose, default, and deprecation follow at indent eight, set apart by blank lines.
function renderMembers(members: MemberRecord[] | undefined, options: RenderOptions, all: boolean): string[] {
  if (!members || members.length === 0) return [];
  const shown = all ? members : members.filter((m) => !isProtectedMember(m));
  const hidden = members.length - shown.length;
  if (shown.length === 0 && hidden === 0) return [];

  const lines: string[] = ["  Members"];
  let previousDocumented = false;
  for (const member of shown) {
    const { remarks, lines: noteLines } = memberNotes(member);
    const documented = member.doc.length > 0 || remarks.length > 0 || noteLines.length > 0;
    if ((documented || previousDocumented) && lines.length > 1) lines.push("");
    for (const overload of member.signature.split("\n")) {
      const wrapped = wrapText(overload, Math.max(1, options.width - 8));
      lines.push(`    ${wrapped[0]}`, ...wrapped.slice(1).map((l) => `        ${l}`));
    }
    const body = [member.doc, ...remarks].filter((d) => d.trim().length > 0).join("\n\n");
    if (body) lines.push(...renderDocBody(body, options, 8));
    for (const note of noteLines) lines.push(...wrapText(note, Math.max(1, options.width - 8)).map((l) => `        ${l}`));
    previousDocumented = documented;
  }
  if (hidden > 0) lines.push("", ...wrapText(`(${hidden} protected member${hidden === 1 ? "" : "s"} not shown; --all lists them)`, Math.max(1, options.width - 4)).map((l) => `    ${l}`));
  return lines;
}

// Renders one symbol's signature, doc, parameters, and see-also links; a package can ship zero JSDoc, so the doc section always shows an explicit fallback line rather than going blank.
export function renderSymbol(
  packageName: string,
  packageVersion: string,
  symbol: SymbolRecord,
  guidesFile: GuidesFile,
  aliasFile: AliasFile,
  options: RenderOptions,
  all = false,
): string {
  const lines: string[] = [`${packageName}@${packageVersion}`, ""];

  // One line per overload; wrapped continuations hang by four so overloads stay distinct.
  for (const overload of symbol.signature.split("\n")) {
    const displaySignature = overload.replace(/^export\s+/, "").replace(/^declare\s+/, "").replace(/;$/, "");
    const wrapped = wrapText(displaySignature, Math.max(1, options.width - 4));
    lines.push(wrapped[0]!, ...wrapped.slice(1).map((line) => `    ${line}`));
  }
  lines.push("");

  const memberLines = renderMembers(symbol.members, options, all);
  if (symbol.doc) {
    lines.push(...renderDocBody(symbol.doc, options), "");
  } else if (!symbol.members?.some((m) => m.doc.length > 0)) {
    // Members carrying their own docs are documentation enough; the fallback line is for a symbol with nothing at all.
    lines.push(...wrapText(NO_DOC_LINE, Math.max(1, options.width - 4)).map((l) => `    ${l}`), "");
  }

  const paramLines = renderParameters(symbol.tags, options.width);
  if (paramLines.length > 0) lines.push(...paramLines, "");

  if (memberLines.length > 0) lines.push(...memberLines, "");

  const seeAlsoLines = renderSeeAlso(symbol.see, guidesFile, aliasFile);
  if (seeAlsoLines.length > 0) lines.push(...seeAlsoLines, "");

  return lines.join("\n").replace(/\n+$/, "");
}
