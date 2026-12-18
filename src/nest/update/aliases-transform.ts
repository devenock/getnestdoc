import type TS from "typescript";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { toPosixPath } from "../../core/posix-path.ts";

// `ts` is a parameter rather than a static import, since this module ships in the runtime `nest-doc update` bundle.

// `slug` is undefined for a route with no component of its own (redirect or loadChildren container); `loadChildrenSpec` is left for the caller to resolve.
type ParsedRoute = {
  path: string;
  slug?: string;
  redirectTo?: string;
  children?: ParsedRoute[];
  loadChildrenSpec?: string;
};

function findObjectProp(ts: typeof TS, obj: TS.ObjectLiteralExpression, name: string): TS.PropertyAssignment | undefined {
  return obj.properties.find(
    (p): p is TS.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === name,
  );
}

function findLoadChildrenImportSpec(ts: typeof TS, initializer: TS.Expression): string | undefined {
  let spec: string | undefined;
  function visit(node: TS.Node): void {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg)) spec = arg.text;
    }
    ts.forEachChild(node, visit);
  }
  visit(initializer);
  return spec;
}

// Derives a component's slug from its own import path via pure path arithmetic, no filesystem access.
function resolveComponentSlug(fileDir: string, importSpec: string, pagesRoot: string): string {
  const componentDir = dirname(resolve(fileDir, importSpec));
  return toPosixPath(relative(pagesRoot, componentDir));
}

// A redirect is either a string, or a helper call whose first argument is the target path — upstream's
// `movedTo('/http/cookies')` and `splitInto('/data/overview', sections)` (the default, fragment-less target).
// Anything else (a function, a computed path) yields undefined and the redirect is skipped, never guessed.
function redirectTarget(ts: typeof TS, initializer: TS.Expression): string | undefined {
  if (ts.isStringLiteral(initializer)) return initializer.text;
  if (ts.isCallExpression(initializer)) {
    const arg = initializer.arguments[0];
    if (arg && ts.isStringLiteral(arg)) return arg.text;
  }
  return undefined;
}

function parseRouteArray(
  ts: typeof TS,
  array: TS.ArrayLiteralExpression,
  imports: Map<string, string>,
  fileDir: string,
  pagesRoot: string,
): ParsedRoute[] {
  const routes: ParsedRoute[] = [];

  for (const element of array.elements) {
    if (!ts.isObjectLiteralExpression(element)) continue;

    const pathProp = findObjectProp(ts, element, "path");
    const path = pathProp && ts.isStringLiteral(pathProp.initializer) ? pathProp.initializer.text : "";

    const route: ParsedRoute = { path };

    const childrenProp = findObjectProp(ts, element, "children");
    if (childrenProp && ts.isArrayLiteralExpression(childrenProp.initializer)) {
      route.children = parseRouteArray(ts, childrenProp.initializer, imports, fileDir, pagesRoot);
    }

    // A route with both `component` and `children` is a structural layout wrapper (verified: exactly one in the real tree), contributing no slug of its own.
    const componentProp = findObjectProp(ts, element, "component");
    if (componentProp && ts.isIdentifier(componentProp.initializer) && !route.children) {
      const spec = imports.get(componentProp.initializer.text);
      if (spec) route.slug = resolveComponentSlug(fileDir, spec, pagesRoot);
    }

    const redirectToProp = findObjectProp(ts, element, "redirectTo");
    const redirect = redirectToProp && redirectTarget(ts, redirectToProp.initializer);
    if (redirect !== undefined) route.redirectTo = redirect;

    const loadChildrenProp = findObjectProp(ts, element, "loadChildren");
    if (loadChildrenProp) {
      const spec = findLoadChildrenImportSpec(ts, loadChildrenProp.initializer);
      if (spec) route.loadChildrenSpec = spec;
    }

    routes.push(route);
  }

  return routes;
}

// Parses one *.routes.ts file into its top-level route array; `pagesRoot` is the `homepage/pages` directory every component's slug is computed relative to.
function parseRoutesFile(ts: typeof TS, sourceText: string, fileName: string, fileDir: string, pagesRoot: string): ParsedRoute[] {
  const sourceFile = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true);

  const imports = new Map<string, string>();
  ts.forEachChild(sourceFile, (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      const spec = node.moduleSpecifier.text;
      for (const element of node.importClause.namedBindings.elements) {
        imports.set(element.name.text, spec);
      }
    }
  });

  let routesArray: TS.ArrayLiteralExpression | undefined;
  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isVariableStatement(node)) return;
    for (const decl of node.declarationList.declarations) {
      if (decl.initializer && ts.isArrayLiteralExpression(decl.initializer)) {
        routesArray = decl.initializer;
      }
    }
  });

  if (!routesArray) {
    throw new Error(`${fileName}: no exported route array found`);
  }

  return parseRouteArray(ts, routesArray, imports, fileDir, pagesRoot);
}

