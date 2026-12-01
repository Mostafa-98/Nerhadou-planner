import { useMemo, useState } from "react";
import { dayName } from "../i18n/engineText.js";

const AR_DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

function iso(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// التعضيمة: منطقة لكل يوم في الدورة قبل توزيع الدكاترة.
function AreaDaysPanel({
  ar,
  doctors = [],
  workingDays = [],
  holidays = [],
  meetings = [],
  planStartDate,
  planEndDate,
  areaDays,
  setAreaDays,
}) {
  const [bulkDay, setBulkDay] = useState("");
  const [bulkArea, setBulkArea] = useState("");

  const areas = useMemo(
    () => [...new Set(doctors.map((d) => String(d.brick || "").trim()).filter(Boolean))].sort(),
    [doctors]
  );

  const days = useMemo(() => {
    if (!planStartDate || !planEndDate || planStartDate > planEndDate) return [];
    const off = new Set([...holidays, ...meetings]);
    const work = new Set(workingDays);
    const out = [];
    const cur = new Date(`${planStartDate}T12:00:00`);
    const end = new Date(`${planEndDate}T12:00:00`);
    while (cur <= end) {
      const key = iso(cur);
      const name = AR_DAYS[cur.getDay()];
      if (work.has(name) && !off.has(key)) out.push({ key, idx: cur.getDay(), name });
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }, [planStartDate, planEndDate, workingDays, holidays, meetings]);

  const counts = useMemo(() => {
    const c = {};
    doctors.forEach((d) => {
      const a = String(d.brick || "").trim();
      if (a) c[a] = (c[a] || 0) + (Number(d.currentFrequency) || 0);
    });
    return c;
  }, [doctors]);

  const setDay = (key, area) =>
    setAreaDays((cur) => {
      const next = { ...cur };
      if (area) next[key] = area;
      else delete next[key];
      return next;
    });

  const applyBulk = () => {
    if (bulkDay === "" || !bulkArea) return;
    setAreaDays((cur) => {
      const next = { ...cur };
      days.filter((d) => String(d.idx) === bulkDay).forEach((d) => { next[d.key] = bulkArea; });
      return next;
    });
  };

  const filled = days.filter((d) => areaDays[d.key]).length;
  const daysPerArea = {};
  days.forEach((d) => {
    const a = areaDays[d.key];
    if (a) daysPerArea[a] = (daysPerArea[a] || 0) + 1;
  });

  return (
    <div className="panel settings-panel">
      <div className="panel-heading">
        <h3>{ar ? "التعضيمة (منطقة لكل يوم)" : "Area per day (Tadeema)"}</h3>
        <span className="status">{filled}/{days.length}</span>
      </div>
      <p className="section-description">
        {ar
          ? "اختار منطقة لكل يوم في الدورة. البلان بعدها بيوزع كل دكتور على أيام منطقته بس، مع أيام عمل الدكتور والتباعد 6-25 وسقف 15 زيارة. لو سيبت الجدول فاضي، البلان بيشتغل أوتوماتيك زي الأول. لو ملّيت جزء بس، الأيام الفاضية بتفضل من غير زيارات."
          : "Pick an area for each day of the cycle. The plan then places each doctor only on his area's days, respecting doctor working days, 6-25 spacing and the 15/day cap. If the table is empty the plan stays fully automatic. If you fill only some days, the empty days get no visits."}
      </p>

      {days.length === 0 ? (
        <p className="section-description">
          {ar ? "حدد تاريخ بداية ونهاية الدورة الأول." : "Set the cycle start and end dates first."}
        </p>
      ) : (
        <>
          <div className="export-actions" style={{ marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
            <select value={bulkDay} onChange={(e) => setBulkDay(e.target.value)}>
              <option value="">{ar ? "اليوم من الأسبوع" : "Weekday"}</option>
              {[6, 0, 1, 2, 3, 4, 5].map((i) => (
                <option key={i} value={i}>{dayName(i)}</option>
              ))}
            </select>
            <select value={bulkArea} onChange={(e) => setBulkArea(e.target.value)}>
              <option value="">{ar ? "المنطقة" : "Area"}</option>
              {areas.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <button type="button" className="export-button" onClick={applyBulk}>
              {ar ? "طبّق على كل أيام الدورة" : "Apply to every such day"}
            </button>
            <button type="button" className="export-button" onClick={() => setAreaDays({})}>
              {ar ? "مسح الكل" : "Clear all"}
            </button>
          </div>

          {areas.length === 0 && (
            <p className="paste-warning">
              {ar ? "ارفع شيت الدكاترة الأول عشان المناطق تظهر." : "Upload the doctors sheet first so areas appear."}
            </p>
          )}

          <div style={{ display: "grid", gap: 6 }}>
            {days.map((d) => (
              <div key={d.key} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span style={{ minWidth: 150 }}>{d.key} · {dayName(d.idx)}</span>
                <select value={areaDays[d.key] || ""} onChange={(e) => setDay(d.key, e.target.value)} style={{ flex: 1 }}>
                  <option value="">{ar ? "تلقائي / بدون" : "Automatic / none"}</option>
                  {areas.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {filled > 0 && (
            <p className="section-description" style={{ marginTop: 12 }}>
              {areas.map((a) => `${a}: ${daysPerArea[a] || 0} ${ar ? "يوم" : "days"} / ${counts[a] || 0} ${ar ? "زيارة" : "visits"}`).join(ar ? " ، " : " ; ")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default AreaDaysPanel;
