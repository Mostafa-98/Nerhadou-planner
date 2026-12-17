import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Layers,
  MapPinned,
  Plus,
  Printer,
  Target,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import { usePersistentState } from "../utils/usePersistentState";
import {
  DEFAULT_AREAS,
  PARSE_VERSION,
  DEFAULT_TARGETS,
  buildRows,
  cellValue,
  matchesKeywords,
  resolveAreaName,
} from "../utils/salesAnalytics";
import { exportSalesToExcel, printSalesToPdf } from "../utils/salesExporter";
import DistributorSalesPanel from "../components/DistributorSalesPanel";
import { SalesMonthsBar, SalesMonthView } from "../components/SalesMonths";
import {
  EMPTY_ARCHIVE,
  archiveOf,
  buildMonthRecord,
  monthLabel,
  suggestedMonthKey,
} from "../utils/salesArchive";
import "../sales.css";

// Bumped on every deploy of this page: the label on screen is how we tell
// which build a device is actually running.
const BUILD_TAG = "2026-12-17.2";

const fmt = (value) =>
  Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });

const pct = (value) => `${(Number(value) || 0).toFixed(1)}%`;

const FORMAT_LABEL = {
  client: { ar: "Sales By Client", en: "Sales By Client" },
  ledger: { ar: "دفتر الفواتير", en: "Invoice ledger" },
};

