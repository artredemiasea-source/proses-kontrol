import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectExcelTemplate } from "../excel-import.js";

const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=";
const templatePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "763- T1N D0CW1046 Erkek Kama.xlsx");

async function createImportWorkbook() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Kontrol Planı");
  sheet.addRow(["Müşteri", "Örnek Müşteri", "Parça No", "P-100", "Revizyon", "02"]);
  sheet.addRow(["Kalıp No", "516"]);
  sheet.addRow(["Parça Adı", "Örnek Parça", "Operasyon", "OP.10", "Malzeme", "PA6"]);
  sheet.addRow(["Fonksiyonel Sınıf", "Bağlantı"]);
  sheet.addRow(["Görsel Kontrol Metodu", "Göz", "Kontrol Sıklığı", "Saatlik"]);
  sheet.addRow(["Görsel Kabul Kriteri", "Çapak bulunmamalı"]);
  sheet.addRow(["Karakteristik", "Alt Limit", "Üst Limit", "Kontrol Metodu", "Göz Sayısı", "Ölçüm Sıklığı"]);
  sheet.addRow(["Ø5 ±0,2", 4.8, 5.2, "Kumpas", 2, "Saatlik"]);
  const imageId = workbook.addImage({ base64: tinyPng, extension: "png" });
  sheet.addImage(imageId, { tl: { col: 0, row: 10 }, br: { col: 5, row: 18 } });
  return workbook.xlsx.writeBuffer();
}

test("extracts labelled part fields, measurement limits, and an embedded drawing", async () => {
  const result = await inspectExcelTemplate(Buffer.from(await createImportWorkbook()));
  assert.deepEqual(result.fields, {
    customer: "Örnek Müşteri",
    partNo: "P-100",
    moldNo: "516",
    partName: "Örnek Parça",
    revision: "02",
    operation: "OP.10",
    material: "PA6",
    functionalClass: "Bağlantı",
    visualMethod: "Göz",
    visualFrequency: "Saatlik",
    visualCriteria: "Çapak bulunmamalı",
  });
  assert.deepEqual(result.characteristics, [{
    name: "Ø5 ±0,2",
    lowerLimit: 4.8,
    upperLimit: 5.2,
    method: "Kumpas",
    frequency: "Saatlik",
    eyeCount: 2,
  }]);
  assert.equal(result.drawing.mimeType, "image/png");
  assert.equal(Buffer.from(result.drawing.data, "base64").toString("base64"), tinyPng);
});

test("derives measurement limits from a tolerance string when separate limits are absent", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Ölçüler");
  sheet.addRow(["Ölçü Adı", "Spesifikasyon", "Kontrol Metodu"]);
  sheet.addRow(["Ø5 ±0,2", "", "Kumpas"]);
  const result = await inspectExcelTemplate(Buffer.from(await workbook.xlsx.writeBuffer()));
  assert.equal(result.characteristics.length, 1);
  assert.equal(result.characteristics[0].lowerLimit, 4.8);
  assert.equal(result.characteristics[0].upperLimit, 5.2);
  assert.equal(result.characteristics[0].method, "Kumpas");
});

test("imports part data, the measurement block, and the drawing from the supplied workbook", async () => {
  const result = await inspectExcelTemplate(await readFile(templatePath));
  assert.equal(result.fields.partNo, "D0CW1046");
  assert.equal(result.fields.partName, "ERKEK KAMA");
  assert.equal(result.fields.customer, "ROLLMECH");
  assert.equal(result.fields.material, "ENFLEX VU420 70A T2900 BK");
  assert.equal(result.fields.visualMethod, "Göz");
  assert.match(result.fields.visualCriteria, /Eksik enjeksiyon olmamalı/);
  assert.doesNotMatch(result.fields.visualCriteria, /Sac parçanın/);
  assert.deepEqual(result.characteristics.map(({ name, lowerLimit, upperLimit, method, eyeCount }) =>
    ({ name, lowerLimit, upperLimit, method, eyeCount })), [{
    name: "Ø5±0,2",
    lowerLimit: 4.8,
    upperLimit: 5.2,
    method: "LP017 KUMPAS",
    eyeCount: 2,
  }]);
  assert.equal(result.drawing.mimeType, "image/png");
});

test("rejects non-Excel and unrecognized workbooks with explicit errors", async () => {
  await assert.rejects(inspectExcelTemplate(Buffer.from("not an xlsx")), /geçerli bir \.xlsx/);
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Boş").addRow(["Hello", "World"]);
  await assert.rejects(inspectExcelTemplate(Buffer.from(await workbook.xlsx.writeBuffer())), /aktarılabilir/);
});
