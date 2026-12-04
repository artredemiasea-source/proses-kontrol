import ExcelJS from "exceljs";

const MAX_WORKSHEETS = 40;
const MAX_ROWS = 10000;
const MAX_COLUMNS = 100;
const MAX_CELLS = 100000;
const MAX_CHARACTERISTICS = 200;
const MIN_DRAWING_AREA = 16;

const fieldAliases = {
  customer: ["musteri", "musteri adi", "customer", "customer name"],
  partNo: ["parca no", "parca numarasi", "parca kodu", "part no", "part number", "item no", "drawing no"],
  moldNo: ["kalip no", "kalip numarasi", "kalip num", "mold no", "mold number", "tool no"],
  partName: ["parca adi", "urun adi", "part name", "product name", "item name"],
  revision: ["revizyon", "revizyon no", "revision", "revision no", "rev"],
  operation: ["operasyon", "operation", "process"],
  material: ["malzeme", "hammadde", "hammadde malz", "material", "raw material"],
  functionalClass: ["fonksiyonel sinif", "fonksiyonel sinifi", "functional class"],
  visualMethod: ["gorsel kontrol metodu", "gorsel kontrol yontemi", "visual inspection method"],
  visualFrequency: ["kontrol sikligi", "kontrol frekansi", "gorsel kontrol sikligi", "inspection frequency", "control frequency"],
  visualCriteria: ["gorsel kabul kriteri", "gorsel kontrol kriteri", "visual acceptance criteria", "visual criteria"],
};

const headerAliases = {
  name: ["olcu", "olcu adi", "karakteristik", "olcu karakteristigi", "kontrol ozelligi", "kontrol edilecek ozellik", "ozellik", "characteristic", "measurement", "dimension"],
  lower: ["alt limit", "alt sinir", "lower limit", "minimum", "min", "lsl"],
  upper: ["ust limit", "ust sinir", "upper limit", "maximum", "max", "usl"],
  specification: ["spesifikasyon", "tolerans", "olcu limiti", "limit", "specification", "tolerance"],
  method: ["olcum metodu", "olcum yontemi", "kontrol metodu", "kontrol yontemi", "olcum cihazi", "kontrol cihazi", "method", "gage", "gauge"],
  eyeCount: ["goz sayisi", "numune sayisi", "olcum adedi", "numune adedi", "sample size", "number of samples", "adet"],
  frequency: ["olcum sikligi", "kontrol sikligi", "olcum frekansi", "frequency", "sampling frequency"],
};

