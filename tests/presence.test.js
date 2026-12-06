import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

const FRONTEND_BRANCH = "feature/frontend";
const BACKEND_BRANCH = "feature/backend";

const FRONTEND_PAGES = [
  "frontend/app/page.tsx",
  "frontend/app/catalog/page.tsx",
  "frontend/app/catalog/[id]/page.tsx",
];

const FRONTEND_PATHS = [...FRONTEND_PAGES, "frontend/package.json"];

const BACKEND_MODULES = [
  "backend/src/modules/users/index.ts",
  "backend/src/modules/cars/index.ts",
  "backend/src/modules/inspections/index.ts",
  "backend/src/modules/reviews/index.ts",
];

const BACKEND_PATHS = [
  "backend/src/index.ts",
  ...BACKEND_MODULES,
  "backend/package.json",
];

function repoRoot() {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  }).trim();
}

function listTree(branch) {
  const output = execFileSync("git", ["ls-tree", "-r", "--name-only", branch], {
    cwd: repoRoot(),
    encoding: "utf8",
  });
  return output.split("\n").filter((line) => line.length > 0);
}

test("feature/frontend has the home, catalog, and car card pages", () => {
  const files = listTree(FRONTEND_BRANCH);
  const present = new Set(files);

  for (const path of FRONTEND_PATHS) {
    assert.ok(present.has(path), `missing on ${FRONTEND_BRANCH}: ${path}`);
  }

  const pages = files.filter((path) => FRONTEND_PAGES.includes(path));
  assert.deepEqual([...pages].sort(), [...FRONTEND_PAGES].sort());
  assert.equal(pages.length, 3);
});

test("feature/backend has users, cars, inspections, and reviews modules", () => {
  const files = listTree(BACKEND_BRANCH);
  const present = new Set(files);

  for (const path of BACKEND_PATHS) {
    assert.ok(present.has(path), `missing on ${BACKEND_BRANCH}: ${path}`);
  }

  const modules = files.filter((path) =>
    /^backend\/src\/modules\/[^/]+\/index\.ts$/.test(path),
  );
  assert.deepEqual([...modules].sort(), [...BACKEND_MODULES].sort());
  assert.equal(modules.length, 4);
});
