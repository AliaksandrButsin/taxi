import assert from "node:assert/strict";
import test from "node:test";
import { mergeDocuments, normalizeExtraction, sniffImageMime } from "./scan.ts";

const frontRaw = {
  documentType: "karta_pobytu",
  documentTitle: "KARTA POBYTU",
  permitType: "ZEZWOLENIE NA POBYT CZASOWY",
  country: "POL",
  documentNumber: "RR3766932",
  surname: "BUTSIN",
  forenames: "Aliaksandr",
  sex: "M",
  nationality: "BLR",
  dateOfBirth: "1981-06-07",
  dateOfExpiry: "2026-02-16",
  cardAccessNumber: "738710",
  remarks: "DOSTEP DO RYNKU PRACY",
  addressOfRegistration: "   ",
  dateOfIssue: "",
  mrz: null,
};

const backRaw = {
  accepted: true,
  document: {
    documentType: "karta_pobytu",
    documentNumber: null,
    surname: null,
    dateOfIssue: "22.06.2023",
    issuingAuthority: "WOJEWODA PODLASKI",
    placeOfBirth: "CZYTA",
    countryOfBirth: "ROSJA",
    addressOfRegistration: null,
    pesel: "81060720659",
    eyeColour: "SZARY",
    heightCm: "170 cm",
    parentsForenames: ["ANATOLIJ", "NINA"],
    mrz: [
      "IRPOLRR37669320<<<<<<<<<<<<<<<<<<<",
      "8106078M2602165BLR<<<<<<<<<<<2",
      "BUTSIN<<ALIAKSANDR<<<<<<<<<<<<<<<",
    ],
  },
};

test("two sides of one karta pobytu become one JSON with null blanks", () => {
  const front = normalizeExtraction(frontRaw, "front");
  const back = normalizeExtraction(backRaw, "back");
  assert.ok(front);
  assert.ok(back);
  const merged = mergeDocuments([front, back]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0], {
    documentType: "karta_pobytu",
    documentTitle: "KARTA POBYTU",
    permitType: "ZEZWOLENIE NA POBYT CZASOWY",
    permitTypeRu: "временное разрешение на пребывание",
    country: "POL",
    documentNumber: "RR3766932",
    surname: "BUTSIN",
    forenames: "Aliaksandr",
    sex: "M",
    nationality: "BLR",
    dateOfBirth: "1981-06-07",
    dateOfExpiry: "2026-02-16",
    cardAccessNumber: "738710",
    remarks: "DOSTEP DO RYNKU PRACY",
    dateOfIssue: "2023-06-22",
    issuingAuthority: "WOJEWODA PODLASKI",
    placeOfBirth: "CZYTA",
    countryOfBirth: "ROSJA",
    addressOfRegistration: null,
    pesel: "81060720659",
    eyeColour: "SZARY",
    heightCm: 170,
    parentsForenames: ["ANATOLIJ", "NINA"],
    mrz: [
      "IRPOLRR37669320<<<<<<<<<<<<<<<<<<<",
      "8106078M2602165BLR<<<<<<<<<<<2",
      "BUTSIN<<ALIAKSANDR<<<<<<<<<<<<<<<",
    ],
    sides: ["front", "back"],
  });
});

test("different document numbers stay two JSON objects", () => {
  const passport = normalizeExtraction(
    {
      documentType: "passport_pol",
      documentNumber: "EA1234567",
      surname: "KOWALSKI",
      forenames: "JAN",
      dateOfBirth: "1990-01-01",
    },
    "front",
  );
  const idCard = normalizeExtraction(
    {
      documentType: "dowod_osobisty",
      documentNumber: "ABC123456",
      surname: "KOWALSKI",
      forenames: "JAN",
      dateOfBirth: "1990-01-01",
    },
    "front",
  );
  assert.ok(passport);
  assert.ok(idCard);
  const merged = mergeDocuments([passport, idCard]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].documentType, "passport_pol");
  assert.equal(merged[1].documentType, "dowod_osobisty");
  assert.equal("permitTypeRu" in merged[0], false);
  assert.equal("cardAccessNumber" in merged[1], false);
});

test("same name and dates merge only when the document type matches", () => {
  const first = normalizeExtraction(
    {
      documentType: "passport_blr",
      surname: "BUTSIN",
      forenames: "Aliaksandr",
      dateOfBirth: "07.06.1981",
    },
    "front",
  );
  const second = normalizeExtraction(
    {
      documentType: "passport_blr",
      surname: "Butsin",
      forenames: "ALIAKSANDR",
      dateOfBirth: "1981-06-07",
      dateOfExpiry: "2030-01-01",
    },
    "back",
  );
  const other = normalizeExtraction(
    {
      documentType: "passport_ukr",
      surname: "BUTSIN",
      forenames: "Aliaksandr",
      dateOfBirth: "1981-06-07",
    },
    "front",
  );
  assert.ok(first);
  assert.ok(second);
  assert.ok(other);
  assert.equal(mergeDocuments([first, second]).length, 1);
  assert.equal(mergeDocuments([first, other]).length, 2);
  assert.equal(mergeDocuments([first])[0].country, "BLR");
  assert.equal(mergeDocuments([first])[0].dateOfBirth, "1981-06-07");
});

test("files that are not document photos are not accepted as images", () => {
  assert.equal(sniffImageMime(Uint8Array.from([0x25, 0x50, 0x44, 0x46])), null);
  assert.equal(
    sniffImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    "image/png",
  );
  assert.equal(normalizeExtraction({ accepted: false }, "front"), null);
  assert.equal(
    normalizeExtraction(
      { documentType: "driver_license", documentNumber: "ABC123456", surname: "X" },
      "front",
    ),
    null,
  );
  assert.equal(
    normalizeExtraction({ documentType: "karta_pobytu", surname: "  ", remarks: "" }, "front"),
    null,
  );
});