function Sales() {
  const { language } = useI18n();
  const ar = language === "ar";

  const [sources, setSources] = usePersistentState("visit-planner-sales-sources", []);
  const [areas, setAreas] = usePersistentState("visit-planner-sales-areas", DEFAULT_AREAS);
  const [selection, setSelection] = usePersistentState("visit-planner-sales-selection", DEFAULT_AREAS);
  const [basis, setBasis] = usePersistentState("visit-planner-sales-basis", "total");
  const [targets, setTargets] = usePersistentState("visit-planner-sales-targets", DEFAULT_TARGETS);
  // A target row saved before the match words existed (or one he never
  // filled) matches nothing and would show a zero for every product. Fill the
  // gaps from the built-in row of the same product; edits still go to his own
  // saved list.
  const effectiveTargets = useMemo(
    () =>
      (targets || []).map((row) => {
        const base = DEFAULT_TARGETS.find((item) => item.id === row.id);
        if (!base) return row;
        return {
          ...base,
          ...row,
          label: row.label || base.label,
          match: row.match || base.match,
          target: row.target === "" || row.target === undefined ? base.target : row.target,
          price: Number(row.price) || base.price,
        };
      }),
    [targets]
  );
  // Manual additions: order lines he types in, and a bulk share per product.
  const [extras, setExtras] = usePersistentState("visit-planner-sales-extras", []);
  const [bulk, setBulk] = usePersistentState("visit-planner-sales-bulk", {
    pct: 1.73,
    rows: {},
  });

  const [query, setQuery] = useState("");
  const [sortMode, setSortMode] = useState("total");
  // His own five products are the page's default view; the full item list stays
  // one click away for the times he needs it.
  const [onlyMine, setOnlyMine] = usePersistentState("visit-planner-sales-only-mine", true);
  const [showAreas, setShowAreas] = useState(false);
  const [openLists, setOpenLists] = useState({});
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  // The distributor sheets are their own source, so the extras and bulk panel
  // has to appear for them too: his external order is entered there.
  const [distributorHasSheets, setDistributorHasSheets] = useState(false);
  // A month he closed, kept on his data, and the month he is reading now
  // ("" = the working copy on this page).
  const [archive, setArchive] = usePersistentState("visit-planner-sales-archive", EMPTY_ARCHIVE);
  const [openMonth, setOpenMonth] = useState("");
  const [distributorSnapshot, setDistributorSnapshot] = useState({ sheets: [], summary: null });
  const fileRef = useRef(null);

  // A seven-territory matrix does not fit a phone, so narrow screens get the
  // same numbers as stacked cards instead of a table that scrolls sideways.
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches
  );

  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const onChange = (event) => setNarrow(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // Each source keeps its own area names: English territory codes for the
  // client report, districts for the ledger (villages folded in).
  // Sources are stored parsed, not as the original file, so one saved by an
  // older reader cannot be repaired in place: it is ignored and the page asks
  // for a re-upload.
  const staleSources = useMemo(
    () => (sources || []).filter((source) => source.version !== PARSE_VERSION),
    [sources]
  );
  const liveSources = useMemo(
    () => (sources || []).filter((source) => source.version === PARSE_VERSION),
    [sources]
  );

  const prepared = useMemo(
    () =>
      liveSources.map((source) => {
        const areaNameOf = (index) =>
          resolveAreaName(source.areas[index], source.format, areas);
        const names = new Set();
        source.areas.forEach((_, index) => names.add(areaNameOf(index)));
        const options = [...names].sort((a, b) => a.localeCompare(b));
        return { ...source, areaNameOf, areaOptions: options };
      }),
    [liveSources, areas]
  );

  // An area list saved from an earlier file can match nothing in a new one.
  // Rather than showing an empty page, fall back to his own saved areas (and
  // to the file's own areas only if even those miss) and say so, so the list
  // can be re-picked. A list he cleared on purpose stays cleared.
  const { chosenAreas, areaFallback } = useMemo(() => {
    const map = {};
    const fallback = {};
    prepared.forEach((source) => {
      const stored = selection?.[source.format];
      const chosen = (stored || []).filter((name) => source.areaOptions.includes(name));
      const stale = Array.isArray(stored) && stored.length > 0 && chosen.length === 0;
      if (!stale) {
        map[source.format] = chosen;
        return;
      }
      const saved = (areas?.[source.format] || []).filter((name) =>
        source.areaOptions.includes(name)
      );
      map[source.format] = saved.length ? saved : source.areaOptions;
      fallback[source.format] = true;
    });
    return { chosenAreas: map, areaFallback: fallback };
  }, [prepared, selection, areas]);

  const rowsBySource = useMemo(() => {
    const map = {};
    prepared.forEach((source) => {
      map[source.id] = buildRows(source, chosenAreas[source.format] || [], basis, source.areaNameOf);
    });
    return map;
  }, [prepared, chosenAreas, basis]);

  const mineMatchers = useMemo(
    () => (effectiveTargets || []).map((target) => target.match).filter(Boolean),
    [effectiveTargets]
  );

  const isMine = useCallback(
    (name) => mineMatchers.some((words) => matchesKeywords(name, words)),
    [mineMatchers]
  );

  const visibleBySource = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const map = {};
    Object.entries(rowsBySource).forEach(([id, rows]) => {
      const scoped = onlyMine ? rows.filter((row) => isMine(row.name)) : rows;
      const filtered = needle
        ? scoped.filter((row) => row.name.toLowerCase().includes(needle))
        : scoped;
      map[id] = sortMode === "name"
        ? [...filtered].sort((a, b) => a.name.localeCompare(b.name))
        : filtered;
    });
    return map;
  }, [rowsBySource, query, sortMode, onlyMine, isMine]);

  const extrasByProduct = useMemo(() => {
    const map = {};
    (extras || []).forEach((line) => {
      const qty = Number(line.qty) || 0;
      map[line.productId] = (map[line.productId] || 0) + qty;
    });
    return map;
  }, [extras]);

  const bulkByProduct = useMemo(() => {
    const map = {};
    const rate = Number(bulk?.pct);
    const share = Number.isFinite(rate) ? rate : 1.73;
    Object.entries(bulk?.rows || {}).forEach(([id, row]) => {
      if (!row) return;
      const value =
        row.mode === "final"
          ? Number(row.final) || 0
          : ((Number(row.companyTotal) || 0) * share) / 100;
      if (value) map[id] = value;
    });
    return map;
  }, [bulk]);

  const extrasByArea = useMemo(() => {
    const map = new Map();
    (extras || []).forEach((line) => {
      const qty = Number(line.qty) || 0;
      if (!qty) return;
      const key = String(line.area || "").trim() || (ar ? "بدون منطقة" : "No area");
      map.set(key, (map.get(key) || 0) + qty);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [extras, ar]);

  const summary = useMemo(
    () =>
      (effectiveTargets || []).map((target) => {
        const perSource = prepared.map((source) =>
          (rowsBySource[source.id] || [])
            .filter((row) => matchesKeywords(row.name, target.match))
            .reduce((sum, row) => sum + row.value, 0)
        );
        const boxes = perSource.reduce((sum, value) => sum + value, 0);
        const extra = extrasByProduct[target.id] || 0;
        const bulkValue = bulkByProduct[target.id] || 0;
        // Bulk is his share of the company's bulk shipments, a separate pool
        // from what the two files report for his areas, so it adds to them the
        // same way the extra orders do.
        const typed = boxes + extra;
        const total = typed + bulkValue;
        const goal = Number(target.target) || 0;
        return {
          ...target,
          target: goal,
          price: Number(target.price) || 0,
          perSource,
          boxes,
          extra,
          bulkValue,
          typed,
          total,
          pct: goal > 0 ? (total / goal) * 100 : 0,
        };
      }),
    [effectiveTargets, prepared, rowsBySource, extrasByProduct, bulkByProduct]
  );

  const totals = useMemo(() => {
    const weightedBoxes = summary.reduce((sum, row) => sum + row.total * row.price, 0);
    const weightedTargets = summary.reduce((sum, row) => sum + row.target * row.price, 0);
    const boxes = summary.reduce((sum, row) => sum + row.total, 0);
    const goals = summary.reduce((sum, row) => sum + row.target, 0);
    return {
      weighted: weightedTargets > 0 ? (weightedBoxes / weightedTargets) * 100 : 0,
      count: goals > 0 ? (boxes / goals) * 100 : 0,
    };
  }, [summary]);

  const grandTotal = useMemo(
    () =>
      Object.values(visibleBySource).reduce(
        (sum, rows) => sum + rows.reduce((inner, row) => inner + row.value, 0),
        0
      ),
    [visibleBySource]
  );

  const months = useMemo(() => {
    const set = new Set();
    prepared.forEach((source) => source.months.forEach((month) => set.add(month)));
    return [...set].sort();
  }, [prepared]);

  const statusText = () => {
    if (!status) return "";
    if (status.code === "loading") {
      return ar
        ? `جاري قراءة ${status.name}${status.of ? ` (${status.index} من ${status.of})` : ""}… الملفات الكبيرة بتاخد شوية ثواني.`
        : `Reading ${status.name}${status.of ? ` (${status.index} of ${status.of})` : ""}… big files take a few seconds.`;
    }
    if (status.code === "ok") {
      return ar
        ? `تم تحميل ${status.files} ملف — ${status.rows} صف في ${status.sources} مصدر.`
        : `Loaded ${status.files} file(s) — ${status.rows} rows across ${status.sources} source(s).`;
    }
    if (status.code === "badType") {
      return ar
        ? "الملفات لازم تكون Excel (xlsx / xls) أو CSV."
        : "The files must be Excel (xlsx / xls) or CSV.";
    }
    if (status.code === "stale") {
      return ar
        ? "الملفات المحفوظة اتقرت بنسخة قديمة من البرنامج، فاتشالت. ارفعها تاني مرة واحدة وهتتقرا بالطريقة الجديدة."
        : "Saved files were read by an older version of the page, so they were cleared. Upload them once more and they will be read the new way.";
    }
    if (status.code === "worker") {
      return ar
        ? "تعذر تشغيل قارئ الملف. حدّث الصفحة وحاول تاني."
        : "The file reader could not start. Refresh the page and try again.";
    }
    if (status.reason === "empty") {
      return ar ? "الملف فاضي أو مش مقروء." : "The file is empty or unreadable.";
    }
    if (status.reason === "headers") {
      return ar
        ? "مالقيتش صف العناوين. لازم يكون فيه Item Name + Territory Name، أو Mat. Desc. + Sal. Dist. Desc."
        : "Could not find the header row. The sheet needs Item Name + Territory Name, or Mat. Desc. + Sal. Dist. Desc.";
    }
    if (status.reason === "rows") {
      return ar
        ? "الصفوف كلها فاضية — مفيش أي صنف بالكمية."
        : "Every row was empty, so there is no item data.";
    }
    return ar ? "تعذر قراءة الملف." : "The file could not be read.";
  };

  const readOne = (file, index, total) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(
        new URL("../workers/salesWorker.js", import.meta.url),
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
        .then((buffer) => worker.postMessage({ buffer, fileName: file.name }, [buffer]))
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
        // One at a time: two 90k-row sheets parsed together is a lot of
        // memory on a phone.
        const result = await readOne(valid[index], index + 1, valid.length);
        loaded.push(result);
      }
    } catch (error) {
      setLoading(false);
      setStatus({ code: "error", reason: error.message });
      return;
    }

    setLoading(false);

    // A re-uploaded file replaces its earlier copy instead of doubling it, and
    // anything saved by an older reader is dropped.
    const nextSources = [
      ...(sources || []).filter(
        (source) =>
          source.version === PARSE_VERSION &&
          !loaded.some((next) => next.fileName === source.fileName)
      ),
      ...loaded,
    ];
    setSources(nextSources);

    // His saved areas apply straight away, so nothing has to be picked by hand.
    setSelection((current) => {
      const next = { ...(current || {}) };
      loaded.forEach((source) => {
        const configured = areas?.[source.format] || [];
        const names = new Set();
        source.areas.forEach((raw) => names.add(resolveAreaName(raw, source.format, areas)));
        const present = [...names];
        const matched = configured.filter((name) => present.includes(name));
        next[source.format] = matched.length ? matched : present;
      });
      return next;
    });

    const rows = loaded.reduce((sum, source) => sum + source.rowCount, 0);
    setStatus({
      code: "ok",
      files: loaded.length,
      rows: rows.toLocaleString("en-US"),
      sources: nextSources.length,
    });
  };

  const toggleArea = (format, name) => {
    setSelection((current) => {
      const list = current?.[format] || [];
      const next = list.includes(name)
        ? list.filter((item) => item !== name)
        : [...list, name];
      return { ...(current || {}), [format]: next };
    });
  };

  const selectAllAreas = (format, options) => {
    setSelection((current) => ({ ...(current || {}), [format]: options }));
  };

  const resetAreas = (format, options) => {
    const configured = areas?.[format] || [];
    const matched = configured.filter((name) => options.includes(name));
    setSelection((current) => ({
      ...(current || {}),
      [format]: matched.length ? matched : options,
    }));
  };

  const updateTarget = (id, field, value) => {
    setTargets((current) =>
      (current || []).map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const updateAreaList = (format, text) => {
    const list = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    setAreas((current) => ({ ...(current || {}), [format]: list }));
  };

  const addExtra = () => {
    setExtras((current) => [
      ...(current || []),
      {
        id: `extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: effectiveTargets?.[0]?.id || "",
        qty: "",
        area: "",
        note: "",
      },
    ]);
  };

  const updateExtra = (id, field, value) => {
    setExtras((current) =>
      (current || []).map((line) => (line.id === id ? { ...line, [field]: value } : line))
    );
  };

  const removeExtra = (id) => {
    setExtras((current) => (current || []).filter((line) => line.id !== id));
  };

  const updateBulkPct = (value) => {
    setBulk((current) => ({ ...(current || {}), pct: value }));
  };

  const updateBulkRow = (id, patch) => {
    setBulk((current) => ({
      ...(current || { pct: 1.73 }),
      rows: {
        ...(current?.rows || {}),
        [id]: {
          mode: "share",
          companyTotal: "",
          final: "",
          ...((current?.rows || {})[id] || {}),
          ...patch,
        },
      },
    }));
  };

  const removeSource = (id) => {
    setSources((current) => (current || []).filter((source) => source.id !== id));
  };

  const clearAll = () => {
    if (
      !window.confirm(
        ar
          ? "تمسح كل ملفات البيع المحفوظة على الجهاز؟ هتحتاج ترفعها تاني."
          : "Delete every saved sales file on this device? You will need to upload them again."
      )
    ) {
      return;
    }
    setSources([]);
    setStatus(null);
    setQuery("");
  };

  const exportPayload = {
    language,
    basis,
    month: months.join(", "),
    summary,
    totals,
    sources: prepared.map((source) => ({
      name: source.fileName,
      format: source.format,
      areas: chosenAreas[source.format] || [],
      rows: visibleBySource[source.id] || [],
    })),
    extras: (extras || []).map((line) => ({
      product: (effectiveTargets || []).find((row) => row.id === line.productId)?.label || "",
      qty: Number(line.qty) || 0,
      area: line.area || "",
      note: line.note || "",
    })),
    bulkPct: Number(bulk?.pct) || 1.73,
  };

  const hasData = prepared.length > 0;

  const archiveData = archiveOf(archive);
  const openRecord = openMonth ? archiveData.months[openMonth] : null;

  // The five lines the page is showing right now: the distributor card when
  // sheets are loaded, the older files otherwise. A closed month stores these
  // as they stand, so opening it later shows the same numbers.
  const currentProducts = useMemo(() => {
    const cardSummary = distributorSnapshot.summary;
    if (distributorSnapshot.sheets?.length && cardSummary) {
      return cardSummary.rows.map((row) => ({
        id: row.id,
        label: row.label,
        files: row.files,
        extra: row.extra,
        bulk: row.bulkValue,
        total: row.total,
      }));
    }
    return summary.map((row) => ({
      id: row.id,
      label: String(row.label || "").replace(/\s*\d.*$/, "").trim() || row.label,
      files: row.boxes,
      extra: row.extra,
      bulk: row.bulkValue,
      total: row.total,
    }));
  }, [distributorSnapshot, summary]);

  const canCloseMonth =
    (distributorSnapshot.sheets?.length || 0) > 0 || hasData;

  const saveMonth = (month, note) => {
    const record = buildMonthRecord({
      month,
      products: currentProducts,
      distributors: (distributorSnapshot.sheets || []).map((sheet) => ({
        name: sheet.distributor,
        fileName: sheet.fileName,
        snapshotLabel: sheet.snapshotLabel,
        rows: sheet.rowCount,
        total: sheet.total,
        products: sheet.products,
      })),
      extras,
      bulk,
      source: distributorSnapshot.sheets?.length ? "distributor" : "files",
      note,
      ar,
    });
    setArchive((current) => {
      const base = archiveOf(current);
      return { ...base, months: { ...base.months, [month]: record } };
    });
  };

  const deleteMonth = (month) => {
    const label = monthLabel(month, ar);
    if (
      !window.confirm(
        ar
          ? `تحذف ${label} من الشهور المحفوظة؟ الأرقام اللي على الصفحة مش هتتأثر.`
          : `Delete ${label} from the saved months? The numbers on the page are not affected.`
      )
    ) {
      return;
    }
    setArchive((current) => {
      const base = archiveOf(current);
      const months = { ...base.months };
      delete months[month];
      return { ...base, months };
    });
    setOpenMonth("");
  };

  return (
    <div className="functional-page">
      <div className="welcome-section">
        <div>
          <h1>{ar ? "البيع" : "Sales"}</h1>
          <p className="sales-build">
            {ar ? "نسخة" : "build"} {BUILD_TAG}
          </p>
          <p>
            {ar
              ? "ارفع شيت الموزع فوق في «تجميعة شيتات الموزعين» وتطلعلك تجميعة منتجاتك على طول، أو ارفع شيتات البيع (Sales By Client ودفتر الفواتير) والبرنامج يحسب البيع على مناطقك."
              : "Upload the distributor sheet above in the distributor summary and your five-product total comes out at once, or upload the sales sheets (Sales By Client and the invoice ledger) to total them over your own areas."}
          </p>
        </div>
        {hasData ? (
          <div className="export-actions">
            <button
              type="button"
              className="export-button"
              onClick={() => exportSalesToExcel(exportPayload)}
            >
              <Download size={15} />
              {ar ? "تصدير Excel" : "Export Excel"}
            </button>
            <button
              type="button"
              className="export-button"
              onClick={() => printSalesToPdf(exportPayload)}
            >
              <Printer size={15} />
              {ar ? "طباعة / PDF" : "Print / PDF"}
            </button>
          </div>
        ) : null}
      </div>

      <SalesMonthsBar
        ar={ar}
        archive={archiveData}
        openMonth={openMonth}
        setOpenMonth={setOpenMonth}
        suggestedMonth={suggestedMonthKey(distributorSnapshot.sheets)}
        canSave={canCloseMonth}
        onSave={saveMonth}
      />

      {openRecord ? (
        <SalesMonthView
          ar={ar}
          record={openRecord}
          onBack={() => setOpenMonth("")}
          onDelete={() => deleteMonth(openMonth)}
        />
      ) : (
        <>
      <DistributorSalesPanel
        ar={ar}
        targets={effectiveTargets}
        extrasByProduct={extrasByProduct}
        bulkByProduct={bulkByProduct}
        onSheetsChange={setDistributorHasSheets}
        onSnapshot={setDistributorSnapshot}
      />

      {staleSources.length ? (
        <div className="notice-message">
          <span>
            {ar
              ? "الملفات المحفوظة على الجهاز اتقرت بنسخة قديمة من البرنامج، فاتشالت من الحساب. ارفعها تاني مرة واحدة وهتتقرا بالطريقة الجديدة."
              : "Files saved on this device were read by an older version of the page, so they are left out. Upload them once more and they will be read the new way."}
          </span>
        </div>
      ) : null}

      {status ? (
        <div className={`notice-message ${status.code === "error" || status.code === "badType" ? "error" : ""}`}>
          <span>{statusText()}</span>
          {loading ? <span className="loading-spinner" aria-hidden="true" /> : null}
        </div>
      ) : null}

      <div className="panel">
        <div className="panel-heading">
          <h3>{ar ? "ملفات البيع" : "Sales files"}</h3>
          {months.length ? <span className="status">{months.join(" · ")}</span> : null}
        </div>

        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".xlsx,.xls,.xlsm,.csv"
          style={{ display: "none" }}
          onChange={(event) => {
            // Read the FileList into an array first: resetting the input's value
            // clears the live FileList, which would leave nothing to parse.
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            handleFiles(files);
          }}
        />

        {!hasData ? (
          <button
            type="button"
            className="sales-dropzone"
            onClick={() => fileRef.current?.click()}
            disabled={loading}
          >
            <span className="empty-file-icon">
              <FileSpreadsheet size={26} />
            </span>
            <strong>{ar ? "اختار شيتات البيع" : "Choose your sales sheets"}</strong>
            <span>
              {ar
                ? "xlsx أو xls — تقدر تختار الملفين مع بعض. العناوين بتتقرا بالاسم، والشكل بيتعرف لوحده."
                : "xlsx or xls — you can pick both files at once. Columns are matched by name and the format is detected."}
            </span>
          </button>
        ) : (
          <>
            <div className="sales-file-list">
              {prepared.map((source) => (
                <div className="sales-file-row" key={source.id}>
                  <span className="sales-file-icon">
                    <FileSpreadsheet size={16} />
                  </span>
                  <div className="sales-file-info">
                    <strong>{source.fileName}</strong>
                    <small>
                      {FORMAT_LABEL[source.format]?.[ar ? "ar" : "en"] || source.format} ·{" "}
                      {ar
                        ? `${source.rowCount.toLocaleString("en-US")} صف`
                        : `${source.rowCount.toLocaleString("en-US")} rows`}{" "}
                      · {source.months.join(" · ")}
                      {source.bonus ? ` · B.Qty ${fmt(source.bonus)}` : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="sales-file-remove"
                    onClick={() => removeSource(source.id)}
                    aria-label={ar ? "شيل الملف" : "Remove file"}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>

            <div className="export-actions">
              <button
                type="button"
                className="export-button"
                onClick={() => fileRef.current?.click()}
                disabled={loading}
              >
                <Upload size={15} />
                {ar ? "أضف ملف تاني" : "Add another file"}
              </button>
              <button type="button" className="export-button" onClick={clearAll}>
                <X size={15} />
                {ar ? "مسح الكل" : "Clear all"}
              </button>
            </div>
          </>
        )}

        <p className="sales-footnote">
          {ar
            ? "الملفات بتتقرا جوه المتصفح على جهازك. مفيش رفع لأي سيرفر، ومفيش أي تتبع."
            : "Files are read inside your browser, on your device. Nothing is uploaded to a server, and nothing is tracked."}
        </p>
      </div>

      {hasData ? (
        <>
          <div className="doctor-stats-grid">
            <div className="doctor-stat-card">
              <div className="stat-icon blue">
                <BarChart3 size={22} />
              </div>
              <div>
                <span>{ar ? "علب من الملفات" : "Boxes from files"}</span>
                <strong>{fmt(grandTotal)}</strong>
              </div>
            </div>
            <div className="doctor-stat-card">
              <div className="stat-icon green">
                <Layers size={22} />
              </div>
              <div>
                <span>{ar ? "ملفات محمّلة" : "Files loaded"}</span>
                <strong>{prepared.length}</strong>
              </div>
            </div>
            <div className="doctor-stat-card">
              <div className="stat-icon orange">
                <MapPinned size={22} />
              </div>
              <div>
                <span>{ar ? "المناطق المفعّلة" : "Areas applied"}</span>
                <strong>
                  {prepared.reduce(
                    (sum, source) => sum + (selection?.[source.format] || []).length,
                    0
                  )}
                </strong>
              </div>
            </div>
            <div className="doctor-stat-card">
              <div className="stat-icon purple">
                <Target size={22} />
              </div>
              <div>
                <span>{ar ? "النسبة الموزونة" : "Weighted %"}</span>
                <strong>{pct(totals.weighted)}</strong>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-heading">
              <h3>{ar ? "الأهداف والملخص" : "Targets and summary"}</h3>
              <span className="status">
                {ar ? "موزون" : "Weighted"} {pct(totals.weighted)} · {ar ? "بالعدد" : "Count"}{" "}
                {pct(totals.count)}
              </span>
            </div>

            <p className="sales-footnote">
              {ar
                ? "كل ملف لوحده وجنبه الإجمالي. الأرقام على المناطق المفعّلة وأساس الحساب الحالي."
                : "Each file on its own next to the combined figure. Numbers use the applied areas and the current basis."}
            </p>

            <div className="sales-table-scroll">
              <table className="sales-targets">
                <thead>
                  <tr>
                    <th>{ar ? "المنتج" : "Product"}</th>
                    {prepared.map((source) => (
                      <th key={source.id} className="sales-file-col" title={source.fileName}>
                        {source.fileName}
                      </th>
                    ))}
                    <th>{ar ? "الملفات" : "Files"}</th>
                    <th>{ar ? "إضافي" : "Extras"}</th>
                    <th>{ar ? "الإجمالي" : "Total"}</th>
                    <th>{ar ? "التارجت" : "Target"}</th>
                    <th>{ar ? "النسبة" : "%"}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.label}</strong>
                        <input
                          className="sales-input sales-input-sm sales-match-input"
                          value={row.match}
                          onChange={(event) => updateTarget(row.id, "match", event.target.value)}
                          aria-label={ar ? "كلمة المطابقة" : "Match words"}
                        />
                      </td>
                      {row.perSource.map((value, index) => (
                        <td key={prepared[index].id}>{fmt(value)}</td>
                      ))}
                      <td>{fmt(row.boxes)}</td>
                      <td className={row.extra ? "sales-extra-cell" : "sales-muted-cell"}>
                        {row.extra ? `+${fmt(row.extra)}` : "—"}
                      </td>
                      <td className="sales-combined-cell">
                        <strong>{fmt(row.total)}</strong>
                      </td>
                      <td>
                        <input
                          className="sales-input sales-input-sm"
                          type="number"
                          min="0"
                          value={row.target}
                          onChange={(event) =>
                            updateTarget(
                              row.id,
                              "target",
                              event.target.value === "" ? "" : Number(event.target.value)
                            )
                          }
                        />
                      </td>
                      <td>
                        <span
                          className={`sales-pct ${row.pct >= 100 ? "good" : row.pct >= 70 ? "mid" : "low"}`}
                        >
                          {pct(row.pct)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>{ar ? "الإجمالي" : "Total"}</th>
                    {prepared.map((source, index) => (
                      <td key={source.id}>
                        {fmt(summary.reduce((sum, row) => sum + row.perSource[index], 0))}
                      </td>
                    ))}
                    <td>{fmt(summary.reduce((sum, row) => sum + row.boxes, 0))}</td>
                    <td className="sales-extra-cell">
                      {summary.reduce((sum, row) => sum + row.extra, 0)
                        ? `+${fmt(summary.reduce((sum, row) => sum + row.extra, 0))}`
                        : "—"}
                    </td>
                    <td className="sales-combined-cell">
                      {fmt(summary.reduce((sum, row) => sum + row.total, 0))}
                    </td>
                    <td>{fmt(summary.reduce((sum, row) => sum + row.target, 0))}</td>
                    <td>{pct(totals.count)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-heading">
              <h3>{ar ? "الفلتر والمناطق" : "Filters and areas"}</h3>
              <button
                type="button"
                className="sales-chip"
                onClick={() => setShowAreas((current) => !current)}
              >
                {showAreas ? (ar ? "إخفاء المناطق" : "Hide areas") : ar ? "تعديل المناطق" : "Edit areas"}
              </button>
            </div>

            <div className="sales-filter-grid">
              <div>
                <label className="sales-label">{ar ? "الصنف" : "Product"}</label>
                <input
                  className="sales-input"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={ar ? "اكتب اسم الصنف…" : "Type an item name…"}
                />
                <div className="sales-chip-row" style={{ marginTop: 8 }}>
                  {effectiveTargets.map((chip) => {
                    const first = String(chip.match || "").split(",")[0].trim();
                    const active = query.trim().toLowerCase() === first.toLowerCase();
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        className={`sales-chip ${active ? "active" : ""}`}
                        onClick={() => setQuery(active ? "" : first)}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <label className="sales-label" style={{ marginTop: 14 }}>
                  {ar ? "أساس الحساب" : "Quantity basis"}
                </label>
                <div className="sales-chip-row">
                  <button
                    type="button"
                    className={`sales-chip ${basis === "total" ? "active" : ""}`}
                    onClick={() => setBasis("total")}
                  >
                    {ar ? "الكمية الإجمالية" : "Total quantity"}
                  </button>
                  <button
                    type="button"
                    className={`sales-chip ${basis === "quantity" ? "active" : ""}`}
                    onClick={() => setBasis("quantity")}
                  >
                    {ar ? "الكمية فقط" : "Quantity only"}
                  </button>
                </div>

                <label className="sales-label" style={{ marginTop: 14 }}>
                  {ar ? "ترتيب" : "Sort"}
                </label>
                <select
                  className="sales-select"
                  value={sortMode}
                  onChange={(event) => setSortMode(event.target.value)}
                >
                  <option value="total">{ar ? "الأكثر بيعًا" : "Highest first"}</option>
                  <option value="name">{ar ? "أبجدي" : "A to Z"}</option>
                </select>

                <label className="sales-label" style={{ marginTop: 14 }}>
                  {ar ? "المنتجات" : "Products"}
                </label>
                <div className="sales-chip-row">
                  <button
                    type="button"
                    className={`sales-chip ${onlyMine ? "active" : ""}`}
                    onClick={() => setOnlyMine(true)}
                  >
                    {ar ? "منتجاتى فقط" : "My products only"}
                  </button>
                  <button
                    type="button"
                    className={`sales-chip ${!onlyMine ? "active" : ""}`}
                    onClick={() => setOnlyMine(false)}
                  >
                    {ar ? "كل المنتجات" : "All products"}
                  </button>
                </div>
                <p className="sales-footnote">
                  {ar
                    ? "المطابقة بالكلمات المكتوبة جنب كل منتج في جدول الأهداف فوق — لو الاسم اتغيّر عدّل الكلمات."
                    : "Items are matched on the words beside each product in the targets table above, so a rename is a one-line edit."}
                </p>
              </div>

              <div>
                <label className="sales-label">
                  {ar ? "المناطق المفعّلة" : "Applied areas"}
                </label>
                {prepared.map((source) => {
                  const chosen = new Set(selection?.[source.format] || []);
                  const appliedNames = source.areaOptions.filter((name) => chosen.has(name));
                  return (
                    <div key={source.id} className="sales-area-block">
                      <div className="sales-area-head">
                        <strong>
                          {FORMAT_LABEL[source.format]?.[ar ? "ar" : "en"] || source.format}
                        </strong>
                        <span>
                          {chosen.size} / {source.areaOptions.length}
                        </span>
                      </div>
                      <div className="sales-chip-row">
                        <button
                          type="button"
                          className="sales-chip"
                          onClick={() => resetAreas(source.format, source.areaOptions)}
                        >
                          {ar ? "مناطقى المحفوظة" : "My saved areas"}
                        </button>
                        <button
                          type="button"
                          className="sales-chip"
                          onClick={() => selectAllAreas(source.format, source.areaOptions)}
                        >
                          {ar ? "الكل" : "All"}
                        </button>
                        <button
                          type="button"
                          className="sales-chip"
                          onClick={() => selectAllAreas(source.format, [])}
                        >
                          {ar ? "مسح" : "None"}
                        </button>
                      </div>
                      <div className="sales-territory-list">
                        {(openLists[source.format] ? source.areaOptions : appliedNames).map((name) => (
                          <button
                            key={name}
                            type="button"
                            className={`sales-chip ${chosen.has(name) ? "active" : ""}`}
                            onClick={() => toggleArea(source.format, name)}
                          >
                            {name || (ar ? "بدون منطقة" : "Unassigned")}
                          </button>
                        ))}
                        {!appliedNames.length ? (
                          <span className="sales-empty-note">
                            {ar
                              ? "مفيش مناطق مفعّلة — اضغط «مناطقى المحفوظة» أو «الكل»."
                              : "No areas applied yet. Use My saved areas or All."}
                          </span>
                        ) : null}
                      </div>
                      {source.areaOptions.length > appliedNames.length ? (
                        <button
                          type="button"
                          className="sales-chip sales-chip-ghost"
                          onClick={() =>
                            setOpenLists((current) => ({
                              ...current,
                              [source.format]: !current[source.format],
                            }))
                          }
                        >
                          {openLists[source.format]
                            ? ar
                              ? "إخفاء باقي المناطق"
                              : "Hide the rest"
                            : ar
                              ? `عرض كل المناطق (${source.areaOptions.length})`
                              : `Show all areas (${source.areaOptions.length})`}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {showAreas ? (
              <div className="sales-area-settings">
                <div>
                  <label className="sales-label">
                    {ar
                      ? "مناطق Sales By Client (كود التيريتوري، سطر لكل واحد)"
                      : "Sales By Client territories (one code per line)"}
                  </label>
                  <textarea
                    className="sales-textarea"
                    rows={7}
                    value={(areas?.client || []).join("\n")}
                    onChange={(event) => updateAreaList("client", event.target.value)}
                  />
                </div>
                <div>
                  <label className="sales-label">
                    {ar
                      ? "مناطق دفتر الفواتير (اسم المنطقة، سطر لكل واحد)"
                      : "Invoice ledger districts (one name per line)"}
                  </label>
                  <textarea
                    className="sales-textarea"
                    rows={9}
                    value={(areas?.ledger || []).join("\n")}
                    onChange={(event) => updateAreaList("ledger", event.target.value)}
                  />
                  <p className="sales-footnote">
                    {ar
                      ? "الصف بيدخل المنطقة لو اسم المنطقة مساوي للاسم ده أو منتهي بـ \" - الاسم\" (قرية - مركز)."
                      : 'A row belongs to a district when its value equals the name or ends with " - <name>" (village - district).'}
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          {prepared.map((source) => {
            const chosen = chosenAreas[source.format] || [];
            const rows = visibleBySource[source.id] || [];
            const columns = source.areaOptions.filter((name) => chosen.includes(name));
            const visibleTotal = rows.reduce((sum, row) => sum + row.value, 0);
            const columnTotals = columns.map((name) =>
              rows.reduce((sum, row) => {
                const cell = row.byArea.get(name);
                return sum + (cell ? cellValue(cell, basis) : 0);
              }, 0)
            );

            return (
              <div className="panel" key={source.id}>
                <div className="panel-heading">
                  <h3>
                    {source.fileName}
                    <span className="sales-format-badge">
                      {FORMAT_LABEL[source.format]?.[ar ? "ar" : "en"] || source.format}
                    </span>
                  </h3>
                  <span className="status">
                    {rows.length} {ar ? "صنف" : "items"} ·{" "}
                    {ar ? "إجمالي الملف" : "File total"} {fmt(visibleTotal)}
                  </span>
                </div>

                {areaFallback[source.format] ? (
                  <p className="sales-footnote sales-fallback-note">
                    {ar
                      ? "المناطق المحفوظة ملهاش تطابق في الملف ده، فبيتعرض كل مناطق الملف. اختار مناطقك من الفلتر فوق واتحفظ."
                      : "The saved area list does not match this file, so every area in the file is shown. Pick your areas in the filter above and they are saved."}
                  </p>
                ) : null}

                {rows.length === 0 ? (
                  <div className="sales-empty-block">
                    <p>
                      {onlyMine
                        ? ar
                          ? "مفيش صنف من منتجاتك في الملف ده."
                          : "None of your products appear in this file."
                        : ar
                          ? "مفيش صنف مطابق للبحث."
                          : "No item matches the search."}
                    </p>
                    {source.sampleItems?.length ? (
                      <>
                        <p className="sales-footnote">
                          {ar ? "عمود الصنف اللي اتقرا" : "Item column read"}:{" "}
                          <strong>{source.itemColumn || "—"}</strong>
                        </p>
                        <div className="sales-sample-list">
                          {source.sampleItems.slice(0, 8).map((item) => (
                            <div className="sales-sample-row" key={item.name}>
                              <span>{item.name}</span>
                              <b>{fmt(item.total)}</b>
                            </div>
                          ))}
                        </div>
                        <p className="sales-footnote">
                          {ar
                            ? "دي أكبر الأصناف اللي في الملف. لو الأسماء مختلفة عن كلمات المطابقة، عدّلها في جدول الأهداف فوق."
                            : "These are the biggest items in the file. If the names differ from the match words, edit them in the targets table above."}
                        </p>
                        {onlyMine ? (
                          <button
                            type="button"
                            className="sales-chip"
                            onClick={() => setOnlyMine(false)}
                          >
                            {ar ? "اعرض كل المنتجات" : "Show all products"}
                          </button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : null}

                {columns.length === 0 ? (
                  <p>
                    {ar
                      ? "مفيش منطقة مفعّلة للملف ده. اختار منطقة من الفلتر فوق."
                      : "No area is applied to this file. Pick one in the filter above."}
                  </p>
                ) : narrow ? (
                  <div className="sales-cards">
                    {rows.map((row) => (
                      <div className="sales-card" key={row.index}>
                        <div className="sales-card-head">
                          <strong>{row.name}</strong>
                          <span>{fmt(row.value)}</span>
                        </div>
                        {columns
                          .filter((name) => {
                            const cell = row.byArea.get(name);
                            return cell && cellValue(cell, basis) !== 0;
                          })
                          .map((name) => (
                            <div className="sales-card-line" key={name}>
                              <span>{name}</span>
                              <b>{fmt(cellValue(row.byArea.get(name), basis))}</b>
                            </div>
                          ))}
                      </div>
                    ))}
                    <div className="sales-card sales-card-total">
                      <div className="sales-card-head">
                        <strong>{ar ? "إجمالي الملف" : "File total"}</strong>
                        <span>{fmt(visibleTotal)}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="sales-matrix-wrap">
                    <table className="sales-matrix">
                      <thead>
                        <tr>
                          <th className="sales-sticky-col">{ar ? "الصنف" : "Item"}</th>
                          {columns.map((name) => (
                            <th key={name}>{name}</th>
                          ))}
                          <th className="sales-total-col">{ar ? "الإجمالي" : "Total"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr>
                            <td className="sales-sticky-col" colSpan={columns.length + 2}>
                              {ar ? "مفيش صنف مطابق للبحث." : "No item matches the search."}
                            </td>
                          </tr>
                        ) : (
                          rows.map((row) => (
                            <tr key={row.index}>
                              <th className="sales-sticky-col" scope="row">
                                {row.name}
                              </th>
                              {columns.map((name) => {
                                const cell = row.byArea.get(name);
                                const value = cell ? cellValue(cell, basis) : 0;
                                return (
                                  <td key={name} className={value ? "" : "sales-zero"}>
                                    {value ? fmt(value) : "–"}
                                  </td>
                                );
                              })}
                              <td className="sales-total-col">{fmt(row.value)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr>
                          <th className="sales-sticky-col" scope="row">
                            {ar ? "الإجمالي" : "Total"}
                          </th>
                          {columnTotals.map((value, index) => (
                            <td key={columns[index]}>{fmt(value)}</td>
                          ))}
                          <td className="sales-total-col">{fmt(visibleTotal)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            );
          })}


        </>
      ) : null}

      {hasData || distributorHasSheets ? (
        <>
          <div className="panel sales-extras">
            <div className="panel-heading">
              <h3>{ar ? "إضافي: أوردرات وبلك" : "Extras: orders and bulk"}</h3>
              <span className="status">
                {ar ? "محفوظ على جهازك" : "Saved on this device"}
              </span>
            </div>
            <p className="sales-footnote">
              {ar
                ? "الأوردرات اللي بتضيفها هنا بتتحسب لوحدها وتفضل باينة جنب أرقام الملفات، فتقدر تفرّق بينهم في أي وقت. البلك بيتحسب بنسبة الشركة اللي تحت."
                : "Orders you add here are counted on their own and stay visible next to the file numbers, so you can always tell them apart. Bulk is worked out from the company total with the share below."}
            </p>

            <div className="sales-extras-head">
              <label className="sales-label">{ar ? "أوردرات إضافية" : "Extra orders"}</label>
              <button type="button" className="sales-chip sales-chip-add" onClick={addExtra}>
                <Plus size={14} />
                {ar ? "أضف أوردر" : "Add order"}
              </button>
            </div>

            {(extras || []).length ? (
              <div className="sales-extra-list">
                <div className="sales-extra-row sales-extra-row-head">
                  <span>{ar ? "المنتج" : "Product"}</span>
                  <span>{ar ? "العدد" : "Qty"}</span>
                  <span>{ar ? "المنطقة" : "Area"}</span>
                  <span>{ar ? "ملاحظة" : "Note"}</span>
                  <span />
                </div>
                {(extras || []).map((line) => (
                  <div className="sales-extra-row" key={line.id}>
                    <select
                      className="sales-input sales-input-sm"
                      value={line.productId}
                      onChange={(event) => updateExtra(line.id, "productId", event.target.value)}
                      aria-label={ar ? "المنتج" : "Product"}
                    >
                      {(effectiveTargets || []).map((target) => (
                        <option key={target.id} value={target.id}>
                          {target.label}
                        </option>
                      ))}
                    </select>
                    <input
                      className="sales-input sales-input-sm"
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={line.qty}
                      placeholder="0"
                      onChange={(event) => updateExtra(line.id, "qty", event.target.value)}
                      aria-label={ar ? "العدد" : "Quantity"}
                    />
                    <select
                      className="sales-input sales-input-sm"
                      value={line.area}
                      onChange={(event) => updateExtra(line.id, "area", event.target.value)}
                      aria-label={ar ? "المنطقة" : "Area"}
                    >
                      <option value="">{ar ? "بدون منطقة" : "No area"}</option>
                      {prepared.map((source) => (
                        <optgroup
                          key={source.id}
                          label={
                            (FORMAT_LABEL[source.format] &&
                              FORMAT_LABEL[source.format][ar ? "ar" : "en"]) ||
                            source.fileName
                          }
                        >
                          {source.areaOptions.map((name) => (
                            <option key={`${source.id}-${name}`} value={name}>
                              {name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <input
                      className="sales-input sales-input-sm"
                      type="text"
                      value={line.note}
                      placeholder={ar ? "اختياري" : "Optional"}
                      onChange={(event) => updateExtra(line.id, "note", event.target.value)}
                      aria-label={ar ? "ملاحظة" : "Note"}
                    />
                    <button
                      type="button"
                      className="sales-file-remove"
                      onClick={() => removeExtra(line.id)}
                      aria-label={ar ? "شيل الأوردر" : "Remove order"}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="sales-empty-inline">
                {ar
                  ? "مفيش أوردرات إضافية لحد الآن. اضغط \"أضف أوردر\" لو عندك طلب خارج الملفات."
                  : 'No extra orders yet. Tap "Add order" for anything outside the files.'}
              </p>
            )}

            {extrasByArea.length ? (
              <div className="sales-extra-areas">
                <span className="sales-label">{ar ? "الإضافي بالمنطقة" : "Extras by area"}</span>
                <div className="sales-extra-area-chips">
                  {extrasByArea.map(([name, qty]) => (
                    <span className="sales-chip sales-chip-static" key={name}>
                      {name} <b>+{fmt(qty)}</b>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

              <div className="sales-bulk">
                <div className="sales-extras-head">
                  <label className="sales-label">{ar ? "البلك" : "Bulk"}</label>
                  <label className="sales-bulk-pct">
                    <span>{ar ? "نسبة الشركة %" : "Company share %"}</span>
                    <input
                      className="sales-input sales-input-sm"
                      type="number"
                      step="0.01"
                      min="0"
                      value={bulk?.pct ?? 1.73}
                      onChange={(event) => updateBulkPct(event.target.value)}
                    />
                  </label>
                </div>
                <p className="sales-footnote">
                  {ar
                    ? "لكل منتج اختار: إما إجمالي الشركة والصفحة تحسب حصتك بالنسبة فوق، أو رقمك النهائي على طول."
                    : "For each product pick either the company total and let the page work out your share, or type your final number."}
                </p>
                <div className="sales-bulk-list">
                  {summary.map((row) => {
                    const line = (bulk?.rows || {})[row.id] || { mode: "share" };
                    return (
                      <div className="sales-bulk-row" key={row.id}>
                        <div className="sales-bulk-name">
                          <strong>{row.label}</strong>
                          <span
                            className={`sales-mode-tag ${line.mode === "final" ? "direct" : "share"}`}
                          >
                            {line.mode === "final"
                              ? ar
                                ? "رقم نهائي"
                                : "Final number"
                              : ar
                                ? "حصة من إجمالي الشركة"
                                : "Share of company total"}
                          </span>
                        </div>
                        <div className="sales-mode-toggle">
                          <button
                            type="button"
                            className={`sales-chip ${line.mode === "final" ? "" : "active"}`}
                            onClick={() => updateBulkRow(row.id, { mode: "share" })}
                          >
                            {ar ? "حصة %" : "Share %"}
                          </button>
                          <button
                            type="button"
                            className={`sales-chip ${line.mode === "final" ? "active" : ""}`}
                            onClick={() => updateBulkRow(row.id, { mode: "final" })}
                          >
                            {ar ? "رقم نهائي" : "Final"}
                          </button>
                        </div>
                        {line.mode === "final" ? (
                          <input
                            className="sales-input sales-input-sm"
                            type="number"
                            min="0"
                            value={line.final ?? ""}
                            placeholder={ar ? "رقمك" : "Your number"}
                            onChange={(event) =>
                              updateBulkRow(row.id, { final: event.target.value })
                            }
                          />
                        ) : (
                          <input
                            className="sales-input sales-input-sm"
                            type="number"
                            min="0"
                            value={line.companyTotal ?? ""}
                            placeholder={ar ? "إجمالي الشركة" : "Company total"}
                            onChange={(event) =>
                              updateBulkRow(row.id, { companyTotal: event.target.value })
                            }
                          />
                        )}
                        <span className="sales-bulk-value">
                          {row.bulkValue ? (
                            <>
                              {ar ? "بيتحسب" : "counts"} <b>{fmt(row.bulkValue)}</b>
                            </>
                          ) : (
                            "—"
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className="sales-footnote">
                  {ar
                    ? "البلك بيتجمع مع الملفات والإضافي، مش بدالهم: إجمالي كل منتج = الملفات + الإضافي + حصة البلك."
                    : "Bulk is added to the files and extras, not swapped for them: each product total = files + extras + bulk share."}
                </p>
              </div>
            </div>
        </>
      ) : null}

      {hasData ? (
        <div className="panel sales-final">
          <div className="panel-heading">
            <h3>{ar ? "الإجمالي النهائي" : "Grand total"}</h3>
            <span className="status">{months.join(" · ")}</span>
          </div>
          <p className="sales-footnote">
            {ar
              ? "مجموع الملفين مع بعض على المناطق المفعّلة، منتج منتج."
              : "Both files added together on the applied areas, product by product."}
          </p>
          <div className="sales-final-lines">
            {summary.map((row) => (
              <div className="sales-final-line" key={row.id}>
                <span className="sales-final-name">
                  {row.label}
                  {row.extra || row.bulkValue ? (
                    <small className="sales-final-break">
                      {ar ? "ملفات" : "files"} {fmt(row.boxes)}
                      {row.extra ? ` · ${ar ? "إضافي" : "extras"} +${fmt(row.extra)}` : ""}
                      {row.bulkValue ? ` · ${ar ? "بلك" : "bulk"} ${fmt(row.bulkValue)}` : ""}
                    </small>
                  ) : null}
                    </span>
                    <strong className="sales-final-qty">{fmt(row.total)}</strong>
                    <span className="sales-final-pct">{pct(row.pct)}</span>
                  </div>
                ))}
              </div>
              <div className="sales-final-line sales-final-total">
                <span className="sales-final-name">{ar ? "الإجمالي" : "Total"}</span>
                <strong className="sales-final-qty">
                  {fmt(summary.reduce((sum, row) => sum + row.total, 0))}
                </strong>
                <span className="sales-final-pct">{pct(totals.count)}</span>
              </div>
              <p className="sales-footnote">
                {ar ? "بالعدد" : "By count"} {pct(totals.count)} ·{" "}
                {ar ? "موزون" : "Weighted"} {pct(totals.weighted)}
              </p>
            </div>
      ) : null}

        </>
      )}

      <p className="sales-disclaimer">
        {ar
          ? "مشروع شخصي — غير تابع لشركة نيرهادو إنترناشيونال"
          : "Personal project — not affiliated with Nerhadou International"}
      </p>
    </div>
  );
}

export default Sales;
