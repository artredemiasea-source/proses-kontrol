import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const templatePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "763- T1N D0CW1046 Erkek Kama.xlsx");
const worksheetName = "SERİ BAŞI";
const dataStartRow = 12;
const templateLastRow = 227;
const templatePartNumber = "D0CW1046";
const columnCount = 30;
const processColumns = [
  ["pq_date_marking", 21],
  ["pq_forms_present", 22],
  ["pq_machine_params", 23],
  ["pq_operator_knows", 24],
  ["pq_daily_maintenance", 25],
  ["pq_red_bin", 26],
  ["pq_alt_device", 27],
];

function measurementSlot(name) {
  const normalized = String(name || "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (normalized.includes("boy sapmas")) return 0;
  if (normalized.includes("ø5") || normalized.includes("diameter") || normalized.includes("cap 5")) return 1;
  return -1;
}

function validateRecords(records) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new TypeError("Dışa aktarılacak kontrol kaydı bulunamadı.");
  }
  if (records.length > 10000) {
    throw new RangeError("Tek seferde en fazla 10.000 kontrol kaydı dışa aktarılabilir.");
  }
  for (const [index, record] of records.entries()) {
    if (record.partNo !== templatePartNumber) {
      throw new TypeError(`Excel şablonu yalnızca ${templatePartNumber} referansını destekliyor.`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.recordDate || "")) {
      throw new TypeError(`${index + 1}. kaydın tarihi geçersiz.`);
    }
    if (!["Seribaşı/Üretimbaşı", "Proses Kontrol", "Son Kontrol"].includes(record.controlType)) {
      throw new TypeError(`${index + 1}. kaydın kontrol türü tanınmıyor.`);
    }
    if (!["OK", "NOK"].includes(record.visualResult) || !["KABUL", "RED"].includes(record.overallResult)) {
      throw new TypeError(`${index + 1}. kaydın kontrol sonucu geçersiz.`);
    }
    if (!Array.isArray(record.measurements) || record.measurements.length < 1 || record.measurements.length > 2) {
      throw new TypeError(`${index + 1}. kayıtta Excel şablonuna uygun bir veya iki ölçüm bulunmalıdır.`);
    }
    const slots = new Set();
    for (const measurement of record.measurements) {
      const slot = measurementSlot(measurement.name);
      if (slot < 0 || slots.has(slot)) {
        throw new TypeError(`${index + 1}. kaydın "${measurement.name || "Adsız"}" ölçüsü Excel şablonundaki ölçülerle eşleştirilemiyor.`);
      }
      slots.add(slot);
      if (!Array.isArray(measurement.values) || measurement.values.length !== 2
        || measurement.values.some((value) => !Number.isFinite(value))) {
        throw new TypeError(`${index + 1}. kaydın ölçüm değerleri geçersiz.`);
      }
      if (measurement.status === "NOK" && !Number.isFinite(measurement.deviation)) {
        throw new TypeError(`${index + 1}. kaydın "${measurement.name}" ölçü sapması geçersiz.`);
      }
    }
  }
}

function excelAnswer(key, value) {
  if (key === "pq_alt_device") {
    if (value === "Kullanılmadı") return "NOK";
    if (value === "Kullanılıyor") return "OK";
  }
  return value === "OK" || value === "NOK" ? value : null;
}

function measurementFormula(row, firstColumn, secondColumn, lowerColumn, upperColumn) {
  const range = `${firstColumn}${row}:${secondColumn}${row}`;
  return `IF($${upperColumn}$6=0,"",IF(MAXA(${range})-$${upperColumn}$6>0,IF($${lowerColumn}$6-MINA(${range})>0,MAXA(MAXA(${range})-$${upperColumn}$6,$${lowerColumn}$6-MINA(${range})),MAXA(${range})-$${upperColumn}$6),IF($${lowerColumn}$6-MINA(${range})>0,-($${lowerColumn}$6-MINA(${range})),"SAPMA YOK")))`;
}

function excelDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  if (new Date(timestamp).toISOString().slice(0, 10) !== isoDate) throw new TypeError("Kayıt tarihi geçersiz.");
  return (timestamp - Date.UTC(1899, 11, 30)) / 86400000;
}

function decodeXml(value) {
  return value
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getXmlAttribute(attributes, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\s)${escapedName}="([^"]*)"`, "i").exec(attributes);
  return match ? decodeXml(match[1]) : null;
}

function setXmlAttribute(attributes, name, value) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(\\s${escapedName}=")[^"]*(")`, "i");
  const escapedValue = escapeXml(value);
  if (pattern.test(attributes)) {
    return attributes.replace(pattern, (_, prefix, suffix) => `${prefix}${escapedValue}${suffix}`);
  }
  return `${attributes} ${name}="${escapedValue}"`;
}

