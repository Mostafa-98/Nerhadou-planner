import * as XLSX from "xlsx";

// Two feeds arrive from the company, and they speak different languages:
//
//  - "client"  the English Sales By Client report: Item Name / Territory Name,
//              Quantity, Free Unit, Total Quantity, with a title row on top.
//  - "ledger"  the Arabic invoice ledger: Mat. Desc. / Sal. Dist. Desc., Qty,
//              B. Qty, district names at village level ("شطانوف - اشمون").
//
// The importer finds the header row and the columns by name for whichever
// format it is looking at, then aggregates while reading: a 90k-row sheet
// becomes a small list of item x area cells.

export const DEFAULT_TERRITORIES = [
  "MENOFIA III MENOUF",
  "MENOFIA III ASHMOUN",
  "MENOFIA III BAGOUR",
  "MENOFIA III SANTARIS",
  "MENOFIA III SADAAT CITY",
  "MENOFIA II ELSHOHADAA",
  "MENOFIA II MONSHAA SULTAN",
];

export const DEFAULT_DISTRICTS = [
  "منوف",
  "أشمون",
  "الباجور",
  "مديرية التحرير",
  "سرس الليان",
  "سنتريس",
  "شطانوف",
  "اسطنها",
  "الشهداء",
];

export const DEFAULT_AREAS = {
  client: DEFAULT_TERRITORIES,
  ledger: DEFAULT_DISTRICTS,
};

// Per-box prices are used for the weighted overall achievement. "match" holds
// the words that identify the product in either feed, separated by commas.
export const DEFAULT_TARGETS = [
  { id: "ondalenz", label: "ONDALENZ 4MG", match: "ONDALENZ 4MG, اوندالينز 4", target: 1946, price: 115.2 },
  { id: "nopyretron", label: "NOPYRETRON", match: "NOPYR, نوبايريترون", target: 793, price: 43.2 },
  { id: "meclizigo", label: "MECLIZIGO", match: "MECLIZIGO, ميكليزيجو", target: 577, price: 64.8 },
  { id: "tulitroph", label: "TULITROPH", match: "TULITROPH, توليتروف", target: 108, price: 64.8 },
  { id: "nerdecong", label: "NERDECONG", match: "NERDECONG, نيرديكونج", target: 108, price: 57.6 },
];

const FORMATS = {
  client: {
    fields: {
      date: ["date", "sales date", "invoice date", "التاريخ", "تاريخ"],
      item: [
        "item name",
        "item description",
        "item desc",
        "item",
        "product name",
        "product description",
        "product",
        "material description",
        "material desc",
        "الصنف",
        "اسم الصنف",
        "المنتج",
        "description",
        "desc",
        "الوصف",
      ],
      area: ["territory name", "territory", "تيريتوري", "النطاق"],
      quantity: ["quantity", "qty", "الكمية"],
      free: ["free unit", "free units", "free", "free qty", "المجاني"],
      totalQuantity: ["total quantity", "total qty", "الكمية الإجمالية"],
    },
    areaRule: "exact",
  },
  ledger: {
    fields: {
      date: ["invoice date", "date", "تاريخ الفاتورة", "التاريخ"],
      item: [
        "mat desc",
        "material desc",
        "material description",
        "item description",
        "item desc",
        "item name",
        "mat name",
        "اسم الصنف",
        "المنتج",
        "description",
        "desc",
        "الوصف",
      ],
      area: ["sal dist desc", "sal district desc", "district desc", "اسم المنطقة"],
      quantity: ["qty", "quantity", "الكمية"],
      free: ["b qty", "bonus qty", "الكمية المجانية"],
    },
    areaRule: "district",
  },
};

// Bumped whenever the reader changes in a way that makes an already-saved
// source untrustworthy (a different item column, a different count). Saved
// sources from an older version are dropped and the page asks for a re-upload.
export const PARSE_VERSION = 3;

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const ARABIC_DIGIT_MAP = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";

