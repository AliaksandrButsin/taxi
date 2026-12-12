import assert from "node:assert/strict";
import test from "node:test";
import { carsApiUrl } from "../api-base";
import { PortalError, createOwnedCar, listCatalogCarsFromDb, previewVat } from "./portal";

test("published pages call the same host", () => {
  assert.equal(carsApiUrl("/api/cars"), "/api/cars");
  assert.equal(carsApiUrl("/api/workspaces"), "/api/workspaces");
});

test("a saved car is listed by the catalog API data", async () => {
  const viewer = { id: "11111111-1111-4111-8111-111111111111", email: "driver@example.com" };
  const form = new FormData();
  form.set("rodoAccepted", "true");
  form.set("make", "Toyota");
  form.set("model", "Camry");
  form.set("year", "2020");
  form.set("registrationNumber", "WX 10001");
  form.set("ownerName", "Jan");
  form.set("vin", "VIN123");
  const created = await createOwnedCar(viewer, form);
  const cars = await listCatalogCarsFromDb();
  assert.equal(created.make, "Toyota");
  assert.equal(cars.some((car) => car.id === created.id && car.registrationNumber === "WX 10001"), true);
});

test("a bad NIP does not call the whitelist", async () => {
  await assert.rejects(previewVat("12"), (error: unknown) => {
    assert.ok(error instanceof PortalError);
    assert.equal(error.status, 400);
    return true;
  });
});
