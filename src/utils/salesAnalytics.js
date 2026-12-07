import * as XLSX from "xlsx";

// "Sales By Client" reports arrive from the ERP with a title row on top, the
// real header a row or two lower, trailing summary rows at the bottom and a
// shifting set of extra columns (sometimes a duplicate empty one). So the
// importer finds the header row and the columns by name, never by position.
//
// Everything is aggregated while reading: an 87k-row sheet becomes a small
// list of item x territory cells, which is all the page needs and keeps the
// browser light on a phone.

export const DEFAULT_TERRITORIES = [
  "MENOFIA III MENOUF",
  "MENOFIA III ASHMOUN",
  "MENOFIA III BAGOUR",
  "MENOFIA III SANTARIS",
  "MENOFIA III SADAAT CITY",
  "MENOFIA II ELSHOHADAA",
  "MENOFIA II MONSHAA SULTAN",
];

// Per-box prices used for the weighted overall achievement.
export const DEFAULT_TARGETS = [
  { id: "ondalenz", label: "ONDALENZ 4MG", pattern: "ONDALENZ 4MG", target: 1946, price: 115.2 },
  { id: "nopyretron", label: "NOPYRETRON", pattern: "NOPYR", target: 793, price: 43.2 },
  { id: "meclizigo", label: "MECLIZIGO", pattern: "MECLIZIGO", target: 577, price: 64.8 },
  { id: "tulitroph", label: "TULITROPH", pattern: "TULITROPH", target: 108, price: 64.8 },
  { id: "nerdecong", label: "NERDECONG", pattern: "NERDECONG", target: 108, price: 57.6 },
];

const FIELDS = {
  date: ["date", "sales date", "invoice date", "التاريخ", "تاريخ"],
  item: ["item name", "item", "product name", "product", "الصنف", "اسم الصنف", "المنتج"],
  territory: ["territory name", "territory", "تيريتوري", "النطاق", "المنطقة"],
  governorate: ["governorate name", "governorate", "المحافظة"],
  quantity: ["quantity", "qty", "الكمية"],
  free: ["free unit", "free units", "free", "free qty", "الكمية المجانية", "المجاني"],
  totalQuantity: ["total quantity", "total qty", "الكمية الإجمالية", "إجمالي الكمية"],
};

export function normalizeHeader(value) {
  return String(value ?? "")
    .replace(/[\u064B-\u0652]/g, "") // Arabic diacritics
    .replace(/\u0640/g, "") // tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[_\-/\\.,:;()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildColumns(headerRow) {
  const byNormalized = new Map();
  (headerRow || []).forEach((header, index) => {
    const key = normalizeHeader(header);
    if (key && !byNormalized.has(key)) byNormalized.set(key, index);
  });

  const columns = {};
  Object.entries(FIELDS).forEach(([field, aliases]) => {
    for (const alias of aliases) {
      const found = byNormalized.get(normalizeHeader(alias));
      if (found !== undefined) {
        columns[field] = found;
        break;
      }
    }
  });
  return columns;
}

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const ARABIC_DIGIT_MAP = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";

