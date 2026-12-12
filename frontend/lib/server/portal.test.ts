import assert from "node:assert/strict";
import test from "node:test";
import { carsApiUrl } from "../api-base";
import { readOwnedImage } from "./images";
import { pgOptions } from "./db";
import { PortalError, addSourcePhotos, createOwnedCar, listCatalogCarsFromDb, previewVat, readProfile } from "./portal";
import { classifyPhotos } from "./xai";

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

test("a cabinet photo is stored for the car", async () => {
  const viewer = { id: "22222222-2222-4222-8222-222222222222", email: "photos@example.com" };
  const form = new FormData();
  form.set("rodoAccepted", "true");
  form.set("make", "Skoda");
  form.set("model", "Fabia");
  form.set("year", "2018");
  form.set("registrationNumber", "WX 10002");
  const created = await createOwnedCar(viewer, form);
  const upload = new FormData();
  upload.append("carPhotos", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "car.jpg", { type: "image/jpeg" }));
  const car = await addSourcePhotos(viewer, created.id, upload);
  assert.equal(car.sourcePhotos.length, 1);
  const stored = await readOwnedImage(viewer.id, car.sourcePhotos[0].id);
  assert.equal(stored?.contentType, "image/jpeg");
  assert.ok((stored?.bytes.length ?? 0) > 0);
  const stranger = await readOwnedImage("33333333-3333-4333-8333-333333333333", car.sourcePhotos[0].id);
  assert.equal(stranger, null);
  const listed = (await listCatalogCarsFromDb()).find((item) => item.id === created.id);
  assert.equal(listed?.coverUrl ?? null, null);
});

test("photo recognition stays off until XAI_API_KEY is set", async () => {
  if (process.env.XAI_API_KEY) {
    return;
  }
  await assert.rejects(
    classifyPhotos([{ bytes: new Uint8Array([0xff, 0xd8, 0xff]), mediaType: "image/jpeg" }]),
    (error: unknown) => {
      assert.ok(error instanceof PortalError);
      assert.equal(error.status, 503);
      assert.equal(error.message.includes("XAI_API_KEY"), true);
      return true;
    },
  );
});

test("the cabinet opens for a signed-in account", async () => {
  const viewer = { id: "44444444-4444-4444-8444-444444444444", email: "cabinet@example.com" };
  const profile = await readProfile(viewer);
  assert.equal(profile.id, viewer.id);
  assert.equal(profile.email, viewer.email);
  assert.ok(Array.isArray(profile.cars));
});

test("a remote database link stays encrypted when the pooler certificate is untrusted", () => {
  const options = pgOptions("postgresql://app:secret@db.example.supabase.co:5432/postgres?sslmode=require");
  assert.equal(options.ssl?.rejectUnauthorized, false);
  assert.equal(options.connectionString.includes("sslmode=require"), true);
});

test("a bad NIP does not call the whitelist", async () => {
  await assert.rejects(previewVat("12"), (error: unknown) => {
    assert.ok(error instanceof PortalError);
    assert.equal(error.status, 400);
    return true;
  });
});
