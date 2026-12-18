import type TS from "typescript";
import { extractJsDoc, mergeDeclarationDocs } from "./jsdoc.ts";
import { extractSignature } from "./signature.ts";
import type { MemberKind, MemberRecord } from "./types.ts";

type ClassOrInterface = TS.ClassDeclaration | TS.InterfaceDeclaration;

function isClassOrInterface(ts: typeof TS, node: TS.Node): node is ClassOrInterface {
  return ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node);
}

// `private` and `#private` members aren't API: a declaration file only carries them so the type's shape is complete.
function isPrivate(ts: typeof TS, member: TS.Node): boolean {
  const name = (member as { name?: TS.Node }).name;
  if (name && ts.isPrivateIdentifier(name)) return true;
  return (ts.getCombinedModifierFlags(member as TS.Declaration) & ts.ModifierFlags.Private) !== 0;
}

function isStatic(ts: typeof TS, member: TS.Node): boolean {
  return (ts.getCombinedModifierFlags(member as TS.Declaration) & ts.ModifierFlags.Static) !== 0;
}

// The member's kind and display name; undefined for elements that aren't documentation (a static block, a stray semicolon).
function describe(ts: typeof TS, member: TS.Node, sourceFile: TS.SourceFile): { kind: MemberKind; name: string } | undefined {
  const named = (member as { name?: TS.Node }).name;
  const name = named ? named.getText(sourceFile) : "";
  if (ts.isPropertyDeclaration(member) || ts.isPropertySignature(member)) return { kind: "property", name };
  if (ts.isMethodDeclaration(member) || ts.isMethodSignature(member)) return { kind: "method", name };
  if (ts.isConstructorDeclaration(member)) return { kind: "constructor", name: "constructor" };
  if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) return { kind: "accessor", name };
  if (ts.isIndexSignatureDeclaration(member)) return { kind: "index", name: "[index]" };
  if (ts.isCallSignatureDeclaration(member)) return { kind: "call", name: "(call)" };
  if (ts.isConstructSignatureDeclaration(member)) return { kind: "call", name: "new" };
  return undefined;
}

// The declaration head without its body — `export declare class ValidationPipe implements PipeTransform` — when the body has members to list separately; undefined for an empty body, whose full text is already short.
export function declarationHead(ts: typeof TS, node: TS.Node, sourceFile: TS.SourceFile): string | undefined {
  if (!isClassOrInterface(ts, node) || node.members.length === 0) return undefined;
  // members.pos sits just past the opening brace; everything before it, brace dropped, is the head.
  const raw = sourceFile.text.slice(node.getStart(sourceFile), node.members.pos).replace(/\/\*\*[\s\S]*?\*\//g, "");
  return raw.replace(/\{\s*$/, "").replace(/\s+/g, " ").trim();
}

// Every non-private member across a set of class/interface declarations (one name can be both — declaration merging), in source order. Same-name members (overloads, a get/set pair) merge into one record with one signature line each, the first documented prose, and the union of tags. Undefined when there's nothing to list.
export function extractMembers(ts: typeof TS, nodes: TS.Node[], sourceFile: TS.SourceFile): MemberRecord[] | undefined {
  const groups = new Map<string, { kind: MemberKind; name: string; nodes: TS.Node[] }>();
  for (const node of nodes) {
    if (!isClassOrInterface(ts, node)) continue;
    for (const member of node.members) {
      if (isPrivate(ts, member)) continue;
      const described = describe(ts, member, sourceFile);
      if (!described) continue;
      // Overloads and a get/set pair share a key; a static member never merges with an instance one of the same name.
      const shape = described.kind === "property" || described.kind === "index" ? described.kind : "callable";
      const key = `${isStatic(ts, member) ? "static" : "instance"}\0${described.name}\0${shape}`;
      const group = groups.get(key);
      if (group) group.nodes.push(member);
      else groups.set(key, { ...described, nodes: [member] });
    }
  }
  if (groups.size === 0) return undefined;

  return [...groups.values()].map(({ kind, name, nodes: declarations }) => {
    const docs = declarations.map((d) => extractJsDoc(ts, d));
    const { doc, tags } = docs.length > 1 ? mergeDeclarationDocs(docs) : docs[0]!;
    const signature = declarations.map((d) => extractSignature(d, sourceFile).replace(/;$/, "")).join("\n");
    return { name, kind, signature, doc, tags };
  });
}