export function toNumber(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;

  const ascii = String(value)
    .replace(ARABIC_DIGITS, (digit) => String(ARABIC_DIGIT_MAP.indexOf(digit) % 10))
    .replace(/[,\s]/g, "")
    .trim();

  if (ascii === "") return 0;
  const parsed = Number(ascii);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanText(value) {
  return String(value ?? "").trim();
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function toMonth(value) {
  if (value === null || value === undefined || value === "") return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}`;
  }
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    return parsed ? `${parsed.y}-${pad(parsed.m)}` : "";
  }

  const text = String(value).trim();
  const yearFirst = text.match(/(\d{4})[-/.](\d{1,2})/);
  if (yearFirst) return `${yearFirst[1]}-${pad(yearFirst[2])}`;
  const yearLast = text.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (yearLast) return `${yearLast[3]}-${pad(yearLast[2])}`;
  return "";
}

// Cells are read straight out of the sheet range instead of through
// sheet_to_json: an 87k-row report builds tens of thousands of throwaway
// arrays that way, and this only touches the columns the page needs.
function cellAt(sheet, row, column) {
  if (sheet["!data"]) return sheet["!data"][row]?.[column];
  return sheet[XLSX.utils.encode_cell({ r: row, c: column })];
}

function rowValues(sheet, row, lastColumn) {
  const values = [];
  for (let column = 0; column <= lastColumn; column += 1) {
    const cell = cellAt(sheet, row, column);
    values.push(cell ? cell.v : "");
  }
  return values;
}

// Returns { items, territories, cells, months, rowCount, ... }.
// cells is a flat [itemIndex, territoryIndex, total, quantity, free] list.
// Throws Error("empty" | "headers" | "rows") so the page can translate it.
export function parseSalesFile(buffer, fileName = "") {
  const workbook = XLSX.read(new Uint8Array(buffer), {
    type: "array",
    cellDates: true,
    cellStyles: false,
    cellHTML: false,
    cellFormula: false,
    raw: true,
  });

  const sheetName =
    workbook.SheetNames.find((name) => /sales/i.test(name)) ||
    workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet || !sheet["!ref"]) throw new Error("empty");

  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const lastColumn = Math.min(range.e.c, 60);

  let headerRowIndex = -1;
  let columns = null;
  let bestScore = 0;
  const headerLimit = Math.min(range.e.r, range.s.r + 14);

  for (let row = range.s.r; row <= headerLimit; row += 1) {
    const candidate = buildColumns(rowValues(sheet, row, lastColumn));
    const score = Object.keys(candidate).length;
    const usable =
      candidate.item !== undefined &&
      (candidate.territory !== undefined ||
        candidate.quantity !== undefined ||
        candidate.totalQuantity !== undefined);

    if (usable && score > bestScore) {
      headerRowIndex = row;
      columns = candidate;
      bestScore = score;
    }
  }

  if (headerRowIndex < 0) throw new Error("headers");

  const items = [];
  const itemIndex = new Map();
  const territories = [];
  const territoryIndex = new Map();
  const cells = new Map();
  const months = new Set();
  let rowCount = 0;
  let skippedRows = 0;

  const indexOf = (list, map, value) => {
    let found = map.get(value);
    if (found === undefined) {
      found = list.length;
      list.push(value);
      map.set(value, found);
    }
    return found;
  };

  const valueOf = (row, field) => {
    if (field === undefined) return "";
    const cell = cellAt(sheet, row, field);
    return cell ? cell.v : "";
  };

  for (let row = headerRowIndex + 1; row <= range.e.r; row += 1) {
    const item = cleanText(valueOf(row, columns.item));
    if (!item) {
      skippedRows += 1;
      continue;
    }

    const quantity = toNumber(valueOf(row, columns.quantity));
    const free = toNumber(valueOf(row, columns.free));
    // Some exports leave Total Quantity empty on a row; Quantity + Free Unit
    // is the same number by definition, so it is the fallback.
    let total = toNumber(valueOf(row, columns.totalQuantity));
    if (total === 0 && (quantity !== 0 || free !== 0)) {
      total = quantity + free;
    }

    rowCount += 1;
    const month = toMonth(valueOf(row, columns.date));
    if (month) months.add(month);

    const itemKey = indexOf(items, itemIndex, item);
    const territoryKey = indexOf(
      territories,
      territoryIndex,
      cleanText(valueOf(row, columns.territory))
    );

    const key = `${itemKey}|${territoryKey}`;
    const cell = cells.get(key) || [itemKey, territoryKey, 0, 0, 0];
    cell[2] += total;
    cell[3] += quantity;
    cell[4] += free;
    cells.set(key, cell);
  }

  if (rowCount === 0) throw new Error("rows");

  return {
    version: 1,
    fileName,
    importedAt: new Date().toISOString(),
    sheetName,
    headerRow: headerRowIndex + 1,
    rowCount,
    skippedRows,
    months: [...months].sort(),
    items,
    territories,
    cells: [...cells.values()],
  };
}
// Reads the value a cell contributes under the current basis.
export function cellValue(cell, basis) {
  if (!cell) return 0;
  return basis === "quantity" ? cell[3] : cell[2];
}

// Splits the stored cells into item rows over the chosen territories.
export function buildRows(data, selectedTerritories, basis) {
  if (!data) return [];
  const selected = new Set(selectedTerritories);
  const perItem = new Map();

  data.cells.forEach((cell) => {
    const [itemKey, territoryKey, total, quantity, free] = cell;
    const territory = data.territories[territoryKey];
    if (!selected.has(territory)) return;

    let entry = perItem.get(itemKey);
    if (!entry) {
      entry = { total: 0, quantity: 0, free: 0, byTerritory: new Map() };
      perItem.set(itemKey, entry);
    }
    entry.total += total;
    entry.quantity += quantity;
    entry.free += free;
    entry.byTerritory.set(territory, cell);
  });

  return data.items
    .map((name, index) => {
      const entry = perItem.get(index);
      return {
        index,
        name,
        byTerritory: entry ? entry.byTerritory : new Map(),
        total: entry ? entry.total : 0,
        quantity: entry ? entry.quantity : 0,
        free: entry ? entry.free : 0,
        value: entry ? (basis === "quantity" ? entry.quantity : entry.total) : 0,
      };
    })
    .filter((row) => row.value !== 0 || row.byTerritory.size > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}
