import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Trash2, Upload, X } from "lucide-react";
import { usePersistentState } from "../utils/usePersistentState.js";
import {
  DEFAULT_SUPERVISOR,
  DISTRIBUTOR_PARSE_VERSION,
  mergeDistributorSheets,
  summarizeDistributorSheets,
} from "../utils/distributorSales.js";
import "../sales.css";

const fmt = (value) =>
  Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });

const pct = (value) => `${(Number(value) || 0).toFixed(1)}%`;

// The five-product summary he builds by hand every time a distributor sheet
// lands: his own rows only, the newest sheet per distributor, plus the orders
// he adds and his share of the bulk. Same numbers, without the by-hand step.
function DistributorSalesPanel({ ar, targets, extrasByProduct, bulkByProduct, onSheetsChange }) {
  const [sheets, setSheets] = usePersistentState("visit-planner-sales-distributor-sheets", []);
  const [supervisorName, setSupervisorName] = usePersistentState(
    "visit-planner-sales-distributor-supervisor",
    DEFAULT_SUPERVISOR
  );
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);

  const live = useMemo(
    () => (sheets || []).filter((sheet) => sheet.version === DISTRIBUTOR_PARSE_VERSION),
    [sheets]
  );
  const staleCount = (sheets || []).length - live.length;

  // The page keeps the extras and bulk panel behind its own "is there data"
  // check; a distributor sheet is data too, so it has to know.
  useEffect(() => {
    if (typeof onSheetsChange === "function") onSheetsChange(live.length > 0);
  }, [live.length, onSheetsChange]);

  const summary = useMemo(
    () => summarizeDistributorSheets(live, targets, extrasByProduct, bulkByProduct),
    [live, targets, extrasByProduct, bulkByProduct]
  );

  const readOne = (file, index, total) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(
        new URL("../workers/distributorWorker.js", import.meta.url),
        { type: "module" }
      );

      worker.onmessage = (event) => {
        const payload = event.data || {};
        worker.terminate();
        if (!payload.ok) {
          reject(new Error(payload.error || "error"));
          return;
        }
        resolve(payload.result);
      };

      worker.onerror = () => {
        worker.terminate();
        reject(new Error("worker"));
      };

      setStatus({ code: "loading", name: file.name, index, of: total });
      file
        .arrayBuffer()
        .then((buffer) =>
          worker.postMessage({ buffer, fileName: file.name, supervisorName }, [buffer])
        )
        .catch(() => {
          worker.terminate();
          reject(new Error("read"));
        });
    });

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const valid = files.filter((file) => /\.(xlsx|xlsm|xls|csv)$/i.test(file.name));
    if (valid.length !== files.length) {
      setStatus({ code: "badType" });
      return;
    }

    setLoading(true);
    const loaded = [];
    try {
      for (let index = 0; index < valid.length; index += 1) {
        const result = await readOne(valid[index], index + 1, valid.length);
        loaded.push(result);
      }
    } catch (error) {
      setLoading(false);
      setStatus({ code: "error", reason: error.message });
      return;
    }
    setLoading(false);

    const { sheets: next, ignored } = mergeDistributorSheets(live, loaded);
    setSheets(next);

    const withoutHim = loaded.filter((sheet) => sheet.rowCount === 0);
    setStatus({
      code: "ok",
      files: loaded.length,
      ignored,
      withoutHim,
      distributors: next.map((sheet) => sheet.distributor),
    });
  };

  const removeSheet = (id) => {
    setSheets((current) => (current || []).filter((sheet) => sheet.id !== id));
  };

  const clearSheets = () => {
    if (
      !window.confirm(
        ar
          ? "تمسح شيتات الموزعين المحفوظة على الجهاز؟ هتحتاج ترفعها تاني."
          : "Delete the saved distributor sheets on this device? You will need to upload them again."
      )
    ) {
      return;
    }
    setSheets([]);
    setStatus(null);
  };

  const statusText = () => {
    if (!status) return "";
    if (status.code === "loading") {
      return ar
        ? `جاري قراءة ${status.name}${status.of ? ` (${status.index} من ${status.of})` : ""}…`
        : `Reading ${status.name}${status.of ? ` (${status.index} of ${status.of})` : ""}…`;
    }
    if (status.code === "badType") {
      return ar
        ? "الملفات لازم تكون Excel (xlsx / xls)."
        : "The files must be Excel (xlsx / xls).";
    }
    if (status.code === "ok") {
      const parts = [
        ar
          ? `تم تحميل ${status.files} ملف — ${status.distributors.length} موزع محفوظ.`
          : `Loaded ${status.files} file(s) — ${status.distributors.length} distributor(s) saved.`,
      ];
      status.ignored?.forEach((item) => {
        parts.push(
          ar
            ? `${item.fileName} أقدم من ${item.kept} فاتساب.`
            : `${item.fileName} is older than ${item.kept}, so it was left out.`
        );
      });
      status.withoutHim?.forEach((sheet) => {
        parts.push(
          ar
            ? `مفيش صفوف باسم "${supervisorName}" في ${sheet.fileName} — شوف الأسماء اللي في الشيت تحت.`
            : `No rows under "${supervisorName}" in ${sheet.fileName}. Check the supervisor names found below.`
        );
      });
      return parts.join(" ");
    }
    if (status.reason === "headers") {
      return ar
        ? "مالقيتش صف العناوين. الشيت لازم يكون فيه Supervisor و Product و Sales."
        : "Could not find the header row. The sheet needs Supervisor, Product and Sales columns.";
    }
    if (status.reason === "rows") {
      return ar
        ? "الشيت مفيهوش صفوف بيانات."
        : "The sheet has no data rows.";
    }
    if (status.reason === "worker") {
      return ar
        ? "تعذر تشغيل قارئ الملف. حدّث الصفحة وحاول تاني."
        : "The file reader could not start. Refresh the page and try again.";
    }
    if (status.reason === "empty") {
      return ar ? "الملف فاضي أو مش مقروء." : "The file is empty or unreadable.";
    }
    return ar ? "تعذر قراءة الملف." : "The file could not be read.";
  };

  const hasSheets = live.length > 0;
  const hasNumbers = hasSheets || summary.total > 0;
  const supervisorSeen = useMemo(() => {
    const seen = new Set();
    live.forEach((sheet) => (sheet.supervisorsSeen || []).forEach((name) => seen.add(name)));
    return [...seen].slice(0, 8);
  }, [live]);

  return (
    <div className="panel sales-distributor">
      <div className="panel-heading">
        <h3>{ar ? "تجميعة شيتات الموزعين" : "Distributor sheets summary"}</h3>
        <span className="status">
          {hasSheets
            ? [...new Set(live.map((sheet) => sheet.snapshotLabel).filter(Boolean))].join(" · ") ||
              (ar ? "شيتات محفوظة" : "Saved sheets")
            : ar
              ? "مفيش شيتات"
              : "No sheets"}
        </span>
      </div>

      <p className="sales-footnote">
        {ar
          ? "ارفع شيت الموزع زي ما هو. البرنامج بياخد صفوفك انت بس (عمود Supervisor)، وبيجمع عمود Sales زي ما هو من غير ما يطبّق النسبة تاني، وبيحتفظ بآخر شيت لكل موزع. الأوردر الخارجي والبلك من قسم «إضافي» تحت بيتحسبوا هنا على طول."
          : "Upload the distributor sheet as it is. The page keeps only your rows (Supervisor column), adds the raw Sales column without applying the Percent again, and keeps the newest sheet per distributor. Extra orders and the bulk share from the Extras section below are added here automatically."}
      </p>

      <input
        ref={fileRef}
        type="file"
        multiple
        accept=".xlsx,.xls,.xlsm,.csv"
        style={{ display: "none" }}
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          handleFiles(files);
        }}
      />

      {!hasSheets ? (
        <button
          type="button"
          className="sales-dropzone"
          onClick={() => fileRef.current?.click()}
          disabled={loading}
        >
          <span className="empty-file-icon">
            <FileSpreadsheet size={26} />
          </span>
          <strong>{ar ? "اختار شيت الموزع" : "Choose the distributor sheet"}</strong>
          <span>
            {ar
              ? "xlsx أو xls — تقدر تختار شيت فارما وابن سينا مع بعض."
              : "xlsx or xls — you can pick Pharma Overseas and Ibn Sina together."}
          </span>
        </button>
      ) : null}

      {status ? (
        <div
          className={`notice-message ${
            status.code === "error" || status.code === "badType" ? "error" : ""
          }`}
        >
          <span>{statusText()}</span>
          {loading ? <span className="loading-spinner" aria-hidden="true" /> : null}
        </div>
      ) : null}

      {staleCount > 0 ? (
        <p className="sales-footnote sales-fallback-note">
          {ar
            ? "في شيتات محفوظة اتقرت بنسخة قديمة من البرنامج واتشالت. ارفعها تاني."
            : "Saved sheets were read by an older version of the page, so they are left out. Upload them again."}
        </p>
      ) : null}

      {hasSheets ? (
        <div className="sales-file-list">
          {live.map((sheet) => (
            <div className="sales-file-row" key={sheet.id}>
              <span className="sales-file-icon">
                <FileSpreadsheet size={16} />
              </span>
              <div className="sales-file-info">
                <strong>{sheet.distributor}</strong>
                <small>
                  {sheet.fileName}
                  {sheet.snapshotLabel ? ` · ${sheet.snapshotLabel}` : ""} ·{" "}
                  {ar
                    ? `${fmt(sheet.rowCount)} صف باسمك`
                    : `${fmt(sheet.rowCount)} rows under your name`}{" "}
                  · {ar ? "إجمالي الشيت" : "Sheet total"} {fmt(sheet.total)}
                  {sheet.branches?.length ? ` · ${sheet.branches.join(" · ")}` : ""}
                </small>
              </div>
              <button
                type="button"
                className="sales-file-remove"
                onClick={() => removeSheet(sheet.id)}
                aria-label={ar ? "شيل الشيت" : "Remove sheet"}
              >
                <X size={15} />
              </button>
            </div>
          ))}

          <div className="export-actions">
            <button
              type="button"
              className="export-button"
              onClick={() => fileRef.current?.click()}
              disabled={loading}
            >
              <Upload size={15} />
              {ar ? "حدّث الشيتات" : "Update sheets"}
            </button>
            <button type="button" className="export-button" onClick={clearSheets}>
              <Trash2 size={15} />
              {ar ? "مسح الشيتات" : "Clear sheets"}
            </button>
          </div>
        </div>
      ) : null}

      {hasNumbers ? (
        <>
          <div className="sales-final-lines">
            {summary.rows.map((row) => (
              <div className="sales-final-line" key={row.id}>
                <span className="sales-final-name">
                  {row.label}
                  <small className="sales-final-break">
                    {live
                      .map((sheet, index) =>
                        row.perSheet[index]
                          ? `${sheet.distributor} ${fmt(row.perSheet[index])}`
                          : null
                      )
                      .filter(Boolean)
                      .join(" · ") || (ar ? "من الشيتات" : "from the sheets")}
                    {row.extra ? ` · ${ar ? "إضافي" : "extras"} +${fmt(row.extra)}` : ""}
                    {row.bulkValue ? ` · ${ar ? "بلك" : "bulk"} ${fmt(row.bulkValue)}` : ""}
                  </small>
                </span>
                <strong className="sales-final-qty">{fmt(row.total)}</strong>
                <span className="sales-final-pct">{row.target ? pct(row.pct) : ""}</span>
              </div>
            ))}
          </div>
          <div className="sales-final-line sales-final-total">
            <span className="sales-final-name">
              {ar ? "الإجمالي" : "Total"}
              <small className="sales-final-break">
                {ar ? "شيتات" : "sheets"} {fmt(summary.filesTotal)}
                {summary.extraTotal ? ` · ${ar ? "إضافي" : "extras"} +${fmt(summary.extraTotal)}` : ""}
                {summary.bulkTotal ? ` · ${ar ? "بلك" : "bulk"} ${fmt(summary.bulkTotal)}` : ""}
              </small>
            </span>
            <strong className="sales-final-qty">{fmt(summary.total)}</strong>
            <span className="sales-final-pct">{summary.pct ? pct(summary.pct) : ""}</span>
          </div>
        </>
      ) : null}

      {summary.unmatched.length ? (
        <details className="sales-unmatched">
          <summary>
            {ar
              ? `منتجات تانية في الشيتات مش ضمن الخمسة (${summary.unmatched.length})`
              : `Other products in the sheets, outside the five (${summary.unmatched.length})`}
          </summary>
          <div className="sales-sample-list">
            {summary.unmatched.slice(0, 12).map((item) => (
              <div className="sales-sample-row" key={item.name}>
                <span>{item.name}</span>
                <b>{fmt(item.qty)}</b>
              </div>
            ))}
          </div>
          <p className="sales-footnote">
            {ar
              ? "لو فيه منتج من منتجاتك ظاهر هنا، عدّل كلمات المطابقة في جدول الأهداف تحت."
              : "If one of your products shows up here, adjust its match words in the targets table below."}
          </p>
        </details>
      ) : null}

      {supervisorSeen.length ? (
        <details className="sales-unmatched">
          <summary>
            {ar
              ? `أسماء المشرفين اللي في الشيت (${supervisorSeen.length})`
              : `Supervisor names found in the sheets (${supervisorSeen.length})`}
          </summary>
          <div className="sales-chip-row">
            {supervisorSeen.map((name) => (
              <span className="sales-chip sales-chip-static" key={name}>
                {name}
              </span>
            ))}
          </div>
          <p className="sales-footnote">
            {ar
              ? "لو اسمك مكتوب بشكل تاني، اكتبه هنا بالظبط زي الشيت وهيتقرا من المرة الجاية."
              : "If your name is written differently, type it here exactly as the sheet writes it and the next upload will read it."}
          </p>
        </details>
      ) : null}

      <div className="sales-distributor-tools">
        <label className="sales-label" htmlFor="distributor-supervisor">
          {ar ? "اسمك في عمود Supervisor" : "Your name in the Supervisor column"}
        </label>
        <input
          id="distributor-supervisor"
          className="sales-input"
          type="text"
          value={supervisorName}
          onChange={(event) => setSupervisorName(event.target.value)}
        />
      </div>

      <p className="sales-footnote">
        {ar
          ? "الشيتات بتتقرا جوه المتصفح على جهازك، وبتتحفظ على الجهاز بس. مفيش رفع لأي سيرفر."
          : "Sheets are read inside your browser and saved on your device only. Nothing is uploaded to a server."}
      </p>
    </div>
  );
}

export default DistributorSalesPanel;
