// The `common.X` -> `@nestjs/common` shorthand table, covering every official @nestjs/* package.
const OFFICIAL_SCOPE_NAMES = [
  // nestjs/nest monorepo (packages/)
  "common",
  "core",
  "microservices",
  "platform-express",
  "platform-fastify",
  "platform-socket.io",
  "platform-ws",
  "testing",
  "websockets",
  // referenced throughout the real docs corpus, separate repos
  "apollo",
  "axios",
  "azure-database",
  "azure-func-http",
  "azure-storage",
  "bull",
  "bullmq",
  "cache-manager",
  "cli",
  "config",
  "cqrs",
  "devtools-integration",
  "elasticsearch",
  "event-emitter",
  "graphql",
  "jwt",
  "mapped-types",
  "mau",
  "mercurius",
  "mongoose",
  "observe",
  "passport",
  "schedule",
  "schematics",
  "sequelize",
  "serve-static",
  "swagger",
  "terminus",
  "throttler",
  "typeorm",
] as const;

const OFFICIAL_SCOPE = new Set<string>(OFFICIAL_SCOPE_NAMES);

// Every official package's full name, for suggesting the real one when a query names a package that doesn't exist.
export function officialPackageNames(): string[] {
  return OFFICIAL_SCOPE_NAMES.map((name) => `@nestjs/${name}`);
}

// Names not in the table pass through unchanged, treated as literal package names; a subpath rides along ("platform-fastify/multipart").
export function expandPackageShorthand(name: string): string {
  const slash = name.indexOf("/");
  const head = slash === -1 ? name : name.slice(0, slash);
  return OFFICIAL_SCOPE.has(head) ? `@nestjs/${name}` : name;
}

// Inverse of the above, for display only — powers the package index's "nest-doc common.<name>" hint.
export function shorthandFor(packageName: string): string {
  const match = /^@nestjs\/([^/]+)(\/.*)?$/.exec(packageName);
  if (match && OFFICIAL_SCOPE.has(match[1]!)) return `${match[1]!}${match[2] ?? ""}`;
  return packageName;
}
