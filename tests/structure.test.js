import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

const FRONTEND_BRANCH = "feature/frontend";
const BACKEND_BRANCH = "feature/backend";

function repoRoot() {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  }).trim();
}

function showFile(branch, path) {
  let content = "";
  try {
    content = execFileSync("git", ["show", `${branch}:${path}`], {
      cwd: repoRoot(),
      encoding: "utf8",
    });
  } catch {
    assert.fail(`missing on ${branch}: ${path}`);
  }
  assert.ok(content.trim().length > 0, `empty on ${branch}: ${path}`);
  return content;
}

test("home page names the three portal roles", () => {
  const page = showFile(FRONTEND_BRANCH, "frontend/app/page.tsx");
  assert.match(page, /Физлицо/);
  assert.match(page, /Юрлицо/);
  assert.match(page, /Пассажир/);
  assert.match(page, /Каталог такси с осмотром, классом и отзывами по QR/);
});

test("catalog page is the catalog", () => {
  const page = showFile(FRONTEND_BRANCH, "frontend/app/catalog/page.tsx");
  assert.match(page, /Каталог/);
  assert.match(page, /CatalogBrowser/);
});

test("car card page is the card stub", () => {
  const page = showFile(FRONTEND_BRANCH, "frontend/app/catalog/[id]/page.tsx");
  assert.match(page, /каталог/);
  assert.match(page, /RequestButton/);
  assert.match(page, /Техпаспорт/);
});

test("catalog browser and demo car list exist", () => {
  const browser = showFile(
    FRONTEND_BRANCH,
    "frontend/components/CatalogBrowser.tsx",
  );
  const cars = showFile(FRONTEND_BRANCH, "frontend/lib/cars.ts");
  assert.match(browser, /function CatalogBrowser/);
  assert.match(cars, /export const cars\b/);
});

test("users module registers an individual and a legal entity", () => {
  const source = showFile(BACKEND_BRANCH, "backend/src/modules/users/index.ts");
  assert.match(source, /export function registerIndividual\(/);
  assert.match(source, /export function registerLegalEntity\(/);
});

test("cars module gets a car by id and by QR", () => {
  const source = showFile(BACKEND_BRANCH, "backend/src/modules/cars/index.ts");
  assert.match(source, /export function getCar\(/);
  assert.match(source, /export function getCarByQr\(/);
});

test("inspections module records an inspection", () => {
  const source = showFile(
    BACKEND_BRANCH,
    "backend/src/modules/inspections/index.ts",
  );
  assert.match(source, /export function recordInspection\(/);
});

test("reviews module leaves a QR review without a passenger account", () => {
  const source = showFile(BACKEND_BRANCH, "backend/src/modules/reviews/index.ts");
  assert.match(source, /export function leaveReviewByQr\(/);
  assert.match(source, /passengers are not accounts/);
  assert.match(source, /Пассажир по QR/);
});

test("backend entry references users, cars, inspections, and reviews", () => {
  const source = showFile(BACKEND_BRANCH, "backend/src/index.ts");
  for (const name of ["users", "cars", "inspections", "reviews"]) {
    assert.match(source, new RegExp(`\\./modules/${name}\\b`));
  }
});