function normalizeText(value) {
  return String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function scalarValue(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return value;
  if (Array.isArray(value.richText)) return value.richText.map((item) => item.text || "").join("");
  if ("result" in value) return scalarValue(value.result);
  if (typeof value.text === "string") return value.text;
  return "";
}

function cellText(cell) {
  const value = scalarValue(cell.value);
  if (value === "") return "";
  if (typeof value === "number") return cell.text || String(value);
  return String(value).trim();
}

function normalizeNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function findHeaderKind(value) {
  const normalized = normalizeText(value);
  return Object.entries(headerAliases).find(([, aliases]) =>
    aliases.some((alias) => normalized === normalizeText(alias)))?.[0] || null;
}

function cellIsKnownLabel(value) {
  const normalized = normalizeText(value);
  return Object.values(fieldAliases).some((aliases) =>
    aliases.some((alias) => normalizeText(alias) === normalized));
}

function splitInlineField(text, aliases) {
  const match = /^([^:=]+)\s*[:=]\s*(.+)$/.exec(text);
  if (!match) return null;
  const label = normalizeText(match[1]);
  return aliases.some((alias) => normalizeText(alias) === label) ? match[2].trim() : null;
}

function valueForField(rows, aliases, rowIndex, columnIndex) {
  const current = rows[rowIndex].cells.get(columnIndex);
  const inlineValue = splitInlineField(current.text, aliases);
  if (inlineValue) return inlineValue;
  if (aliases.some((alias) => normalizeText(alias) === normalizeText(current.text))) {
    const row = rows[rowIndex];
    for (let column = columnIndex + 1; column <= Math.min(columnIndex + 5, MAX_COLUMNS); column += 1) {
      const candidate = row.cells.get(column);
      if (!candidate?.text || cellIsKnownLabel(candidate.text)) continue;
      return candidate.text;
    }
    for (let nextRow = rowIndex + 1; nextRow <= Math.min(rowIndex + 3, rows.length - 1); nextRow += 1) {
      const candidate = rows[nextRow].cells.get(columnIndex);
      if (!candidate?.text) continue;
      if (cellIsKnownLabel(candidate.text)) return null;
      return candidate.text;
    }
  }
  return null;
}

function extractFields(rows) {
  const fields = {};
  for (const [field, aliases] of Object.entries(fieldAliases)) {
    for (let rowIndex = 0; rowIndex < rows.length && !fields[field]; rowIndex += 1) {
      for (const [columnIndex, cell] of rows[rowIndex].cells) {
        const inlineValue = splitInlineField(cell.text, aliases);
        if (inlineValue) {
          fields[field] = inlineValue;
          break;
        }
        if (aliases.some((alias) => normalizeText(alias) === normalizeText(cell.text))) {
          const value = valueForField(rows, aliases, rowIndex, columnIndex);
          if (value) {
            fields[field] = value;
            break;
          }
        }
      }
    }
  }
  return fields;
}

function addCharacteristic(characteristics, characteristic) {
  const key = `${normalizeText(characteristic.name)}|${characteristic.lowerLimit ?? ""}|${characteristic.upperLimit ?? ""}`;
  const existing = characteristics.get(key);
  if (!existing || (!existing.method && characteristic.method) || (!existing.frequency && characteristic.frequency)) {
    characteristics.set(key, { ...existing, ...characteristic });
  }
  if (characteristics.size > MAX_CHARACTERISTICS) {
    throw new RangeError(`Excel dosyasında ${MAX_CHARACTERISTICS} ölçüden fazla bulundu; dosyayı sadeleştirin.`);
  }
}

function rightValue(row, column) {
  if (!row) return "";
  for (let nextColumn = column + 1; nextColumn <= Math.min(column + 5, MAX_COLUMNS); nextColumn += 1) {
    const candidate = row.cells.get(nextColumn);
    if (!candidate?.text || findHeaderKind(candidate.text) || cellIsKnownLabel(candidate.text)) continue;
    return candidate.text;
  }
  return "";
}

function isMethodLabel(value) {
  const normalized = normalizeText(value);
  return normalized.includes("olcum metodu") || normalized.includes("kontrol metodu")
    || normalized.includes("method") || normalized.includes("gauge");
}

function isFrequencyLabel(value) {
  const normalized = normalizeText(value);
  return normalized.includes("olcum frekansi") || normalized.includes("olcum sikligi")
    || normalized.includes("kontrol sikligi") || normalized.includes("frequency");
}

function extractBlockCharacteristics(sheetRows) {
  const rowByNumber = new Map(sheetRows.map((row) => [row.rowNumber, row]));
  const characteristics = [];
  for (const row of sheetRows) {
    for (const [column, cell] of row.cells) {
      const name = cell.text.trim();
      if (!name || findHeaderKind(name) || cellIsKnownLabel(name)) continue;
      const limitsRow = rowByNumber.get(row.rowNumber + 1);
      const lowerLimit = normalizeNumber(scalarValue(limitsRow?.cells.get(column)?.value));
      const upperLimit = normalizeNumber(scalarValue(limitsRow?.cells.get(column + 1)?.value));
      if (lowerLimit === null || upperLimit === null || lowerLimit >= upperLimit) continue;

      const methodRow = rowByNumber.get(row.rowNumber + 2);
      const methodEntry = [...(methodRow?.cells || [])]
        .find(([methodColumn, candidate]) => methodColumn >= column && methodColumn <= column + 1 && isMethodLabel(candidate.text));
      const hasDimensionText = /[±Øø]/.test(name);
      if (!methodEntry && !hasDimensionText) continue;
      const method = methodEntry ? rightValue(methodRow, methodEntry[0]) : "";

      let frequency = "";
      let eyeCount = 2;
      for (let delta = 2; delta <= 7; delta += 1) {
        const nearbyRow = rowByNumber.get(row.rowNumber + delta);
        if (!nearbyRow) continue;
        const frequencyEntry = [...nearbyRow.cells].find(([frequencyColumn, candidate]) =>
          frequencyColumn >= column && frequencyColumn <= column + 1 && isFrequencyLabel(candidate.text));
        if (frequencyEntry && !frequency) frequency = rightValue(nearbyRow, frequencyEntry[0]);
        const eyeHeaders = [...nearbyRow.cells].filter(([eyeColumn, candidate]) =>
          eyeColumn >= column && eyeColumn <= column + 1 && /^\d+ goz$/.test(normalizeText(candidate.text)));
        if (eyeHeaders.length) eyeCount = Math.min(4, eyeHeaders.length);
      }

      characteristics.push({ name, lowerLimit, upperLimit, method, frequency, eyeCount });
    }
  }
  return characteristics;
}

function extractVisualFields(sheets) {
  const criteria = new Set();
  const methods = new Set();
  const frequencies = new Set();
  for (const sheetRows of sheets) {
    const rowByNumber = new Map(sheetRows.map((row) => [row.rowNumber, row]));
    const seenVisualBlocks = new Set();
    for (const row of sheetRows) {
      for (const [column, cell] of row.cells) {
        const lines = cell.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (!lines.length || !normalizeText(lines[0]).includes("gorsel kontrol")) continue;
        const blockKey = normalizeText(lines.join(" "));
        if (seenVisualBlocks.has(blockKey)) continue;
        seenVisualBlocks.add(blockKey);
        lines.slice(1).forEach((line) => criteria.add(line));
        for (let delta = 1; delta <= 8; delta += 1) {
          const nearbyRow = rowByNumber.get(row.rowNumber + delta);
          if (!nearbyRow) continue;
          for (const [labelColumn, candidate] of nearbyRow.cells) {
            if (labelColumn < column || labelColumn > column + 1) continue;
            if (isMethodLabel(candidate.text)) {
              const value = rightValue(nearbyRow, labelColumn);
              if (value) methods.add(value);
            } else if (isFrequencyLabel(candidate.text)) {
              const value = rightValue(nearbyRow, labelColumn);
              if (value) frequencies.add(value);
            }
          }
        }
      }
    }
  }
  return {
    visualCriteria: [...criteria].join("; "),
    visualMethod: [...methods].join("; "),
    visualFrequency: [...frequencies].join("; "),
  };
}

function limitsFromText(name, specification) {
  const text = `${name} ${specification}`.replace(/−/g, "-");
  const toleranceMatch = /([+-]?\d+(?:[.,]\d+)?)\s*±\s*(\d+(?:[.,]\d+)?)/.exec(text);
  if (toleranceMatch) {
    const nominal = normalizeNumber(toleranceMatch[1]);
    const tolerance = normalizeNumber(toleranceMatch[2]);
    if (nominal !== null && tolerance !== null) return [nominal - tolerance, nominal + tolerance];
  }

  const separateTolerance = /±\s*(\d+(?:[.,]\d+)?)/.exec(text);
  if (separateTolerance) {
    const numbersBeforeTolerance = text.slice(0, separateTolerance.index).match(/[+-]?\d+(?:[.,]\d+)?/g) || [];
    const nominal = normalizeNumber(numbersBeforeTolerance.at(-1));
    const tolerance = normalizeNumber(separateTolerance[1]);
    if (nominal !== null && tolerance !== null) return [nominal - tolerance, nominal + tolerance];
  }

  const rangeMatch = /([+-]?\d+(?:[.,]\d+)?)\s*(?:\/|~|–|—|-\s*|\bto\b)\s*([+-]?\d+(?:[.,]\d+)?)/i.exec(text);
  if (rangeMatch) {
    const lower = normalizeNumber(rangeMatch[1]);
    const upper = normalizeNumber(rangeMatch[2]);
    if (lower !== null && upper !== null && lower < upper) return [lower, upper];
  }

  return [null, null];
}

function buildHeaderMap(cells) {
  const columns = {};
  for (const [column, cell] of cells) {
    const kind = findHeaderKind(cell.text);
    if (kind && columns[kind] === undefined) columns[kind] = column;
  }
  const recognized = Object.keys(columns).length;
  return columns.name !== undefined
    && recognized >= 2
    && ["lower", "upper", "specification", "method", "frequency", "eyeCount"].some((key) => columns[key] !== undefined)
    ? columns
    : null;
}

function extractCharacteristics(sheets) {
  const characteristics = new Map();
  for (const rows of sheets) {
    for (let headerIndex = 0; headerIndex < rows.length; headerIndex += 1) {
      const columns = buildHeaderMap(rows[headerIndex].cells);
      if (!columns) continue;

      for (let rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex += 1) {
        const cells = rows[rowIndex].cells;
        if (buildHeaderMap(cells)) break;
        const name = cells.get(columns.name)?.text?.trim();
        if (!name || findHeaderKind(name)) continue;

        const lower = columns.lower === undefined ? null : normalizeNumber(scalarValue(cells.get(columns.lower)?.value));
        const upper = columns.upper === undefined ? null : normalizeNumber(scalarValue(cells.get(columns.upper)?.value));
        const specification = columns.specification === undefined ? "" : cells.get(columns.specification)?.text || "";
        let [lowerLimit, upperLimit] = lower !== null && upper !== null
          ? [lower, upper]
          : limitsFromText(name, specification);
        if ((lowerLimit === null) !== (upperLimit === null)) {
          lowerLimit = null;
          upperLimit = null;
        }

        const rawEyeCount = columns.eyeCount === undefined ? null : normalizeNumber(scalarValue(cells.get(columns.eyeCount)?.value));
        const eyeCount = Number.isInteger(rawEyeCount) && rawEyeCount >= 1 && rawEyeCount <= 4 ? rawEyeCount : 2;
        const characteristic = {
          name,
          lowerLimit,
          upperLimit,
          method: columns.method === undefined ? "" : cells.get(columns.method)?.text || "",
          frequency: columns.frequency === undefined ? "" : cells.get(columns.frequency)?.text || "",
          eyeCount,
        };
        addCharacteristic(characteristics, characteristic);
      }
    }
  }
  for (const rows of sheets) {
    for (const characteristic of extractBlockCharacteristics(rows)) {
      addCharacteristic(characteristics, characteristic);
    }
  }
  return [...characteristics.values()];
}

function extractDrawing(workbook, worksheets) {
  const candidates = [];
  for (const worksheet of worksheets) {
    for (const image of worksheet.getImages()) {
      const media = workbook.getImage(image.imageId);
      if (!media?.buffer || !["png", "jpg", "jpeg"].includes(media.extension)) continue;
      const width = Math.abs((image.range?.br?.nativeCol ?? 0) - (image.range?.tl?.nativeCol ?? 0));
      const height = Math.abs((image.range?.br?.nativeRow ?? 0) - (image.range?.tl?.nativeRow ?? 0));
      const area = width * height;
      if (area < MIN_DRAWING_AREA) continue;
      candidates.push({ area, media });
    }
  }
  candidates.sort((left, right) => right.area - left.area || right.media.buffer.length - left.media.buffer.length);
  const candidate = candidates[0];
  if (!candidate) return null;
  const mimeType = candidate.media.extension === "png" ? "image/png" : "image/jpeg";
  return {
    mimeType,
    extension: candidate.media.extension === "jpg" ? "jpg" : candidate.media.extension,
    data: candidate.media.buffer.toString("base64"),
  };
}

export async function inspectExcelTemplate(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new TypeError("Seçilen dosya geçerli bir .xlsx çalışma kitabı değil.");
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch (error) {
    throw new TypeError(`Excel dosyası okunamadı: ${error.message}`);
  }
  if (workbook.worksheets.length === 0 || workbook.worksheets.length > MAX_WORKSHEETS) {
    throw new TypeError(`Excel dosyası 1–${MAX_WORKSHEETS} çalışma sayfası içermelidir.`);
  }

  let totalCells = 0;
  const sheets = workbook.worksheets.map((worksheet) => {
    const rows = [];
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber > MAX_ROWS) return;
      const cells = new Map();
      row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
        totalCells += 1;
        if (totalCells > MAX_CELLS) {
          throw new RangeError(`Excel dosyası ${MAX_CELLS} dolu hücre sınırını aşıyor.`);
        }
        if (columnNumber <= MAX_COLUMNS) {
          const text = cellText(cell);
          if (text) cells.set(columnNumber, { text, value: scalarValue(cell.value) });
        }
      });
      if (cells.size) rows.push({ rowNumber, cells });
    });
    return rows;
  });

  const sheetData = sheets.map((rows, index) => {
    const fields = extractFields(rows);
    for (const [field, value] of Object.entries(extractVisualFields([rows]))) {
      if (!fields[field] && value) fields[field] = value;
    }
    const characteristics = extractCharacteristics([rows]);
    return {
      worksheet: workbook.worksheets[index],
      fields,
      characteristics,
      score: Object.keys(fields).length + characteristics.length * 10,
    };
  });
  const primaryPart = sheetData
    .filter((sheet) => sheet.fields.partNo)
    .sort((left, right) => right.score - left.score)[0]?.fields.partNo;
  const selectedSheets = sheetData
    .filter((sheet) => !primaryPart || !sheet.fields.partNo || normalizeText(sheet.fields.partNo) === normalizeText(primaryPart))
    .sort((left, right) => right.score - left.score);
  const fields = {};
  const characteristics = new Map();
  for (const sheet of selectedSheets) {
    for (const [field, value] of Object.entries(sheet.fields)) {
      if (!fields[field] && value) fields[field] = value;
    }
    for (const characteristic of sheet.characteristics) addCharacteristic(characteristics, characteristic);
  }
  const drawing = extractDrawing(workbook, selectedSheets.map((sheet) => sheet.worksheet));
  if (Object.keys(fields).length === 0 && characteristics.size === 0 && !drawing) {
    throw new TypeError("Excel'de aktarılabilir parça bilgisi, ölçü tablosu veya gömülü teknik resim bulunamadı.");
  }

  return { fields, characteristics: [...characteristics.values()], drawing };
}