function removeXmlAttribute(attributes, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return attributes.replace(new RegExp(`\\s${escapedName}="[^"]*"`, "ig"), "");
}

function columnNumber(reference) {
  const letters = /^([A-Z]+)/i.exec(reference)?.[1]?.toUpperCase();
  if (!letters) throw new TypeError(`Excel hücre adresi geçersiz: ${reference}`);
  let number = 0;
  for (const letter of letters) number = number * 26 + letter.charCodeAt(0) - 64;
  return number;
}

function columnLetters(number) {
  let value = number;
  let letters = "";
  while (value > 0) {
    value -= 1;
    letters = String.fromCharCode(65 + value % 26) + letters;
    value = Math.floor(value / 26);
  }
  return letters;
}

function parseCellNodes(rowBody, rowNumber) {
  const cells = new Map();
  const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  const residual = rowBody.replace(cellPattern, (match, attributes, body = "") => {
    const reference = getXmlAttribute(attributes, "r");
    if (!reference) throw new Error(`Excel ${rowNumber}. satırında hücre adresi bulunamadı.`);
    cells.set(columnNumber(reference), { attributes, body });
    return "";
  });
  if (residual.trim()) throw new Error(`Excel ${rowNumber}. satırında desteklenmeyen hücre içeriği var.`);
  return cells;
}

function serializeCell(cell) {
  return cell.body
    ? `<c${cell.attributes}>${cell.body}</c>`
    : `<c${cell.attributes}/>`;
}

function clearCell(cell) {
  cell.attributes = removeXmlAttribute(cell.attributes, "t");
  cell.body = "";
}

function setCell(cell, rowNumber, column, value) {
  cell.attributes = setXmlAttribute(cell.attributes, "r", `${columnLetters(column)}${rowNumber}`);
  if (value === null || value === undefined) {
    clearCell(cell);
    return;
  }
  if (typeof value === "string") {
    cell.attributes = setXmlAttribute(cell.attributes, "t", "inlineStr");
    cell.body = `<is><t xml:space="preserve">${escapeXml(value)}</t></is>`;
    return;
  }
  if (!Number.isFinite(value)) throw new TypeError(`Excel ${columnLetters(column)}${rowNumber} hücre değeri geçersiz.`);
  cell.attributes = removeXmlAttribute(cell.attributes, "t");
  cell.body = `<v>${value}</v>`;
}

function setFormulaCell(cell, rowNumber, column, formula, result) {
  cell.attributes = setXmlAttribute(cell.attributes, "r", `${columnLetters(column)}${rowNumber}`);
  if (typeof result === "string") {
    cell.attributes = setXmlAttribute(cell.attributes, "t", "str");
  } else {
    if (!Number.isFinite(result)) throw new TypeError(`Excel ${columnLetters(column)}${rowNumber} formül sonucu geçersiz.`);
    cell.attributes = removeXmlAttribute(cell.attributes, "t");
  }
  cell.body = `<f>${escapeXml(formula)}</f><v>${escapeXml(result)}</v>`;
}

