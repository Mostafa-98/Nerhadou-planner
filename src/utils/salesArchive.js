// A month of sales, kept the way he keeps it in his head: one entry per
// month, closed when that month's sheets are in, and readable again later
// without touching the working copy on the page.

export const SALES_ARCHIVE_VERSION = 1;

export const EMPTY_ARCHIVE = { version: SALES_ARCHIVE_VERSION, months: {} };

const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function monthKeyOf(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthParts(key) {
  const [year, month] = String(key || "").split("-");
  const index = Number(month) - 1;
  if (!year || !Number.isInteger(index) || index < 0 || index > 11) return null;
  return { year, index };
}

export function monthLabel(key, ar) {
  const parts = monthParts(key);
  if (!parts) return key || "";
  const name = ar ? AR_MONTHS[parts.index] : EN_MONTHS[parts.index];
  return `${name} ${parts.year}`;
}

export function monthShort(key, ar) {
  const parts = monthParts(key);
  if (!parts) return key || "";
  return ar ? AR_MONTHS[parts.index] : EN_MONTHS[parts.index].slice(0, 3);
}

// Newest first: the month he just closed is the one he is most likely to open.
export function sortedMonthKeys(months) {
  return Object.keys(months || {}).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

export function archiveOf(value) {
  if (!value || typeof value !== "object" || !value.months) return EMPTY_ARCHIVE;
  return value;
}

// Everything the page already holds about one month, in one record. The
// working copy on the page stays what it is; this is the closed copy.
export function buildMonthRecord({
  month,
  products,
  distributors,
  extras,
  bulk,
  source,
  note,
  ar,
}) {
  const rows = (products || []).map((row) => ({
    id: row.id,
    label: row.label,
    files: Number(row.files) || 0,
    extra: Number(row.extra) || 0,
    bulk: Number(row.bulk) || 0,
    total: Number(row.total) || 0,
  }));

  return {
    version: SALES_ARCHIVE_VERSION,
    month,
    label: monthLabel(month, ar),
    closedAt: new Date().toISOString(),
    note: String(note || "").trim(),
    source,
    products: rows,
    total: rows.reduce((sum, row) => sum + row.total, 0),
    distributors: (distributors || []).map((sheet) => ({
      name: sheet.name,
      fileName: sheet.fileName,
      snapshotLabel: sheet.snapshotLabel || "",
      rows: Number(sheet.rows) || 0,
      total: Number(sheet.total) || 0,
      products: (sheet.products || []).map((entry) => ({
        name: entry.name,
        qty: Number(entry.qty) || 0,
      })),
    })),
    extras: (extras || []).map((line) => ({
      productId: line.productId,
      qty: Number(line.qty) || 0,
      area: line.area || "",
      note: line.note || "",
    })),
    bulk: {
      pct: Number(bulk?.pct) || 1.73,
      rows: { ...(bulk?.rows || {}) },
    },
  };
}

// The month a sheet belongs to, so closing the month starts on the right one.
export function suggestedMonthKey(sheets, fallbackDate = new Date()) {
  const keys = (sheets || [])
    .map((sheet) => String(sheet.snapshotKey || ""))
    .filter((key) => /^\d{4}-\d{2}/.test(key))
    .sort();
  if (keys.length) return keys[keys.length - 1].slice(0, 7);
  return monthKeyOf(fallbackDate);
}
