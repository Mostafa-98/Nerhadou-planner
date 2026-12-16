import * as XLSX from "xlsx";
import { matchesKeywords, normalizeText, toNumber } from "./salesAnalytics.js";

// The distributor sheets (Pharma Overseas / Ibn Sina) are a different animal
// from the two company reports: one "Source" sheet of single-day snapshots,
// with a row per product per rep. His total is not an area filter but a name
// filter: only the rows whose Supervisor is him, and only the raw Sales column
// (the rep's Percent share is already inside it, so applying it again would
// count his sales twice). A file is a snapshot, not an increment, so the newest
// file per distributor replaces the older one instead of adding to it.

export const DISTRIBUTOR_PARSE_VERSION = 1;

// How the sheets write his name. Editable in the page, because the company
// writes names slightly differently from one export to the next.
export const DEFAULT_SUPERVISOR = "Mostafa Ibrahim Ismail Elsaka";

const HIS_NAME_ALIASES = ["مصطفي ابراهيم اسماعيل السقا", "مصطفى ابراهيم اسماعيل السقا"];

// Column names, per field. "exact" is tried first; "prefix" is the tolerant
// second pass for decorated headers ("Sales Qty (Box)"). Anything a prefix
// would catch by mistake (Sales value, Sales type, Sales stock) is listed in
// exclude, which is what keeps the money columns out of a quantity sum.
const COLUMNS = {
  supervisor: {
    exact: ["supervisor", "supervisor name", "sales supervisor", "المشرف", "اسم المشرف"],
    prefix: ["supervisor"],
  },
  product: {
    exact: [
      "product",
      "product name",
      "product description",
      "item",
      "item name",
      "item description",
      "material description",
      "mat desc",
      "المنتج",
      "اسم المنتج",
      "الصنف",
    ],
    prefix: ["product", "item"],
    exclude: ["code", "id", "value", "group", "category", "family", "type"],
  },
  sales: {
    exact: [
      "sales",
      "sales qty",
      "sales quantity",
      "sales in box",
      "sales boxes",
      "quantity",
      "qty",
      "البيع",
      "الكمية",
    ],
    prefix: ["sales"],
    exclude: ["value", "type", "stock", "price", "amount", "target", "forecast", "month", "day", "year"],
  },
  distributor: {
    exact: ["distributor", "distributor name", "الموزع", "اسم الموزع"],
    prefix: ["distributor"],
  },
  branch: { exact: ["branch", "branch name", "الفرع"], prefix: ["branch"] },
  line: { exact: ["line", "line name", "الخط"], prefix: [] },
  percent: { exact: ["percent", "percentage", "النسبة"], prefix: ["percent"] },
  day: { exact: ["day", "اليوم"], prefix: [] },
  month: { exact: ["month", "الشهر"], prefix: [] },
  year: { exact: ["year", "السنة"], prefix: [] },
  businessUnit: {
    exact: ["business unit", "business", "وحدة العمل"],
    prefix: ["business unit"],
  },
  areaManager: {
    exact: ["area manager", "area manager name", "مدير المنطقة"],
    prefix: ["area manager"],
  },
};

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
  يناير: 1, فبراير: 2, مارس: 3, ابريل: 4, إبريل: 4, مايو: 5, يونيو: 6,
  يوليو: 7, اغسطس: 8, أغسطس: 8, سبتمبر: 9, اكتوبر: 10, أكتوبر: 10,
  نوفمبر: 11, ديسمبر: 12,
};

const TOTAL_WORDS = new Set([
  "total",
  "grand total",
  "sub total",
  "subtotal",
  "sum",
  "المجموع",
  "الاجمالي",
  "إجمالي",
  "اجمالي",
  "الإجمالي",
  "total sales",
]);

