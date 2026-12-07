import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  MapPinned,
  Printer,
  Target,
  TrendingUp,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import { usePersistentState } from "../utils/usePersistentState";
import {
  DEFAULT_TERRITORIES,
  DEFAULT_TARGETS,
  buildRows,
  cellValue,
} from "../utils/salesAnalytics";
import { exportSalesToExcel, printSalesToPdf } from "../utils/salesExporter";

const fmt = (value) =>
  Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });

const pct = (value) => `${(Number(value) || 0).toFixed(1)}%`;

function Sales() {
  const { language } = useI18n();
  const ar = language === "ar";

  const [data, setData] = usePersistentState("visit-planner-sales-data", null);
  const [selected, setSelected] = usePersistentState(
    "visit-planner-sales-territories",
    DEFAULT_TERRITORIES
  );
  const [basis, setBasis] = usePersistentState("visit-planner-sales-basis", "total");
  const [targets, setTargets] = usePersistentState(
    "visit-planner-sales-targets",
    DEFAULT_TARGETS
  );

  const [query, setQuery] = useState("");
  const [territoryQuery, setTerritoryQuery] = useState("");
  const [sortMode, setSortMode] = useState("total");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const fileRef = useRef(null);

  // A seven-territory matrix does not fit a phone, so narrow screens get the
  // same numbers as stacked cards instead of a table that scrolls sideways.
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches
  );

  useEffect(() => {
    const query = window.matchMedia("(max-width: 700px)");
    const onChange = (event) => setNarrow(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const selectedList = useMemo(() => {
    if (!data) return [];
    const chosen = new Set(selected || []);
    return data.territories
      .filter((territory) => chosen.has(territory))
      .sort((a, b) => a.localeCompare(b));
  }, [data, selected]);

  const rows = useMemo(
    () => (data ? buildRows(data, selectedList, basis) : []),
    [data, selectedList, basis]
  );

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? rows.filter((row) => row.name.toLowerCase().includes(needle))
      : rows;
    return sortMode === "name"
      ? [...filtered].sort((a, b) => a.name.localeCompare(b.name))
      : filtered;
  }, [rows, query, sortMode]);

  const columnTotals = useMemo(
    () =>
      selectedList.map((territory) =>
        visibleRows.reduce((sum, row) => {
          const cell = row.byTerritory.get(territory);
          return sum + (cell ? cellValue(cell, basis) : 0);
        }, 0)
      ),
    [visibleRows, selectedList, basis]
  );

  const visibleTotal = useMemo(
    () => visibleRows.reduce((sum, row) => sum + row.value, 0),
    [visibleRows]
  );

  const targetRows = useMemo(
    () =>
      (targets || []).map((target) => {
        const pattern = String(target.pattern || "").trim().toLowerCase();
        const matched = pattern
          ? rows.filter((row) => row.name.toLowerCase().includes(pattern))
          : [];
        const boxes = matched.reduce((sum, row) => sum + row.value, 0);
        const goal = Number(target.target) || 0;
        return {
          ...target,
          target: goal,
          price: Number(target.price) || 0,
          matched: matched.map((row) => row.name),
          boxes,
          pct: goal > 0 ? (boxes / goal) * 100 : 0,
        };
      }),
    [targets, rows]
  );

  const totals = useMemo(() => {
    const weightedBoxes = targetRows.reduce((sum, row) => sum + row.boxes * row.price, 0);
    const weightedTargets = targetRows.reduce((sum, row) => sum + row.target * row.price, 0);
    const boxes = targetRows.reduce((sum, row) => sum + row.boxes, 0);
    const goals = targetRows.reduce((sum, row) => sum + row.target, 0);
    return {
      weighted: weightedTargets > 0 ? (weightedBoxes / weightedTargets) * 100 : 0,
      count: goals > 0 ? (boxes / goals) * 100 : 0,
    };
  }, [targetRows]);

  const territoryOptions = useMemo(() => {
    if (!data) return [];
    const needle = territoryQuery.trim().toLowerCase();
    const chosen = new Set(selected || []);
    // Chosen territories sit at the top so he can see the filter at a glance
    // without scrolling through four hundred of them.
    return [...data.territories]
      .filter((territory) => !needle || territory.toLowerCase().includes(needle))
      .sort((a, b) => {
        const first = chosen.has(a) ? 0 : 1;
        const second = chosen.has(b) ? 0 : 1;
        return first - second || a.localeCompare(b);
      });
  }, [data, territoryQuery, selected]);

  const exportPayload = {
    rows: visibleRows,
    territories: selectedList,
    targetRows,
    totals,
    language,
    month: data?.months?.join(", ") || "",
    basis,
  };

  const statusText = () => {
    if (!status) return "";
    if (status.code === "loading") {
      return ar
        ? `جاري قراءة ${status.name}… الشيت الكبير بياخد شوية ثواني، سيب الصفحة مفتوحة.`
        : `Reading ${status.name}… a big sheet takes a few seconds, keep this page open.`;
    }
    if (status.code === "ok") {
      return ar
        ? `تم قراءة ${status.rows} صف — ${status.items} صنف في ${status.territories} منطقة.`
        : `Read ${status.rows} rows — ${status.items} items across ${status.territories} territories.`;
    }
    if (status.code === "badType") {
      return ar
        ? "الملف لازم يكون Excel (xlsx / xls) أو CSV."
        : "The file must be Excel (xlsx / xls) or CSV.";
    }
    if (status.code === "worker") {
      return ar
        ? "تعذر تشغيل قارئ الملف. حدّث الصفحة وحاول تاني."
        : "The file reader could not start. Refresh the page and try again.";
    }
    return describeError(status.reason);
  };

  const describeError = (code) => {
    if (code === "empty") {
      return ar ? "الملف فاضي أو مش مقروء." : "The file is empty or unreadable.";
    }
    if (code === "headers") {
      return ar
        ? "مالقيتش صف العناوين. لازم يكون فيه عمود Item Name وعمود Territory Name (أو Quantity)."
        : "Could not find the header row. The sheet needs an Item Name column and a Territory Name (or Quantity) column.";
    }
    if (code === "rows") {
      return ar
        ? "الصفوف كلها فاضية — مفيش أي صنف بالكمية."
        : "Every row was empty, so there is no item data.";
    }
    return ar ? "تعذر قراءة الملف." : "The file could not be read.";
  };

  const applyTerritories = (result) => {
    const present = new Set(result.territories);
    setSelected((current) => {
      const kept = (current || []).filter((territory) => present.has(territory));
      if (kept.length > 0) return kept;
      const defaults = DEFAULT_TERRITORIES.filter((territory) => present.has(territory));
      return defaults.length > 0 ? defaults : result.territories;
    });
  };

  const handleFile = async (file) => {
    if (!file) return;

    if (!/\.(xlsx|xlsm|xls|csv)$/i.test(file.name)) {
      setStatus({
        type: "error",
        text: ar
          ? "الملف لازم يكون Excel (xlsx / xls) أو CSV."
          : "The file must be Excel (xlsx / xls) or CSV.",
      });
      return;
    }

    setLoading(true);
    setStatus({
      type: "info",
      text: ar
        ? `جاري قراءة ${file.name}… الشيت الكبير بياخد شوية ثواني، سيب الصفحة مفتوحة.`
        : `Reading ${file.name}… a big sheet takes a few seconds, keep this page open.`,
    });

    try {
      const buffer = await file.arrayBuffer();
      const worker = new Worker(
        new URL("../workers/salesWorker.js", import.meta.url),
        { type: "module" }
      );

      worker.onmessage = (event) => {
        const payload = event.data || {};
        worker.terminate();
        setLoading(false);

        if (!payload.ok) {
          setStatus({ type: "error", code: "error", reason: payload.error });
          return;
        }

        setData(payload.result);
        applyTerritories(payload.result);
        setStatus({
          type: "ok",
          code: "ok",
          rows: payload.result.rowCount.toLocaleString("en-US"),
          items: payload.result.items.length,
          territories: payload.result.territories.length,
        });
      };

      worker.onerror = () => {
        worker.terminate();
        setLoading(false);
        setStatus({ type: "error", code: "worker" });
      };

      worker.postMessage({ buffer, fileName: file.name }, [buffer]);
    } catch {
      setLoading(false);
      setStatus({ type: "error", code: "error", reason: "read" });
    }
  };

  const toggleTerritory = (territory) => {
    setSelected((current) => {
      const list = current || [];
      return list.includes(territory)
        ? list.filter((item) => item !== territory)
        : [...list, territory];
    });
  };

  const selectMySeven = () => {
    if (!data) return;
    const present = new Set(data.territories);
    const defaults = DEFAULT_TERRITORIES.filter((territory) => present.has(territory));
    setSelected(defaults.length > 0 ? defaults : data.territories);
  };

  const updateTarget = (id, field, value) => {
    setTargets((current) =>
      (current || []).map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const clearData = () => {
    if (
      !window.confirm(
        ar
          ? "تمسح بيانات البيع المحفوظة على الجهاز؟ هتحتاج ترفع الشيت تاني."
          : "Delete the saved sales data on this device? You will need to upload the sheet again."
      )
    ) {
      return;
    }
    setData(null);
    setStatus(null);
    setQuery("");
  };

  const productChips = DEFAULT_TARGETS;

  return (
    <div className="functional-page">
      <div className="welcome-section">
        <div>
          <h1>{ar ? "البيع" : "Sales"}</h1>
          <p>
            {ar
              ? "ارفع شيت Sales By Client والشيت يحسب البيع لوحده: صنف × منطقة، وأهداف الشهر."
              : "Upload a Sales By Client sheet and the numbers work themselves out: item x territory, plus the month's targets."}
          </p>
        </div>
        {data ? (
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

      {status ? (
        <div className={`notice-message ${status.type === "error" ? "error" : ""}`}>
          <span>{statusText()}</span>
          {loading ? <span className="loading-spinner" aria-hidden="true" /> : null}
        </div>
      ) : null}

      <div className="panel">
        <div className="panel-heading">
          <h3>{ar ? "شيت البيع" : "Sales sheet"}</h3>
          {data?.months?.length ? (
            <span className="status">{data.months.join(" · ")}</span>
          ) : null}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.xlsm,.csv"
          style={{ display: "none" }}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            handleFile(file);
          }}
        />

        {!data ? (
          <button
            type="button"
            className="sales-dropzone"
            onClick={() => fileRef.current?.click()}
            disabled={loading}
          >
            <span className="empty-file-icon">
              <FileSpreadsheet size={26} />
            </span>
            <strong>{ar ? "اختار شيت Sales By Client" : "Choose a Sales By Client sheet"}</strong>
            <span>
              {ar
                ? "xlsx أو xls — العناوين بتتقرا بالاسم، فمش مهم رقم الصف."
                : "xlsx or xls — columns are matched by name, so the header row can be anywhere."}
            </span>
          </button>
        ) : (
          <>
            <p className="sales-meta">
              <FileSpreadsheet size={15} />
              <span>
                {data.fileName || (ar ? "شيت محفوظ" : "Saved sheet")} ·{" "}
                {ar ? `${data.rowCount.toLocaleString("en-US")} صف` : `${data.rowCount.toLocaleString("en-US")} rows`} ·{" "}
                {ar ? `${data.items.length} صنف` : `${data.items.length} items`} ·{" "}
                {ar ? `${data.territories.length} منطقة` : `${data.territories.length} territories`}
              </span>
            </p>
            <div className="export-actions">
              <button
                type="button"
                className="export-button"
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={15} />
                {ar ? "تغيير الشيت" : "Replace sheet"}
              </button>
              <button type="button" className="export-button" onClick={clearData}>
                <X size={15} />
                {ar ? "مسح البيانات" : "Clear data"}
              </button>
            </div>
          </>
        )}

        <p className="sales-footnote">
          {ar
            ? "الملف بيتقرا جوه المتصفح على جهازك. مفيش رفع لأي سيرفر، ومفيش أي تتبع."
            : "The file is read inside your browser, on your device. Nothing is uploaded to a server, and nothing is tracked."}
        </p>
      </div>

      {data ? (
        <>
          <div className="doctor-stats-grid">
            <div className="doctor-stat-card">
              <div className="stat-icon blue">
                <BarChart3 size={22} />
              </div>
              <div>
                <span>{ar ? "إجمالي العلب" : "Total boxes"}</span>
                <strong>{fmt(rows.reduce((sum, row) => sum + row.value, 0))}</strong>
              </div>
            </div>
            <div className="doctor-stat-card">
              <div className="stat-icon green">
                <TrendingUp size={22} />
              </div>
              <div>
                <span>{ar ? "أصناف ظاهرة" : "Items shown"}</span>
                <strong>{visibleRows.length}</strong>
              </div>
            </div>
            <div className="doctor-stat-card">
              <div className="stat-icon orange">
                <MapPinned size={22} />
              </div>
              <div>
                <span>{ar ? "مناطق مختارة" : "Territories"}</span>
                <strong>{selectedList.length}</strong>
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
              <h3>{ar ? "الفلتر" : "Filters"}</h3>
              <span className="status">
                {selectedList.length} / {data.territories.length}
              </span>
            </div>

            <div className="sales-filter-grid">
              <div>
                <label className="sales-label">
                  {ar ? "المناطق" : "Territories"}
                </label>
                <div className="sales-chip-row">
                  <button type="button" className="sales-chip" onClick={selectMySeven}>
                    {ar ? "السبعة بتوعي" : "My seven"}
                  </button>
                  <button
                    type="button"
                    className="sales-chip"
                    onClick={() => setSelected(data.territories)}
                  >
                    {ar ? "كل المناطق" : "All"}
                  </button>
                  <button type="button" className="sales-chip" onClick={() => setSelected([])}>
                    {ar ? "مسح" : "None"}
                  </button>
                </div>

                <input
                  className="sales-input"
                  type="search"
                  value={territoryQuery}
                  onChange={(event) => setTerritoryQuery(event.target.value)}
                  placeholder={ar ? "دور على منطقة…" : "Find a territory…"}
                />

                <div className="sales-territory-list">
                  {territoryOptions.map((territory) => (
                    <button
                      key={territory}
                      type="button"
                      className={`sales-chip ${
                        selectedList.includes(territory) ? "active" : ""
                      }`}
                      onClick={() => toggleTerritory(territory)}
                    >
                      {territory || (ar ? "بدون منطقة" : "Unassigned")}
                    </button>
                  ))}
                </div>
              </div>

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
                  {productChips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      className={`sales-chip ${
                        query.trim().toLowerCase() === chip.pattern.toLowerCase() ? "active" : ""
                      }`}
                      onClick={() =>
                        setQuery(
                          query.trim().toLowerCase() === chip.pattern.toLowerCase()
                            ? ""
                            : chip.pattern
                        )
                      }
                    >
                      {chip.label}
                    </button>
                  ))}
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
                    {ar ? "الكمية الإجمالية (كمية + مجاني)" : "Total quantity (qty + free)"}
                  </button>
                  <button
                    type="button"
                    className={`sales-chip ${basis === "quantity" ? "active" : ""}`}
                    onClick={() => setBasis("quantity")}
                  >
                    {ar ? "الكمية فقط" : "Quantity only"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-heading">
              <h3>{ar ? "الأهداف" : "Targets"}</h3>
              <span className="status">
                {ar ? "موزون" : "Weighted"} {pct(totals.weighted)} · {ar ? "بالعدد" : "Count"}{" "}
                {pct(totals.count)}
              </span>
            </div>

            <p className="sales-footnote">
              {ar
                ? "الأرقام على المناطق المختارة وأساس الحساب الحالي. الفلتر بتاع الصنف مش بيأثر هنا."
                : "Numbers use the selected territories and the current basis. The product search does not affect this block."}
            </p>

            <div className="sales-table-scroll">
              <table className="sales-targets">
                <thead>
                  <tr>
                    <th>{ar ? "المنتج" : "Product"}</th>
                    <th>{ar ? "كلمة المطابقة" : "Match"}</th>
                    <th>{ar ? "العلب" : "Boxes"}</th>
                    <th>{ar ? "التارجت" : "Target"}</th>
                    <th>{ar ? "السعر" : "Price"}</th>
                    <th>{ar ? "النسبة" : "%"}</th>
                  </tr>
                </thead>
                <tbody>
                  {targetRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.label}</strong>
                        {row.matched.length > 1 ? (
                          <small className="sales-match-note">{row.matched.join(" · ")}</small>
                        ) : null}
                      </td>
                      <td>
                        <input
                          className="sales-input sales-input-sm"
                          value={row.pattern}
                          onChange={(event) =>
                            updateTarget(row.id, "pattern", event.target.value)
                          }
                        />
                      </td>
                      <td>{fmt(row.boxes)}</td>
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
                      <td>{fmt(row.price)}</td>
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
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-heading">
              <h3>{ar ? "الصنف × المنطقة" : "Item x Territory"}</h3>
              <select
                className="sales-select"
                value={sortMode}
                onChange={(event) => setSortMode(event.target.value)}
              >
                <option value="total">{ar ? "الأكثر بيعًا" : "Highest first"}</option>
                <option value="name">{ar ? "أبجدي" : "A to Z"}</option>
              </select>
            </div>

            {selectedList.length === 0 ? (
              <p>
                {ar
                  ? "اختار منطقة واحدة على الأقل من الفلتر فوق."
                  : "Pick at least one territory in the filter above."}
              </p>
            ) : narrow ? (
              <div className="sales-cards">
                {visibleRows.map((row) => (
                  <div className="sales-card" key={row.index}>
                    <div className="sales-card-head">
                      <strong>{row.name}</strong>
                      <span>{fmt(row.value)}</span>
                    </div>
                    {selectedList
                      .filter((territory) => {
                        const cell = row.byTerritory.get(territory);
                        return cell && cellValue(cell, basis) !== 0;
                      })
                      .map((territory) => (
                        <div className="sales-card-line" key={territory}>
                          <span>{territory}</span>
                          <b>{fmt(cellValue(row.byTerritory.get(territory), basis))}</b>
                        </div>
                      ))}
                  </div>
                ))}
                <div className="sales-card sales-card-total">
                  <div className="sales-card-head">
                    <strong>{ar ? "الإجمالي" : "Total"}</strong>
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
                      {selectedList.map((territory) => (
                        <th key={territory}>{territory}</th>
                      ))}
                      <th className="sales-total-col">{ar ? "الإجمالي" : "Total"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td className="sales-sticky-col" colSpan={selectedList.length + 2}>
                          {ar ? "مفيش صنف مطابق للبحث." : "No item matches the search."}
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((row) => (
                        <tr key={row.index}>
                          <th className="sales-sticky-col" scope="row">
                            {row.name}
                          </th>
                          {selectedList.map((territory) => {
                            const cell = row.byTerritory.get(territory);
                            const value = cell ? cellValue(cell, basis) : 0;
                            return (
                              <td key={territory} className={value ? "" : "sales-zero"}>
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
                        <td key={selectedList[index]}>{fmt(value)}</td>
                      ))}
                      <td className="sales-total-col">{fmt(visibleTotal)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      <p className="sales-disclaimer">
        {ar
          ? "مشروع شخصي — غير تابع لشركة نيرهادو إنترناشيونال"
          : "Personal project — not affiliated with Nerhadou International"}
      </p>
    </div>
  );
}

export default Sales;