// Same text, whatever spelling of the letter: used for Arabic item and
// district matching where أ/ا, ى/ي and ة/ه are written both ways.
export function normalizeText(value) {
  return String(value ?? "")
    .replace(/[\u064B-\u0652]/g, "")
    .replace(/\u0640/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeHeader(value) {
  return normalizeText(value)
    .replace(/[_\-/\\.,:;()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildColumns(headerRow, fields) {
  const byNormalized = new Map();
  (headerRow || []).forEach((header, index) => {
    const key = normalizeHeader(header);
    if (key && !byNormalized.has(key)) byNormalized.set(key, index);
  });

  const columns = {};
  Object.entries(fields).forEach(([field, aliases]) => {
    for (const alias of aliases) {
      const found = byNormalized.get(normalizeHeader(alias));
      if (found !== undefined) {
        columns[field] = found;
        break;
      }
    }
    if (columns[field] !== undefined) return;

    // Exports decorate headers ("Item Name (English)", "Qty."); a header that
    // starts with a long enough alias is the same column.
    for (const alias of aliases) {
      const key = normalizeHeader(alias);
      if (key.length < 5) continue;
      for (const [header, index] of byNormalized) {
        if (header.startsWith(key)) {
          columns[field] = index;
          break;
        }
      }
      if (columns[field] !== undefined) break;
    }
  });
  return columns;
}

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
// sheet_to_json: a full-month report builds tens of thousands of throwaway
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

// Returns { format, items, areas, cells, months, rowCount, ... }.
// cells is a flat [itemIndex, areaIndex, total, quantity, free] list.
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
    workbook.SheetNames.find((name) => /sales|data/i.test(name)) ||
    workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet || !sheet["!ref"]) throw new Error("empty");

  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const lastColumn = Math.min(range.e.c, 60);
  const headerLimit = Math.min(range.e.r, range.s.r + 14);

  let headerRowIndex = -1;
  let format = null;
  let columns = null;
  let bestScore = 0;

  for (let row = range.s.r; row <= headerLimit; row += 1) {
    const values = rowValues(sheet, row, lastColumn);

    Object.entries(FORMATS).forEach(([key, config]) => {
      const candidate = buildColumns(values, config.fields);
      const score = Object.keys(candidate).length;
      const usable =
        candidate.item !== undefined && candidate.area !== undefined;

      if (usable && score > bestScore) {
        headerRowIndex = row;
        format = key;
        columns = candidate;
        bestScore = score;
      }
    });
  }

  if (headerRowIndex < 0 || !format) throw new Error("headers");

  const headerValues = rowValues(sheet, headerRowIndex, lastColumn);

  // Some exports put a numeric item code in the "Item" column and the product
  // name in a plain "Description" column. If the item column reads as codes,
  // move to the widest text column so product matching still has names.
  const sampleRows = [];
  for (let row = headerRowIndex + 1; row <= Math.min(range.e.r, headerRowIndex + 120); row += 1) {
    sampleRows.push(rowValues(sheet, row, lastColumn));
  }
  const columnShape = (index) => {
    let filled = 0;
    let numeric = 0;
    let chars = 0;
    sampleRows.forEach((values) => {
      const raw = cleanText(values[index]);
      if (!raw) return;
      filled += 1;
      chars += raw.length;
      if (/^[\d.,\s-]+$/.test(raw)) numeric += 1;
    });
    return { filled, numeric, avg: filled ? chars / filled : 0 };
  };

  const itemShape = columnShape(columns.item);
  if (itemShape.filled && itemShape.numeric / itemShape.filled >= 0.6) {
    const used = new Set(
      Object.entries(columns)
        .filter(([field]) => field !== "item")
        .map(([, index]) => index)
    );
    let best = -1;
    let bestAvg = 0;
    for (let index = 0; index <= lastColumn; index += 1) {
      if (index === columns.item || used.has(index)) continue;
      const shape = columnShape(index);
      if (!shape.filled) continue;
      if (shape.numeric / shape.filled > 0.3) continue;
      if (shape.avg > bestAvg) {
        bestAvg = shape.avg;
        best = index;
      }
    }
    if (best >= 0 && bestAvg >= 6) columns = { ...columns, item: best };
  }

  const items = [];
  const itemIndex = new Map();
  const areas = [];
  const areaIndex = new Map();
  const cells = new Map();
  const months = new Set();
  let rowCount = 0;
  let skippedRows = 0;
  let bonus = 0;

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
    // is the same number by definition, so it is the fallback. The invoice
    // ledger has no total column: its Qty is the count, and B. Qty (bonus)
    // stays separate so the two feeds are counted the same way.
    let total = toNumber(valueOf(row, columns.totalQuantity));
    if (format === "client") {
      if (total === 0 && (quantity !== 0 || free !== 0)) total = quantity + free;
    } else {
      total = quantity;
      bonus += free;
    }

    rowCount += 1;
    const month = toMonth(valueOf(row, columns.date));
    if (month) months.add(month);

    const itemKey = indexOf(items, itemIndex, item);
    const areaKey = indexOf(
      areas,
      areaIndex,
      cleanText(valueOf(row, columns.area))
    );

    const key = `${itemKey}|${areaKey}`;
    const cell = cells.get(key) || [itemKey, areaKey, 0, 0, 0];
    cell[2] += total;
    cell[3] += quantity;
    cell[4] += free;
    cells.set(key, cell);
  }

  if (rowCount === 0) throw new Error("rows");

  return {
    version: PARSE_VERSION,
    id: `${fileName}-${Date.now()}`,
    fileName,
    format,
    importedAt: new Date().toISOString(),
    sheetName,
    headerRow: headerRowIndex + 1,
    rowCount,
    skippedRows,
    bonus,
    months: [...months].sort(),
    items,
    areas,
    cells: [...cells.values()],
    itemColumn: cleanText(headerValues[columns.item]) || "",
    // The biggest names in the file, shown on the page when nothing matches,
    // so a renamed product is a visible mismatch instead of a silent zero.
    sampleItems: [
      ...[...cells.values()]
        .reduce((acc, cell) => {
          acc.set(cell[0], (acc.get(cell[0]) || 0) + cell[2]);
          return acc;
        }, new Map())
        .entries(),
    ]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([index, total]) => ({ name: items[index], total })),
  };
}

// A ledger row belongs to a district when its district column is exactly the
// district name or ends with " - <district>" (village - district).
export function matchDistrict(rawArea, districts) {
  const value = normalizeText(rawArea);
  if (!value) return null;
  for (const district of districts || []) {
    const name = normalizeText(district);
    if (!name) continue;
    if (value === name || value.endsWith(" - " + name)) return district;
  }
  return null;
}

export function resolveAreaName(rawArea, format, areas) {
  if (format === "ledger") {
    return matchDistrict(rawArea, areas?.ledger) || rawArea;
  }
  return rawArea;
}

// True when the item name carries any of the comma-separated words, in
// either language ("ONDALENZ 4MG, اوندالينز 4").
// Same text with every separator dropped: "4MG", "4 MG", "4-mg." and
// "4 م.ج" all collapse to one string, which is what makes product matching
// survive the way each export writes a strength.
function compactText(value) {
  return normalizeText(value).replace(/[^\p{L}\p{N}]+/gu, "");
}

export function matchesKeywords(itemName, match) {
  const keywords = String(match || "")
    .split(",")
    .map((word) => normalizeText(word))
    .filter(Boolean);
  if (!keywords.length) return false;

  const name = normalizeText(itemName);
  const compactName = compactText(itemName);
  return keywords.some((word) => {
    if (name.includes(word)) return true;
    const compact = compactText(word);
    return compact.length > 2 && compactName.includes(compact);
  });
}

export function cellValue(cell, basis) {
  if (!cell) return 0;
  return basis === "quantity" ? cell[3] : cell[2];
}

// Splits a source's cells into item rows over the chosen areas. areaNameOf
// maps a stored area index to the name the page shows (districts fold
// villages into their district).
export function buildRows(source, selectedAreas, basis, areaNameOf) {
  if (!source) return [];
  const selected = new Set(selectedAreas || []);
  const perItem = new Map();

  source.cells.forEach((cell) => {
    const [itemKey, areaKey, total, quantity, free] = cell;
    const area = areaNameOf(areaKey);
    if (!selected.has(area)) return;

    let entry = perItem.get(itemKey);
    if (!entry) {
      entry = { total: 0, quantity: 0, free: 0, byArea: new Map() };
      perItem.set(itemKey, entry);
    }
    entry.total += total;
    entry.quantity += quantity;
    entry.free += free;
    const previous = entry.byArea.get(area);
    entry.byArea.set(
      area,
      previous
        ? [previous[0], previous[1], previous[2] + total, previous[3] + quantity, previous[4] + free]
        : [itemKey, areaKey, total, quantity, free]
    );
  });

  return source.items
    .map((name, index) => {
      const entry = perItem.get(index);
      return {
        index,
        name,
        byArea: entry ? entry.byArea : new Map(),
        total: entry ? entry.total : 0,
        quantity: entry ? entry.quantity : 0,
        free: entry ? entry.free : 0,
        value: entry ? (basis === "quantity" ? entry.quantity : entry.total) : 0,
      };
    })
    .filter((row) => row.value !== 0 || row.byArea.size > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}
