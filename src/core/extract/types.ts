// The shape of one extracted symbol's kind — a function, class, interface, and so on.
export type SymbolKind = "function" | "class" | "interface" | "type" | "enum" | "const" | "variable";

export type JsDocTag = {
  name: string;
  text: string;
};

export type SeeLink = {
  text: string;
  url: string;
};

// What kind of class/interface member a MemberRecord is: a property, a method, a constructor, a get/set accessor, an index signature (`[key: string]: T`), or a call/construct signature.
export type MemberKind = "property" | "method" | "constructor" | "accessor" | "index" | "call";

// One non-private member of a class or interface. Same-name members (method overloads, a get/set pair) merge into one, with one signature line each.
export type MemberRecord = {
  name: string;
  kind: MemberKind;
  signature: string;
  doc: string;
  tags: JsDocTag[];
};

// `members` is present only on a class or interface that declares at least one non-private member; its `signature` is then just the declaration head (`class ValidationPipe implements PipeTransform`), the body living in `members`.
export type SymbolRecord = {
  name: string;
  kind: SymbolKind;
  signature: string;
  doc: string;
  tags: JsDocTag[];
  see: SeeLink[];
  isPublicApi: boolean;
  file: string;
  line: number;
  members?: MemberRecord[];
};
