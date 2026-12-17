import { useState } from "react";
import { CalendarDays, Check, Save, Trash2, X } from "lucide-react";
import { monthKeyOf, monthLabel, sortedMonthKeys } from "../utils/salesArchive.js";
import "../sales.css";

const fmt = (value) =>
  Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });

function closedLabel(iso, ar) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(ar ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// The month strip at the top of the Sales page: the working month, every
// closed month next to it with its total, and the one button that closes the
// month he is standing in.
export function SalesMonthsBar({
  ar,
  archive,
  openMonth,
  setOpenMonth,
  suggestedMonth,
  canSave,
  onSave,
}) {
  const months = archive?.months || {};
  const keys = sortedMonthKeys(months);
  const [saving, setSaving] = useState(false);
  // Null means "whatever the sheets suggest", so a new upload moves the month
  // on its own and a month he picked by hand stays picked.
  const [monthInput, setMonthInput] = useState(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const month = monthInput || suggestedMonth || monthKeyOf(new Date());

  const yearTotals = keys.reduce((acc, key) => {
    const year = key.slice(0, 4);
    acc[year] = (acc[year] || 0) + (Number(months[key]?.total) || 0);
    return acc;
  }, {});

  const save = () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    if (months[month]) {
      const ok = window.confirm(
        ar
          ? `${monthLabel(month, ar)} محفوظ بالفعل. أستبدله بالبيانات الحالية؟`
          : `${monthLabel(month, false)} is already saved. Replace it with the current numbers?`
      );
      if (!ok) return;
    }
    onSave(month, note);
    setSaving(false);
    setNote("");
    setMessage(
      ar
        ? `تم حفظ ${monthLabel(month, ar)}.`
        : `${monthLabel(month, false)} saved.`
    );
  };

  return (
    <div className="panel sales-months">
      <div className="panel-heading">
        <h3>
          <CalendarDays size={16} />
          {ar ? "شهور البيع" : "Sales months"}
        </h3>
        <span className="status">
          {keys.length
            ? ar
              ? `${keys.length} شهر محفوظ`
              : `${keys.length} saved month(s)`
            : ar
              ? "مفيش شهور محفوظة"
              : "No saved months yet"}
        </span>
      </div>

      <p className="sales-footnote">
        {ar
          ? "كل شهر بتحفظه بيقعد في بياناتك (على جهازك، وعلى حسابك لما تكون داخل)، وتقدر تفتحه في أي وقت ترجع تشوف عملت إيه."
          : "Every month you save stays in your data (on this device, and on your account when you are signed in), and you can open it again whenever you want to see what you did."}
      </p>

      <div className="sales-month-chips">
        <button
          type="button"
          className={`sales-month-chip ${!openMonth ? "active" : ""}`}
          onClick={() => setOpenMonth("")}
        >
          {ar ? "الشهر الحالي" : "Current month"}
        </button>
        {keys.map((key) => (
          <button
            type="button"
            key={key}
            className={`sales-month-chip ${openMonth === key ? "active" : ""}`}
            onClick={() => setOpenMonth(key)}
          >
            <span>{monthLabel(key, ar)}</span>
            <b>{fmt(months[key]?.total)}</b>
          </button>
        ))}
      </div>

      {Object.keys(yearTotals).length ? (
        <p className="sales-month-years">
          {Object.entries(yearTotals)
            .sort((a, b) => (a[0] < b[0] ? 1 : -1))
            .map(([year, total]) => `${year}: ${fmt(total)}`)
            .join(" · ")}
        </p>
      ) : null}

      {!openMonth ? (
        <div className="sales-month-save">
          {saving ? (
            <div className="sales-month-form">
              <label className="sales-label" htmlFor="sales-month-input">
                {ar ? "الشهر" : "Month"}
              </label>
              <input
                id="sales-month-input"
                className="sales-input sales-input-sm"
                type="month"
                value={month}
                onChange={(event) => setMonthInput(event.target.value)}
              />
              <label className="sales-label" htmlFor="sales-month-note">
                {ar ? "ملاحظة (اختياري)" : "Note (optional)"}
              </label>
              <input
                id="sales-month-note"
                className="sales-input sales-input-sm"
                type="text"
                value={note}
                placeholder={ar ? "مثلاً: شهر كامل بعد آخر شيت" : "e.g. full month, last sheet in"}
                onChange={(event) => setNote(event.target.value)}
              />
              <div className="export-actions">
                <button type="button" className="export-button" onClick={save}>
                  <Check size={15} />
                  {ar ? "احفظ" : "Save"}
                </button>
                <button
                  type="button"
                  className="export-button"
                  onClick={() => {
                    setSaving(false);
                    setMessage("");
                  }}
                >
                  <X size={15} />
                  {ar ? "إلغاء" : "Cancel"}
                </button>
              </div>
            </div>
          ) : (
            <div className="export-actions">
              <button
                type="button"
                className="export-button"
                onClick={() => {
                  setSaving(true);
                  setMessage("");
                }}
                disabled={!canSave}
                title={
                  canSave
                    ? ""
                    : ar
                      ? "ارفع شيت الشهر الأول"
                      : "Upload the month's sheet first"
                }
              >
                <Save size={15} />
                {ar ? "احفظ الشهر" : "Save this month"}
              </button>
              {message ? <span className="sales-month-saved">{message}</span> : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

// One closed month, opened: the same five lines he closed it with, plus the
// sheets and orders behind them, and nothing that can edit it by accident.
export function SalesMonthView({ ar, record, onBack, onDelete }) {
  const products = record?.products || [];
  const distributors = record?.distributors || [];
  const extras = (record?.extras || []).filter((line) => Number(line.qty));
  const bulkRows = Object.entries(record?.bulk?.rows || {}).filter(([, row]) => {
    if (!row) return false;
    return Number(row.final) || Number(row.companyTotal);
  });

  return (
    <div className="panel sales-month-view">
      <div className="panel-heading">
        <h3>
          {monthLabel(record.month, ar)}
          <span className="sales-format-badge">
            {ar ? "شهر محفوظ" : "saved month"}
          </span>
        </h3>
        <span className="status">
          {ar ? "اتحفظ" : "saved"} {closedLabel(record.closedAt, ar)}
        </span>
      </div>

      <p className="sales-footnote">
        {ar
          ? "دي أرقام الشهر زي ما كانت وقت ما حفظته. الشغل الحالي على الصفحة مش بيتأثر بيها."
          : "These are the month's numbers as they were when you saved it. The working numbers on the page are untouched."}
      </p>

      {record.note ? <p className="sales-month-note">{record.note}</p> : null}

      <div className="sales-final-lines">
        {products.map((row) => (
          <div className="sales-final-line" key={row.id}>
            <span className="sales-final-name">
              {row.label}
              {row.extra || row.bulk ? (
                <small className="sales-final-break">
                  {ar ? "ملفات" : "files"} {fmt(row.files)}
                  {row.extra ? ` · ${ar ? "إضافي" : "extras"} +${fmt(row.extra)}` : ""}
                  {row.bulk ? ` · ${ar ? "بلك" : "bulk"} ${fmt(row.bulk)}` : ""}
                </small>
              ) : null}
            </span>
            <strong className="sales-final-qty">{fmt(row.total)}</strong>
            <span className="sales-final-pct" />
          </div>
        ))}
      </div>

      <p className="sales-month-total">
        {ar ? "إجمالي الشهر" : "Month total"}: <b>{fmt(record.total)}</b>
      </p>

      {distributors.length ? (
        <details className="sales-unmatched">
          <summary>
            {ar
              ? `شيتات الشهر (${distributors.length})`
              : `The month's sheets (${distributors.length})`}
          </summary>
          <div className="sales-sample-list">
            {distributors.map((sheet) => (
              <div className="sales-sample-row" key={`${sheet.name}-${sheet.fileName}`}>
                <span>
                  <b>{sheet.name}</b>
                  {sheet.snapshotLabel ? ` · ${sheet.snapshotLabel}` : ""} ·{" "}
                  {ar ? `${fmt(sheet.rows)} صف باسمك` : `${fmt(sheet.rows)} of your rows`}
                </span>
                <b>{fmt(sheet.total)}</b>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      {extras.length ? (
        <details className="sales-unmatched">
          <summary>
            {ar
              ? `أوردرات إضافية (${extras.length})`
              : `Extra orders (${extras.length})`}
          </summary>
          <div className="sales-sample-list">
            {extras.map((line, index) => (
              <div className="sales-sample-row" key={`${line.productId}-${index}`}>
                <span>
                  {line.productId}
                  {line.area ? ` · ${line.area}` : ""}
                  {line.note ? ` · ${line.note}` : ""}
                </span>
                <b>+{fmt(line.qty)}</b>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      {bulkRows.length ? (
        <details className="sales-unmatched">
          <summary>
            {ar ? `البلك (${bulkRows.length})` : `Bulk (${bulkRows.length})`}
          </summary>
          <div className="sales-sample-list">
            {bulkRows.map(([id, row]) => (
              <div className="sales-sample-row" key={id}>
                <span>
                  {id} · {row.mode === "final" ? (ar ? "رقم نهائي" : "final") : `${record.bulk.pct}%`}
                </span>
                <b>{fmt(row.mode === "final" ? row.final : (Number(row.companyTotal) * (Number(record.bulk.pct) || 0)) / 100)}</b>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      <div className="export-actions">
        <button type="button" className="export-button" onClick={onBack}>
          {ar ? "ارجع للشهر الحالي" : "Back to the current month"}
        </button>
        <button type="button" className="export-button" onClick={onDelete}>
          <Trash2 size={15} />
          {ar ? "احذف الشهر" : "Delete this month"}
        </button>
      </div>

      <p className="sales-footnote">
        {ar
          ? `محفوظ في ${monthLabel(record.month, true)} — الأرقام مش هتتغير لوحدها، أي تعديل بيتعمل على الشهر الحالي.`
          : `Saved for ${monthLabel(record.month, false)} — the numbers do not change by themselves; edits go to the current month.`}
      </p>
    </div>
  );
}
