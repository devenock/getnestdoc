import type { SymbolRecord } from "./types.ts";

// C0 control bytes except \t and \n (kept for the renderer's own line wrapping), DEL, the C1 range (U+0080–U+009F, which some terminals honour as CSI/OSC/ST in UTF-8), and the bidi embedding/override/isolate controls that can make displayed text read differently from what it is.
// eslint-disable-next-line no-control-regex -- stripping control bytes is the point
const UNSAFE_CHARS_RE = /[\x00-\x08\x0B-\x1F\x7F-\x9F؜‎‏‪-‮⁦-⁩]/g;
// eslint-disable-next-line no-control-regex -- same set, non-global so .test() keeps no state
const UNSAFE_CHAR_RE = /[\x00-\x08\x0B-\x1F\x7F-\x9F؜‎‏‪-‮⁦-⁩]/;

// Strips raw control/escape bytes and bidi controls from third-party text before it's cached or printed.
export function sanitizeExtractedText(text: string): string {
  return text.replace(UNSAFE_CHARS_RE, "");
}

// True when a third-party string carries any character sanitizeExtractedText would strip — for values that double as lookup keys or paths, where rewriting would change what they point at, so they're rejected instead.
export function hasUnsafeChars(text: string): boolean {
  return UNSAFE_CHAR_RE.test(text);
}

// eslint-disable-next-line no-control-regex -- our own SGR colour codes survive; any other escape byte is removed with the rest
const TERMINAL_RE = /\x1b\[[0-9;]*m|[\x00-\x08\x0B-\x1F\x7F-\x9F؜‎‏‪-‮⁦-⁩]/g;

// Last line of defence on everything written to the terminal: keeps the tool's own SGR colour sequences, strips every other escape and control byte, so a third-party string that slipped past boundary sanitization still can't drive the terminal.
export function terminalSafe(text: string): string {
  return text.replace(TERMINAL_RE, (match) => (match.length > 1 ? match : ""));
}

// Sanitizes every string field of a record, shared by extraction and cache reads so a new field is added in one place.
export function sanitizeSymbolRecord(symbol: SymbolRecord): SymbolRecord {
  return {
    ...symbol,
    name: sanitizeExtractedText(symbol.name),
    signature: sanitizeExtractedText(symbol.signature),
    doc: sanitizeExtractedText(symbol.doc),
    tags: symbol.tags.map((tag) => ({ name: sanitizeExtractedText(tag.name), text: sanitizeExtractedText(tag.text) })),
    see: symbol.see.map((link) => ({ text: sanitizeExtractedText(link.text), url: sanitizeExtractedText(link.url) })),
    file: sanitizeExtractedText(symbol.file),
    ...(symbol.members
      ? {
          members: symbol.members.map((member) => ({
            ...member,
            name: sanitizeExtractedText(member.name),
            signature: sanitizeExtractedText(member.signature),
            doc: sanitizeExtractedText(member.doc),
            tags: member.tags.map((tag) => ({ name: sanitizeExtractedText(tag.name), text: sanitizeExtractedText(tag.text) })),
          })),
        }
      : {}),
  };
}