function replaceCellValue(xml, reference, value) {
  const escapedReference = reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<c\\b([^>]*\\br="${escapedReference}"[^>]*)(?:\\/>|>([\\s\\S]*?)<\\/c>)`);
  const match = pattern.exec(xml);
  if (!match) throw new Error(`Excel şablonunda ${reference} hücresi bulunamadı.`);
  const cell = { attributes: match[1], body: "" };
  const rowNumber = Number(/\d+/.exec(reference)?.[0]);
  const column = columnNumber(reference);
  setCell(cell, rowNumber, column, value);
  return xml.replace(match[0], serializeCell(cell));
}

function createStyledRow(templateRow, rowNumber) {
  const rowTag = /^<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)$/.exec(templateRow);
  if (!rowTag) throw new Error("Excel şablonunda kopyalanacak veri satırı bulunamadı.");
  const attributes = setXmlAttribute(rowTag[1], "r", rowNumber);
  const sourceCells = parseCellNodes(rowTag[2] || "", rowNumber);
  const cells = new Map();
  for (let column = 1; column <= columnCount; column += 1) {
    const sourceCell = sourceCells.get(column);
    const attributesForCell = sourceCell
      ? setXmlAttribute(sourceCell.attributes, "r", `${columnLetters(column)}${rowNumber}`)
      : ` r="${columnLetters(column)}${rowNumber}"`;
    const cell = { attributes: attributesForCell, body: "" };
    clearCell(cell);
    cells.set(column, cell);
  }
  return { attributes, cells };
}

function serializeRow(attributes, cells) {
  const body = [...cells.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, cell]) => serializeCell(cell))
    .join("");
  return `<row${attributes}>${body}</row>`;
}

function setRecordCells(cells, record, rowNumber) {
  const write = (column, value) => {
    let cell = cells.get(column);
    if (!cell) {
      cell = { attributes: ` r="${columnLetters(column)}${rowNumber}"`, body: "" };
      cells.set(column, cell);
    }
    setCell(cell, rowNumber, column, value);
  };

  write(1, excelDate(record.recordDate));
  write(2, record.shift || null);
  write(3, record.recordTime || null);
  write(4, record.productionLot || null);
  const controlTypeColumn = record.controlType === "Seribaşı/Üretimbaşı" ? 5
    : record.controlType === "Proses Kontrol" ? 6 : 7;
  write(controlTypeColumn, "ü");
  write(8, record.operatorName || null);
  for (const column of [9, 10, 11, 12]) write(column, record.visualResult);

  for (const measurement of record.measurements) {
    const slot = measurementSlot(measurement.name);
    const [firstColumn, secondColumn, resultColumn] = slot === 0 ? [13, 14, 15] : [16, 17, 18];
    write(firstColumn, measurement.values[0]);
    write(secondColumn, measurement.values[1]);
    const result = measurement.status === "NOK" ? measurement.deviation : "SAPMA YOK";
    const formula = slot === 0
      ? measurementFormula(rowNumber, "M", "N", "M", "N")
      : measurementFormula(rowNumber, "P", "Q", "P", "Q");
    let resultCell = cells.get(resultColumn);
    if (!resultCell) {
      resultCell = { attributes: ` r="${columnLetters(resultColumn)}${rowNumber}"`, body: "" };
      cells.set(resultColumn, resultCell);
    }
    setFormulaCell(resultCell, rowNumber, resultColumn, formula, result);
  }

  write(19, record.materialLot || null);
  for (const [key, column] of processColumns) write(column, excelAnswer(key, record.processAnswers?.[key]));
  write(28, record.overallResult);
  write(29, record.inspectorName || null);
  write(30, [
    record.visualNote ? `Görsel: ${record.visualNote}` : "",
    record.explanation || "",
  ].filter(Boolean).join(" | ") || null);
}

function updateWorksheetXml(xml, records) {
  const sheetDataMatch = /<sheetData\b([^>]*)>([\s\S]*?)<\/sheetData>/.exec(xml);
  if (!sheetDataMatch) throw new Error("Excel şablonunda veri satırları bulunamadı.");
  const dataAttributes = sheetDataMatch[1];
  const dataContent = sheetDataMatch[2];
  const rowPattern = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  const rows = new Map();
  const residual = dataContent.replace(rowPattern, (match, attributes, body = "") => {
    const rowNumber = Number(getXmlAttribute(attributes, "r"));
    if (!Number.isInteger(rowNumber) || rowNumber < 1 || rows.has(rowNumber)) {
      throw new Error("Excel şablonundaki satır numaraları geçersiz.");
    }
    rows.set(rowNumber, { attributes, body, original: match });
    return "";
  });
  if (residual.trim()) throw new Error("Excel şablonunda desteklenmeyen veri satırı içeriği var.");

  const lastTemplateRow = templateLastRow;
  const lastOutputRow = Math.max(lastTemplateRow, dataStartRow + records.length - 1);
  const recordByRow = new Map(records.map((record, index) => [dataStartRow + index, record]));
  const unmergeRows = new Set(
    [...recordByRow.entries()]
      .filter(([rowNumber, record]) => rowNumber <= lastTemplateRow
        && record.measurements.some((measurement) => measurementSlot(measurement.name) === 0))
      .map(([rowNumber]) => rowNumber),
  );
  const styleRow = rows.get(lastTemplateRow)?.original;
  if (lastOutputRow > lastTemplateRow && !styleRow) {
    throw new Error(`Excel şablonunda ${lastTemplateRow}. satır biçimi bulunamadı.`);
  }

  const outputRowNumbers = new Set(rows.keys());
  for (let rowNumber = dataStartRow; rowNumber <= lastOutputRow; rowNumber += 1) {
    outputRowNumbers.add(rowNumber);
  }
  const outputRows = [...outputRowNumbers].sort((left, right) => left - right).map((rowNumber) => {
    const row = rows.get(rowNumber);
    if (rowNumber < dataStartRow || rowNumber > lastOutputRow) return row.original;
    const sourceRow = row || createStyledRow(styleRow, rowNumber);
    const cells = row ? parseCellNodes(row.body, rowNumber) : sourceRow.cells;
    for (const [column, cell] of cells) {
      if (column <= columnCount) clearCell(cell);
    }
    if (recordByRow.has(rowNumber)) setRecordCells(cells, recordByRow.get(rowNumber), rowNumber);
    return serializeRow(sourceRow.attributes, cells);
  });

  let updated = xml.replace(sheetDataMatch[0], `<sheetData${dataAttributes}>${outputRows.join("")}</sheetData>`);
  if (unmergeRows.size > 0) {
    const mergeMatch = /<mergeCells\b([^>]*)>([\s\S]*?)<\/mergeCells>/.exec(updated);
    if (!mergeMatch) throw new Error("Excel şablonunda ölçü hücresi birleşimleri bulunamadı.");
    const removedRows = new Set();
    const mergePattern = /<mergeCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mergeCell>)/g;
    const mergeBody = mergeMatch[2].replace(mergePattern, (match, attributes) => {
      const reference = getXmlAttribute(attributes, "ref");
      const matchRow = /^M(\d+):N(\d+)$/i.exec(reference || "");
      if (matchRow && matchRow[1] === matchRow[2]) {
        const rowNumber = Number(matchRow[1]);
        if (unmergeRows.has(rowNumber)) {
          removedRows.add(rowNumber);
          return "";
        }
      }
      return match;
    });
    if (removedRows.size !== unmergeRows.size) {
      throw new Error("Excel şablonunda ölçüm hücrelerinin birleşimi beklenen biçimde bulunamadı.");
    }
    const mergeCount = (mergeBody.match(/<mergeCell\b/g) || []).length;
    const mergeAttributes = setXmlAttribute(mergeMatch[1], "count", mergeCount);
    updated = updated.replace(mergeMatch[0], `<mergeCells${mergeAttributes}>${mergeBody}</mergeCells>`);
  }

  if (lastOutputRow > lastTemplateRow) {
    const dimensionMatch = /<dimension\b([^>]*?)\/>/.exec(updated);
    if (!dimensionMatch) throw new Error("Excel şablonunda sayfa boyut bilgisi bulunamadı.");
    const reference = getXmlAttribute(dimensionMatch[1], "ref");
    const range = /^([A-Z]+\d+):([A-Z]+)(\d+)$/i.exec(reference || "");
    if (!range) throw new Error("Excel şablonundaki sayfa boyutu geçersiz.");
    if (lastOutputRow > Number(range[3])) {
      const dimensionAttributes = setXmlAttribute(dimensionMatch[1], "ref", `${range[1]}:${range[2]}${lastOutputRow}`);
      updated = updated.replace(dimensionMatch[0], `<dimension${dimensionAttributes}/>`);
    }
  }

  return updated;
}

async function getWorksheetPath(zip, name) {
  const workbookFile = zip.file("xl/workbook.xml");
  const relationshipsFile = zip.file("xl/_rels/workbook.xml.rels");
  if (!workbookFile || !relationshipsFile) throw new Error("Excel çalışma kitabı yapısı geçersiz.");
  const [workbookXml, relationshipsXml] = await Promise.all([
    workbookFile.async("string"),
    relationshipsFile.async("string"),
  ]);
  const sheet = [...workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)]
    .find((match) => getXmlAttribute(match[1], "name") === name);
  if (!sheet) throw new Error(`Excel şablonunda "${name}" sayfası bulunamadı.`);
  const relationshipId = getXmlAttribute(sheet[1], "r:id");
  if (!relationshipId) throw new Error(`Excel "${name}" sayfasının bağlantısı bulunamadı.`);
  const relationship = [...relationshipsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)]
    .find((match) => getXmlAttribute(match[1], "Id") === relationshipId);
  const target = relationship && getXmlAttribute(relationship[1], "Target");
  if (!target) throw new Error(`Excel "${name}" sayfasının dosya yolu bulunamadı.`);
  const worksheetPath = target.startsWith("/")
    ? target.slice(1)
    : path.posix.normalize(path.posix.join("xl", target));
  if (!zip.file(worksheetPath)) throw new Error(`Excel "${name}" sayfası okunamadı.`);
  return worksheetPath;
}

export async function createExcelExportBuffer(records) {
  validateRecords(records);
  const sortedRecords = [...records].sort((a, b) =>
    `${a.recordDate}T${a.recordTime}`.localeCompare(`${b.recordDate}T${b.recordTime}`));
  const zip = await JSZip.loadAsync(await readFile(templatePath));
  const worksheetPath = await getWorksheetPath(zip, worksheetName);
  const worksheetXml = await zip.file(worksheetPath).async("string");
  const updatedWorksheetXml = replaceCellValue(
    replaceCellValue(updateWorksheetXml(worksheetXml, sortedRecords), "M6", -0.3),
    "N6",
    0.3,
  );
  if (updatedWorksheetXml === worksheetXml) throw new Error("Excel şablonunda aktarılacak değişiklik oluşmadı.");
  zip.file(worksheetPath, updatedWorksheetXml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