function headerKey(value) {
  return normalizeText(value)
    .replace(/[_\-/\\.,:;()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickColumn(keys, rule) {
  if (!rule) return -1;
  for (const alias of rule.exact || []) {
    const index = keys.indexOf(headerKey(alias));
    if (index >= 0) return index;
  }
  for (const alias of rule.prefix || []) {
    const key = headerKey(alias);
    if (!key) continue;
    for (let index = 0; index < keys.length; index += 1) {
      const candidate = keys[index];
      if (!candidate || !candidate.startsWith(key)) continue;
      if ((rule.exclude || []).some((bad) => candidate.includes(bad))) continue;
      return index;
    }
  }
  return -1;
}

function buildColumns(headers) {
  const keys = (headers || []).map(headerKey);
  const columns = {};
  Object.entries(COLUMNS).forEach(([field, rule]) => {
    columns[field] = pickColumn(keys, rule);
  });
  return columns;
}

function cellAt(sheet, row, column) {
  if (column === undefined || column < 0) return undefined;
  if (sheet["!data"]) return sheet["!data"][row]?.[column];
  return sheet[XLSX.utils.encode_cell({ r: row, c: column })];
}

function cellValue(sheet, row, column) {
  const cell = cellAt(sheet, row, column);
  if (!cell) return "";
  return cell.v === undefined || cell.v === null ? "" : cell.v;
}

function textAt(sheet, row, column) {
  return String(cellValue(sheet, row, column)).trim();
}

function isTotalRow(value) {
  const key = headerKey(value);
  if (!key) return true;
  if (TOTAL_WORDS.has(key)) return true;
  return /^(total|sum)\b/.test(key) || /^(الاجمالي|المجموع)\b/.test(key);
}

function rowValues(sheet, row, lastColumn) {
  const values = [];
  for (let column = 0; column <= lastColumn; column += 1) {
    const cell = cellAt(sheet, row, column);
    values.push(cell ? cell.v : "");
  }
  return values;
}

function monthNumber(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return value >= 1 && value <= 12 ? Math.round(value) : 0;
  const key = normalizeText(value);
  if (MONTHS[key]) return MONTHS[key];
  const asNumber = Number(key);
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= 12) return asNumber;
  // "2026-12" or "Dec 2026" still name a month.
  const match = key.match(/(\d{4})[-/](\d{1,2})/) || key.match(/(\d{1,2})[-/](\d{4})/);
  if (match) {
    const candidate = Number(match[1].length === 4 ? match[2] : match[1]);
    if (candidate >= 1 && candidate <= 12) return candidate;
  }
  return 0;
}

function dayNumber(value) {
  const number = Math.round(Number(value));
  return Number.isInteger(number) && number >= 1 && number <= 31 ? number : 0;
}

function yearNumber(value) {
  const number = Math.round(Number(value));
  if (Number.isInteger(number) && number >= 2000 && number <= 2100) return number;
  const match = String(value ?? "").match(/(20\d{2})/);
  return match ? Number(match[1]) : 0;
}

const round6 = (value) => Math.round(Number(value || 0) * 1e6) / 1e6;

function pad(value) {
  return String(value).padStart(2, "0");
}

// dd/mm/yyyy for people, yyyy-mm-dd for sorting.
function snapshotOf(day, month, year) {
  if (!month || !year) return { label: "", key: "" };
  const key = `${year}-${pad(month)}-${day ? pad(day) : "00"}`;
  const label = day ? `${pad(day)}/${pad(month)}/${year}` : `${pad(month)}/${year}`;
  return { label, key };
}

function snapshotFromName(fileName) {
  const name = String(fileName || "");
  const dayFirst = name.match(/(\d{1,2})[-_. / ](\d{1,2})[-_. / ](20\d{2})/);
  if (dayFirst) {
    const day = dayNumber(dayFirst[1]);
    const month = Number(dayFirst[2]);
    const year = yearNumber(dayFirst[3]);
    if (day && month >= 1 && month <= 12) return snapshotOf(day, month, year);
  }
  const yearFirst = name.match(/(20\d{2})[-_. / ](\d{1,2})[-_. / ](\d{1,2})/);
  if (yearFirst) {
    const day = dayNumber(yearFirst[3]);
    const month = Number(yearFirst[2]);
    const year = yearNumber(yearFirst[1]);
    if (day && month >= 1 && month <= 12) return snapshotOf(day, month, year);
  }
  return { label: "", key: "" };
}

function distributorFromName(fileName) {
  const name = String(fileName || "");
  if (/pharma|فارما/i.test(name)) return "Pharma Overseas";
  if (/ibn\s*sina|ابن\s*سينا/i.test(name)) return "Ibn Sina";
  return "";
}

function supervisorNames(value) {
  const key = headerKey(value);
  const aliases = HIS_NAME_ALIASES.map((alias) => headerKey(alias));
  return { key, aliases };
}

function isHisRow(value, wantedKeys) {
  const { key } = supervisorNames(value);
  if (!key) return false;
  return wantedKeys.has(key);
}

function sheetOrder(workbook) {
  const names = workbook.SheetNames || [];
  const score = (name) => {
    const key = headerKey(name);
    if (key === "source") return 0;
    if (/source/.test(key)) return 1;
    if (/sales|data/.test(key)) return 2;
    return 3;
  };
  return [...names].sort((a, b) => score(a) - score(b));
}

function findHeader(sheet) {
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const lastColumn = Math.min(range.e.c, 80);
  const headerLimit = Math.min(range.e.r, range.s.r + 25);
  let best = null;

  for (let row = range.s.r; row <= headerLimit; row += 1) {
    const columns = buildColumns(rowValues(sheet, row, lastColumn));
    const found =
      (columns.supervisor >= 0 ? 1 : 0) +
      (columns.product >= 0 ? 1 : 0) +
      (columns.sales >= 0 ? 1 : 0);
    if (found < 3) continue;
    const score = Object.values(columns).filter((index) => index >= 0).length;
    if (!best || score > best.score) best = { row, columns, score };
  }
  return best;
}

// Returns the snapshot of one file: his rows only, totalled per product.
// Throws Error("empty" | "headers" | "rows") so the page can say what went
// wrong in his own words.
export function parseDistributorFile(buffer, fileName = "", options = {}) {
  const supervisorName = options.supervisorName || DEFAULT_SUPERVISOR;
  const workbook = XLSX.read(new Uint8Array(buffer), {
    type: "array",
    cellDates: false,
    cellStyles: false,
    cellHTML: false,
    cellFormula: false,
    raw: true,
  });

  let sheet = null;
  let sheetName = "";
  let header = null;
  for (const name of sheetOrder(workbook)) {
    const candidate = workbook.Sheets[name];
    if (!candidate || !candidate["!ref"]) continue;
    const found = findHeader(candidate);
    if (found) {
      sheet = candidate;
      sheetName = name;
      header = found;
      break;
    }
  }
  if (!sheet || !header) throw new Error("headers");

  const { columns } = header;
  const range = XLSX.utils.decode_range(sheet["!ref"]);

  const wanted = new Set([supervisorName, ...HIS_NAME_ALIASES].map((name) => headerKey(name)));

  const products = new Map();
  const supervisors = new Set();
  const branches = new Set();
  const lines = new Set();
  const distributors = new Map();
  const days = new Map();

  let dataRows = 0;
  let hisRows = 0;
  let total = 0;
  let rowsWithSales = 0;

  const bump = (map, key) => {
    if (!key) return;
    map.set(key, (map.get(key) || 0) + 1);
  };

  for (let row = header.row + 1; row <= range.e.r; row += 1) {
    const supervisor = textAt(sheet, row, columns.supervisor);
    const product = textAt(sheet, row, columns.product);

    // Blank rows, repeated header rows and the sheet's own total lines are not
    // sales. A file that ends with "Total" would otherwise double everything.
    if (!supervisor || !product) continue;
    if (isTotalRow(supervisor) || isTotalRow(product)) continue;
    if (headerKey(supervisor) === "supervisor" || headerKey(product) === "product") continue;

    dataRows += 1;
    supervisors.add(supervisor);
    if (!isHisRow(supervisor, wanted)) continue;

    const rawSales = cellValue(sheet, row, columns.sales);
    const sales = toNumber(rawSales);
    if (String(rawSales).trim() !== "") rowsWithSales += 1;

    hisRows += 1;
    // Sheets carry fractions of a box (a shared doctor), and floating point
    // turns 574.7 into 574.6999999999999; rounding at the row keeps the sum
    // readable without losing a real fraction.
    total = round6(total + sales);

    const productKey = headerKey(product);
    const entry = products.get(productKey) || { name: product, qty: 0 };
    entry.qty = round6(entry.qty + sales);
    products.set(productKey, entry);

    if (columns.branch >= 0) branches.add(textAt(sheet, row, columns.branch));
    if (columns.line >= 0) lines.add(textAt(sheet, row, columns.line));
    if (columns.distributor >= 0) bump(distributors, textAt(sheet, row, columns.distributor));

    if (columns.day >= 0 && columns.month >= 0 && columns.year >= 0) {
      const day = dayNumber(cellValue(sheet, row, columns.day));
      const month = monthNumber(cellValue(sheet, row, columns.month));
      const year = yearNumber(cellValue(sheet, row, columns.year));
      const key = snapshotOf(day, month, year).key;
      if (key) bump(days, key);
    }
  }

  if (dataRows === 0) throw new Error("rows");

  // The snapshot the file belongs to: the date most of his rows carry, and if
  // the sheet has no date columns, whatever date its own name carries.
  let snapshot = { label: "", key: "" };
  if (days.size) {
    const [key] = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
    const [year, month, day] = key.split("-");
    snapshot = {
      key,
      label: day === "00" ? `${month}/${year}` : `${day}/${month}/${year}`,
    };
  }
  if (!snapshot.key) snapshot = snapshotFromName(fileName);

  const distributor =
    [...distributors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ||
    distributorFromName(fileName) ||
    fileName ||
    "—";

  return {
    version: DISTRIBUTOR_PARSE_VERSION,
    id: `${fileName}-${Date.now()}`,
    fileName,
    sheetName,
    supervisorName,
    distributor,
    snapshotLabel: snapshot.label,
    snapshotKey: snapshot.key,
    importedAt: new Date().toISOString(),
    rowCount: hisRows,
    dataRows,
    rowsWithSales,
    total,
    products: [...products.values()]
      .filter((entry) => entry.name)
      .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name)),
    branches: [...branches].filter(Boolean).slice(0, 12),
    lines: [...lines].filter(Boolean).slice(0, 12),
    supervisorsSeen: [...supervisors].filter(Boolean).slice(0, 40),
  };
}

// One file per distributor: a new snapshot replaces the old one, and an older
// file uploaded by mistake does not overwrite a newer one already saved.
export function mergeDistributorSheets(existing, incoming) {
  const next = [...(existing || [])];
  const ignored = [];

  (incoming || []).forEach((sheet) => {
    const at = next.findIndex((saved) => saved.distributor === sheet.distributor);
    if (at < 0) {
      next.push(sheet);
      return;
    }
    const saved = next[at];
    const savedKey = saved.snapshotKey || "";
    const nextKey = sheet.snapshotKey || "";
    if (!savedKey || !nextKey || nextKey >= savedKey) {
      next[at] = sheet;
    } else {
      ignored.push({ fileName: sheet.fileName, kept: saved.fileName });
    }
  });

  return { sheets: next, ignored };
}

// The line he actually writes down: product name only, no strength and no
// pack size, in the order he writes them.
const PRODUCT_SHORT = {
  ondalenz: "ONDALENZ",
  nopyretron: "NOPYRETRON",
  meclizigo: "MECLIZIGO",
  nerdecong: "NERDECONG",
  tulitroph: "TULITROPH",
};

const PRODUCT_ORDER = ["ondalenz", "nopyretron", "meclizigo", "nerdecong", "tulitroph"];

const shortLabel = (target) => {
  const known = PRODUCT_SHORT[target.id];
  if (known) return known;
  // "ONDALENZ 4MG" -> "ONDALENZ": anything from the first digit on is strength
  // or pack size, which his summary never carries.
  const stripped = String(target.label || "")
    .replace(/\s*\d.*$/, "")
    .trim();
  return stripped || target.label || target.id;
};

// The five-line summary: files (his rows, latest sheet per distributor) plus
// the orders he types in and his share of the bulk, each kept apart so the
// number on screen can be explained line by line.
export function summarizeDistributorSheets(
  sheets,
  targets,
  extraByProduct = {},
  bulkByProduct = {}
) {
  const list = sheets || [];

  const rows = (targets || []).map((target, position) => {
    const perSheet = list.map((sheet) =>
      (sheet.products || []).reduce(
        (sum, entry) => sum + (matchesKeywords(entry.name, target.match) ? entry.qty : 0),
        0
      )
    );
    const files = perSheet.reduce((sum, value) => sum + value, 0);
    const extra = Number(extraByProduct[target.id]) || 0;
    const bulkValue = Number(bulkByProduct[target.id]) || 0;
    const goal = Number(target.target) || 0;
    return {
      id: target.id,
      label: shortLabel(target),
      position,
      match: target.match,
      perSheet,
      files,
      extra,
      bulkValue,
      total: files + extra + bulkValue,
      target: goal,
      price: Number(target.price) || 0,
      pct: goal > 0 ? ((files + extra + bulkValue) / goal) * 100 : 0,
    };
  });

  // Anything in the sheets that belongs to none of the five lines is listed,
  // not dropped: a renamed product shows up as a visible gap instead of a
  // quietly smaller total.
  const unmatched = new Map();
  list.forEach((sheet) => {
    (sheet.products || []).forEach((entry) => {
      const matched = (targets || []).some((target) => matchesKeywords(entry.name, target.match));
      if (matched) return;
      const key = headerKey(entry.name);
      const saved = unmatched.get(key) || { name: entry.name, qty: 0 };
      saved.qty += entry.qty;
      unmatched.set(key, saved);
    });
  });

  rows.sort((a, b) => {
    const ai = PRODUCT_ORDER.indexOf(a.id);
    const bi = PRODUCT_ORDER.indexOf(b.id);
    if (ai >= 0 || bi >= 0) {
      if (ai < 0) return 1;
      if (bi < 0) return -1;
      return ai - bi;
    }
    return a.position - b.position;
  });

  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const filesTotal = rows.reduce((sum, row) => sum + row.files, 0);
  const extraTotal = rows.reduce((sum, row) => sum + row.extra, 0);
  const bulkTotal = rows.reduce((sum, row) => sum + row.bulkValue, 0);
  const goals = rows.reduce((sum, row) => sum + row.target, 0);

  return {
    rows,
    unmatched: [...unmatched.values()].sort((a, b) => b.qty - a.qty),
    total,
    filesTotal,
    extraTotal,
    bulkTotal,
    pct: goals > 0 ? (total / goals) * 100 : 0,
  };
        }
