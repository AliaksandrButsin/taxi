import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

const FRONTEND_BRANCH = "feature/frontend";
const BACKEND_BRANCH = "feature/backend";

const FRONTEND_FILES = [
  "frontend/package.json",
  "frontend/app/page.tsx",
  "frontend/app/catalog/page.tsx",
  "frontend/app/catalog/[id]/page.tsx",
];

const FRONTEND_DIRS = ["frontend/components", "frontend/lib"];

const BACKEND_MODULES = ["users", "cars", "inspections", "reviews"];

const BACKEND_FILES = [
  "backend/package.json",
  "backend/src/index.ts",
  ...BACKEND_MODULES.map((name) => `backend/src/modules/${name}/index.ts`),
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

test("feature/frontend has pages plus files under components and lib", () => {
  const files = listTree(FRONTEND_BRANCH);
  const present = new Set(files);

  for (const path of FRONTEND_FILES) {
    assert.ok(present.has(path), `missing on ${FRONTEND_BRANCH}: ${path}`);
  }

  for (const directory of FRONTEND_DIRS) {
    const nested = files.filter((path) => path.startsWith(`${directory}/`));
    assert.ok(
      nested.length >= 1,
      `expected at least one file under ${directory}/ on ${FRONTEND_BRANCH}`,
    );
  }
});

test("feature/backend module folders are only users, cars, inspections, and reviews", () => {
  const files = listTree(BACKEND_BRANCH);
  const present = new Set(files);

  for (const path of BACKEND_FILES) {
    assert.ok(present.has(path), `missing on ${BACKEND_BRANCH}: ${path}`);
  }

  const moduleFolders = files
    .map((path) => {
      const match = path.match(/^backend\/src\/modules\/([^/]+)\//);
      return match ? match[1] : null;
    })
    .filter((name) => name !== null);

  const unique = [...new Set(moduleFolders)].sort();
  assert.deepEqual(unique, [...BACKEND_MODULES].sort());
  assert.equal(unique.length, 4);
});
