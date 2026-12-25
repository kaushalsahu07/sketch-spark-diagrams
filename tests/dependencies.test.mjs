import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";

// Include type imports and dynamic imports, including the lazy PDF module.
const files = new Set(globSync(["src/**/*.{ts,tsx}", "server/**/*.{ts,mjs}"])
  .map(file => file.replaceAll("\\", "/")));
const graph = new Map();
for (const file of files) {
  const imports = ts.preProcessFile(readFileSync(file, "utf8"), true, true).importedFiles;
  graph.set(file, imports.map(({ fileName }) => {
    if (!fileName.startsWith(".") && !fileName.startsWith("@/")) return fileName;
    const base = fileName.startsWith("@/") ? "src/" + fileName.slice(2) : posix.join(posix.dirname(file), fileName);
    return [base, base + ".ts", base + ".tsx", base + "/index.ts", base + "/index.tsx"]
      .find(candidate => files.has(candidate)) ?? base;
  }));
}

test("application modules have no circular imports", () => {
  const done = new Set(), stack = new Set();
  function visit(file) {
    if (!graph.has(file) || done.has(file)) return;
    assert.ok(!stack.has(file), [...stack, file].join(" -> "));
    stack.add(file);
    graph.get(file).forEach(visit);
    stack.delete(file);
    done.add(file);
  }
  assert.ok(graph.has("src/features/editor/components/Canvas.tsx"));
  files.forEach(visit);
});

test("server and shared modules stay independent of Fabric and the UI", () => {
  for (const [file, imports] of graph) {
    if (!file.startsWith("src/shared/") && !file.startsWith("server/")) continue;
    for (const target of imports) {
      assert.doesNotMatch(target, /^(?:fabric(?:\/|$)|src\/(?!shared\/))/, file + " imports " + target);
    }
  }
});