// Walks the full route graph from app.routes.ts, reading loadChildren files as encountered — the one graph-walk both build-aliases.ts and its tests need.
export function buildUrlToSlug(ts: typeof TS, appRoutesPath: string, pagesRoot: string, guideSlugs: Set<string>): Map<string, string> {
  const table = new Map<string, string>();
  const redirects: { from: string; to: string }[] = [];

  function walk(routes: ParsedRoute[], urlPrefix: string[], fileDir: string): void {
    for (const route of routes) {
      const urlParts = route.path ? [...urlPrefix, route.path] : urlPrefix;
      const urlPath = urlParts.join("/");

      if (route.slug !== undefined) {
        if (!guideSlugs.has(route.slug)) {
          throw new Error(
            `route "/${urlPath}" resolves to guide slug "${route.slug}", which is not in guides.json. ` +
              "Do not skip unresolvable entries — either the resolution logic is wrong or guides.json is stale.",
          );
        }
        // First occurrence wins, matching Angular's own route-matching order (verified: 'enterprise' is defined twice in the real tree).
        if (!table.has(urlPath)) table.set(urlPath, route.slug);
      }

      if (route.redirectTo !== undefined && route.path !== "**" && urlPath !== "") {
        // Angular resolves an absolute target from the root and a relative one against the route's parent.
        const target = route.redirectTo.split("#")[0]!.split("?")[0]!;
        const to = target.startsWith("/") ? target.slice(1) : [...urlPrefix, target].filter(Boolean).join("/");
        redirects.push({ from: urlPath, to: to.replace(/\/+$/, "") });
      }

      if (route.children) {
        walk(route.children, urlParts, fileDir);
      }

      if (route.loadChildrenSpec) {
        const childAbsPath = `${resolve(fileDir, route.loadChildrenSpec)}.ts`;
        const childDir = dirname(childAbsPath);
        const childText = readFileSync(childAbsPath, "utf8");
        const childRoutes = parseRoutesFile(ts, childText, childAbsPath, childDir, pagesRoot);
        walk(childRoutes, urlParts, childDir);
      }
    }
  }

  const appDir = dirname(appRoutesPath);
  const rootRoutes = parseRoutesFile(ts, readFileSync(appRoutesPath, "utf8"), appRoutesPath, appDir, pagesRoot);
  walk(rootRoutes, [], appDir);

  // Old URLs that upstream now redirects (the Techniques split, moved recipes) keep resolving to the guide
  // they land on, so a slug that worked before a docs restructure keeps working after it. A real route always
  // wins over a redirect; chains are followed a bounded number of times; a target that lands on no guide is
  // dropped rather than guessed.
  for (let pass = 0; pass < 5; pass++) {
    let added = false;
    for (const { from, to } of redirects) {
      if (table.has(from)) continue;
      const slug = table.get(to);
      if (slug !== undefined) {
        table.set(from, slug);
        added = true;
      }
    }
    if (!added) break;
  }

  return table;
}

// Keeps queries that worked against the previous corpus working after an upstream restructure, derived from the
// previous alias table rather than hand-maintained. Two rules, both only for keys the new table doesn't already have:
// - a renamed guide file: `url → oldSlug` before, `url → newSlug` now (via an upstream redirect), and `oldSlug` is
//   gone — `oldSlug` becomes an alias of `newSlug` (e.g. `techniques/mongo` → `data/mongo`);
// - an alias carried forward earlier keeps pointing at its guide while that guide exists.
// A page upstream removed without a redirect stays a miss, matching the site.
export function carryForwardAliases(table: Map<string, string>, previous: Record<string, string>, guideSlugs: Set<string>): void {
  for (const [url, oldSlug] of Object.entries(previous)) {
    const newSlug = table.get(url);
    if (newSlug !== undefined && !guideSlugs.has(oldSlug) && !table.has(oldSlug)) table.set(oldSlug, newSlug);
  }
  for (const [key, slug] of Object.entries(previous)) {
    if (!table.has(key) && !guideSlugs.has(key) && guideSlugs.has(slug)) table.set(key, slug);
  }
}
