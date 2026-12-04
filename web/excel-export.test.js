import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createExcelExportBuffer } from "../excel-export.js";

const templatePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "763- T1N D0CW1046 Erkek Kama.xlsx");
const processAnswers = {
  pq_date_marking: "OK",
  pq_forms_present: "OK",
  pq_machine_params: "OK",
  pq_operator_knows: "OK",
  pq_daily_maintenance: "OK",
  pq_red_bin: "OK",
  pq_alt_device: "Kullanılmadı",
};

function record(overrides = {}) {
  return {
    partNo: "D0CW1046",
    recordDate: "2026-12-04",
    recordTime: "07:01",
    shift: "A",
    productionLot: "LOT-2407",
    controlType: "Seribaşı/Üretimbaşı",
    operatorName: "Ahmet Yılmaz",
    inspectorName: "Mustafa Şahin",
    visualResult: "OK",
    visualNote: "",
    materialLot: "ML-8803",
    overallResult: "KABUL",
    explanation: "",
    measurements: [
      { name: "Boy Sapması (-0,3 / +0,3)", values: [0.07, 0.03], status: "OK", deviation: 0 },
      { name: "Ø5 ±0,2", values: [5.02, 5], status: "OK", deviation: 0 },
    ],
    processAnswers,
    ...overrides,
  };
}

test("exports filtered records into the original workbook layout and replaces only its target rows", async () => {
  const buffer = await createExcelExportBuffer([
    record({
      recordDate: "2026-12-05",
      recordTime: "08:00",
      controlType: "Proses Kontrol",
      visualResult: "NOK",
      overallResult: "RED",
      visualNote: "Çapak görüldü",
      explanation: "Parça ayrıldı",
      measurements: [
        { name: "Boy Sapması (-0,3 / +0,3)", values: [-0.35, 0], status: "NOK", deviation: -0.05 },
        { name: "Ø5 ±0,2", values: [5.25, 4.95], status: "NOK", deviation: 0.05 },
      ],
      processAnswers: { ...processAnswers, pq_alt_device: "Kullanılıyor" },
    }),
    record(),
  ]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[1];
  const [templateZip, exportZip] = await Promise.all([
    JSZip.loadAsync(await readFile(templatePath)),
    JSZip.loadAsync(buffer),
  ]);
  const templateParts = Object.keys(templateZip.files).filter((name) => !templateZip.files[name].dir).sort();
  const exportParts = Object.keys(exportZip.files).filter((name) => !exportZip.files[name].dir).sort();
  assert.deepEqual(exportParts, templateParts);
  for (const name of templateParts) {
    if (name === "xl/worksheets/sheet2.xml") continue;
    assert.deepEqual(
      await exportZip.file(name).async("nodebuffer"),
      await templateZip.file(name).async("nodebuffer"),
      `${name} should remain byte-for-byte unchanged`,
    );
  }
  const exportedWorksheetXml = await exportZip.file("xl/worksheets/sheet2.xml").async("string");
  assert.match(exportedWorksheetXml, /<row r="1048518" spans="4:4"><c r="D1048518" s="8"\/><\/row>/);

  assert.equal(workbook.worksheets.length, 3);
  assert.equal(sheet.name, "SERİ BAŞI");
  assert.equal(sheet.model.merges.length, 428);
  assert.equal(sheet.getImages().length, 4);
  assert.equal(sheet.getCell("I12").isMerged, true);
  assert.equal(sheet.getCell("M12").isMerged, false);
  assert.equal(sheet.getCell("M12").numFmt, "0.00");
  assert.equal(sheet.getCell("N12").numFmt, "0.00");
  assert.equal(sheet.getCell("N12").border.right.style, "thin");
  assert.equal(sheet.getCell("N12").alignment.horizontal, "center");
  assert.equal(sheet.getCell("M6").value, -0.3);
  assert.equal(sheet.getCell("N6").value, 0.3);

  assert.equal(sheet.getCell("A12").value.toISOString(), "2026-12-04T00:00:00.000Z");
  assert.equal(sheet.getCell("E12").value, "ü");
  assert.equal(sheet.getCell("M12").value, 0.07);
  assert.equal(sheet.getCell("N12").value, 0.03);
  assert.equal(sheet.getCell("P12").value, 5.02);
  assert.equal(sheet.getCell("Q12").value, 5);
  assert.equal(sheet.getCell("O12").value.result, "SAPMA YOK");
  assert.match(sheet.getCell("O12").value.formula, /MAXA\(M12:N12\)/);
  assert.equal(sheet.getCell("AA12").value, "NOK");

  assert.equal(sheet.getCell("A13").value.toISOString(), "2026-12-05T00:00:00.000Z");
  assert.equal(sheet.getCell("F13").value, "ü");
  assert.equal(sheet.getCell("I13").value, "NOK");
  assert.equal(sheet.getCell("L13").value, "NOK");
  assert.equal(sheet.getCell("O13").value.result, -0.05);
  assert.equal(sheet.getCell("R13").value.result, 0.05);
  assert.equal(sheet.getCell("AA13").value, "OK");
  assert.equal(sheet.getCell("AD13").value, "Görsel: Çapak görüldü | Parça ayrıldı");

  assert.equal(sheet.getCell("A14").value, null);
  assert.equal(sheet.getCell("O14").value, null);
  assert.equal(workbook.worksheets[2].getCell("A12").value.toISOString(), "2026-08-07T00:00:00.000Z");
  assert.equal(workbook.worksheets[2].getImages().length, 2);
});

test("rejects records that cannot be represented in the supplied part template", async () => {
  await assert.rejects(createExcelExportBuffer([record({ partNo: "OTHER" })]), /yalnızca D0CW1046/);
  await assert.rejects(createExcelExportBuffer([record({ measurements: [] })]), /bir veya iki ölçüm/);
  await assert.rejects(createExcelExportBuffer([record({
    measurements: [{ name: "Bilinmeyen ölçü", values: [1, 2], status: "OK", deviation: 0 }],
  })]), /eşleştirilemiyor/);
});

test("places a single diameter measurement in the template's second measurement group", async () => {
  const buffer = await createExcelExportBuffer([record({
    measurements: [{ name: "Ø5 ±0,2", values: [5.01, 4.98], status: "OK", deviation: 0 }],
  })]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[1];

  assert.equal(sheet.getCell("M12").isMerged, true);
  assert.equal(sheet.getCell("M12").value, null);
  assert.equal(sheet.getCell("O12").value, null);
  assert.equal(sheet.getCell("P12").value, 5.01);
  assert.equal(sheet.getCell("Q12").value, 4.98);
  assert.equal(sheet.getCell("R12").value.result, "SAPMA YOK");
});
