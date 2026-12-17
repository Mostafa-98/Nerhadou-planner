import {
  Menu,
  Bell,
  Search,
  UserRound,
  Languages,
  Moon,
  Sun,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n";
import { exportAllData } from "../utils/backup";
import { useAuth } from "../auth/AuthProvider";
import { queueSave, clearCloudData } from "../utils/userData";

function readLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function isoLocal(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function Topbar({
  activePage,
  sidebarOpen,
  setSidebarOpen,
  theme,
  toggleTheme,
  onJump,
  planStartDate,
  planEndDate,
}) {
  const { language, toggleLanguage, t } = useI18n();
  const { user, configured, signOutUser, leaveGuest } = useAuth();
  const ar = language === "ar";
  const [panel, setPanel] = useState(null);
  const [query, setQuery] = useState("");
  const [repName, setRepName] = useState(() => readLS("visit-planner-rep-name", ""));
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!panel) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setPanel(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [panel]);

  const togglePanel = (name) => setPanel((cur) => (cur === name ? null : name));

  // البيانات تتقرا من التخزين المحلي عند فتح اللوحة (نفس الجهاز فقط).
  const snapshot = useMemo(() => {
    if (!panel) return null;
    return {
      doctors: readLS("visit-planner-doctors", []),
      plan: readLS("visit-planner-plan-result", null),
    };
  }, [panel]);

  const visitsByDoctor = useMemo(() => {
    const map = new Map();
    const days = snapshot?.plan?.days || [];
    for (const day of days) {
      for (const v of day.visits || []) {
        const key = v.doctorName || "";
        if (!map.has(key)) map.set(key, []);
        map.get(key).push({ date: day.date, dayName: day.dayName });
      }
    }
    return map;
  }, [snapshot]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !snapshot) return [];
    return snapshot.doctors
      .filter((d) =>
        `${d.name || ""} ${d.brick || ""} ${d.area || ""} ${d.specialty || ""}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 12);
  }, [query, snapshot]);

  const today = isoLocal(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = isoLocal(tomorrowDate);

  const jump = (date, name) => {
    setPanel(null);
    if (onJump) onJump(date, name);
  };

  const saveName = (value) => {
    setRepName(value);
    const serialized = JSON.stringify(value);
    try {
      localStorage.setItem("visit-planner-rep-name", serialized);
      queueSave("visit-planner-rep-name", serialized);
    } catch {
      /* ignore */
    }
  };

  const handleSignOut = async () => {
    const ok = window.confirm(
      ar
        ? "هتخرج من الحساب وهتتشال البيانات من الجهاز ده (محفوظة على حسابك). متأكد؟"
        : "Sign out and clear this device? Your data stays on your account."
    );
    if (!ok) return;
    setPanel(null);
    try {
      await signOutUser();
    } catch (error) {
      console.warn("Sign out failed", error);
    }
  };

  const resetAll = async () => {
    const ok = window.confirm(
      ar
        ? "هتمسح كل بيانات البلانر من الجهاز ده (الدكاترة، الخطة، الإعدادات). متأكد؟ يفضل تصدّر نسخة احتياطية الأول."
        : "This deletes all planner data from this device (doctors, plan, settings). Sure? Export a backup first."
    );
    if (!ok) return;
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith("visit-planner-")) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    if (user?.uid) {
      try {
        await clearCloudData(user.uid);
      } catch (error) {
        console.warn("Could not clear the account copy", error);
      }
    }
    window.location.reload();
  };
  const pageTitles = {
    "لوحة التحكم": t("dashboard"),
    "إدارة الدكاترة": t("doctors"),
    "مواعيد العمل": t("workSchedule"),
    "توزيع المناطق": t("areas"),
    "تخطيط الزيارات": t("planning"),
    "البلان الشهري": t("monthly"),
    "تحليل الأداء": t("performance"),
    "البيع": t("sales"),
    "الإعدادات": t("settings"),
  };

  return (
    <header className="topbar">
      <div className="topbar-right">
        <button
          className="icon-button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          <Menu size={21} />
        </button>

        <div>
          <h3>{pageTitles[activePage] || activePage}</h3>
          <p>{t("topbarSubtitle")}</p>
        </div>
      </div>

      <div className="topbar-left">
        <button
          className="icon-button theme-toggle"
          type="button"
          onClick={toggleTheme}
          title={theme === "dark" ? t("switchToLight") : t("switchToDark")}
          aria-label={theme === "dark" ? t("switchToLight") : t("switchToDark")}
        >
          {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          className="language-button"
          type="button"
          onClick={toggleLanguage}
          title={language === "ar" ? t("switchToEnglish") : t("switchToArabic")}
          aria-label={language === "ar" ? t("switchToEnglish") : t("switchToArabic")}
        >
          <Languages size={18} />
          <span>{language === "ar" ? "EN" : "عربي"}</span>
        </button>
        <div className="topbar-pop-wrap" ref={wrapRef}>
          <button
            className="icon-button"
            type="button"
            title={ar ? "بحث عن دكتور" : "Find a doctor"}
            aria-label={ar ? "بحث عن دكتور" : "Find a doctor"}
            onClick={() => togglePanel("search")}
          >
            <Search size={20} />
          </button>
          <button
            className="icon-button"
            type="button"
            title={ar ? "التنبيهات" : "Alerts"}
            aria-label={ar ? "التنبيهات" : "Alerts"}
            onClick={() => togglePanel("bell")}
          >
            <Bell size={20} />
          </button>
          <button
            className="profile-circle"
            type="button"
            title={ar ? "الحساب" : "Profile"}
            aria-label={ar ? "الحساب" : "Profile"}
            onClick={() => togglePanel("profile")}
          >
            <UserRound size={20} />
          </button>

          {panel && (
            <div className="topbar-pop" dir={ar ? "rtl" : "ltr"}>
              <div className="topbar-pop-head">
                <strong>
                  {panel === "search" ? (ar ? "بحث عن دكتور" : "Find a doctor")
                    : panel === "bell" ? (ar ? "زيارات النهاردة وبكرة" : "Today and tomorrow")
                    : (ar ? "الحساب" : "Profile")}
                </strong>
                <button type="button" className="icon-button" onClick={() => setPanel(null)} aria-label="close">
                  <X size={16} />
                </button>
              </div>

              {panel === "search" && (
                <div>
                  <input
                    autoFocus
                    className="topbar-pop-input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={ar ? "اسم الدكتور أو المنطقة أو التخصص" : "Doctor name, area or specialty"}
                  />
                  {query.trim() && results.length === 0 && (
                    <p className="topbar-pop-muted">{ar ? "مفيش نتايج." : "No results."}</p>
                  )}
                  {results.map((d, i) => {
                    const visits = visitsByDoctor.get(d.name) || [];
                    return (
                      <div className="topbar-pop-item" key={`${d.name}-${i}`}>
                        <div><strong>{d.name}</strong> <span className="topbar-pop-muted">{d.brick || d.area || ""}{d.specialty ? ` · ${d.specialty}` : ""}</span></div>
                        {visits.length === 0 ? (
                          <span className="topbar-pop-muted">{ar ? "مفيش زيارات في الخطة الحالية" : "No visits in the current plan"}</span>
                        ) : (
                          <div className="topbar-pop-chips">
                            {visits.map((v) => (
                              <button type="button" key={v.date} className="topbar-chip" onClick={() => jump(v.date, d.name)}>
                                {v.date}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {panel === "bell" && (
                <div>
                  {!snapshot?.plan?.days ? (
                    <p className="topbar-pop-muted">{ar ? "لسه مفيش خطة. اعمل خطة من صفحة تخطيط الزيارات." : "No plan yet. Generate one on the Visit Planning page."}</p>
                  ) : (
                    [[today, ar ? "النهاردة" : "Today"], [tomorrow, ar ? "بكرة" : "Tomorrow"]].map(([date, label]) => {
                      const day = snapshot.plan.days.find((d) => d.date === date);
                      const list = day?.visits || [];
                      return (
                        <div className="topbar-pop-item" key={date}>
                          <div><strong>{label}</strong> <span className="topbar-pop-muted">{date}</span></div>
                          {list.length === 0 ? (
                            <span className="topbar-pop-muted">{ar ? "مفيش زيارات متخططة" : "No planned visits"}</span>
                          ) : (
                            <>
                              <span className="topbar-pop-muted">{list.length} {ar ? "زيارة" : "visits"}</span>
                              <ul className="topbar-pop-list">
                                {list.map((v) => (
                                  <li key={v.id}>{v.doctorName} <span className="topbar-pop-muted">{v.area || v.brick || ""}</span></li>
                                ))}
                              </ul>
                              <button type="button" className="topbar-chip" onClick={() => jump(date)}>
                                {ar ? "افتح اليوم في الخطة" : "Open day in plan"}
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                  {(snapshot?.plan?.errors?.length > 0 || snapshot?.plan?.warnings?.length > 0) && (
                    <div className="topbar-pop-item">
                      <strong>{ar ? "ملاحظات الخطة" : "Plan notes"}</strong>
                      <ul className="topbar-pop-list">
                        {(snapshot.plan.errors || []).slice(0, 5).map((m, i) => (
                          <li key={`e${i}`} style={{ color: "#dc2626" }}>{m}</li>
                        ))}
                        {(snapshot.plan.warnings || []).slice(0, 5).map((m, i) => (
                          <li key={`w${i}`}>{m}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {panel === "profile" && (
                <div>
                  <label className="topbar-pop-muted">{user
                    ? (ar ? "اسم المندوب (بيتحفظ على حسابك)" : "Rep name (saved to your account)")
                    : (ar ? "اسم المندوب (بيتحفظ على الجهاز بس)" : "Rep name (saved on this device only)")}</label>
                  <input className="topbar-pop-input" value={repName} onChange={(e) => saveName(e.target.value)} placeholder={ar ? "اكتب اسمك" : "Your name"} />
                  <p className="topbar-pop-muted" style={{ marginTop: 10 }}>
                    {ar ? "الدورة:" : "Cycle:"} {planStartDate || "-"} → {planEndDate || "-"}
                  </p>
                  <p className="topbar-pop-muted">
                    {ar ? "المناطق:" : "Areas:"}{" "}
                    {[...new Set((snapshot?.doctors || []).map((d) => String(d.brick || "").trim()).filter(Boolean))].join("، ") || "-"}
                  </p>
                  <p className="topbar-pop-muted">
                    {ar ? "عدد الدكاترة:" : "Doctors:"} {(snapshot?.doctors || []).length}
                  </p>
                  <div className="topbar-pop-actions">
                    <button type="button" className="topbar-chip" onClick={() => exportAllData()}>
                      {ar ? "تصدير نسخة احتياطية" : "Export backup"}
                    </button>
                    <button type="button" className="topbar-chip danger" onClick={resetAll}>
                      {ar ? "مسح كل البيانات" : "Reset all data"}
                    </button>
                  </div>
                  <div className="topbar-pop-item" style={{ marginTop: 8 }}>
                    {user ? (
                      <>
                        <span className="topbar-pop-muted">
                          {ar ? "مسجل دخول:" : "Signed in as:"}{" "}
                          <strong dir="ltr">{user.email}</strong>
                        </span>
                        <button type="button" className="topbar-chip" onClick={handleSignOut}>
                          {ar ? "تسجيل الخروج" : "Sign out"}
                        </button>
                        <span className="topbar-pop-muted">
                          {ar ? "بياناتك متزامنة مع حسابك." : "Your data is synced with your account."}
                        </span>
                      </>
                    ) : configured ? (
                      <>
                        <span className="topbar-pop-muted">
                          {ar ? "بدون حساب: البيانات على الجهاز ده بس." : "No account: data stays on this device only."}
                        </span>
                        <button type="button" className="topbar-chip" onClick={leaveGuest}>
                          {ar ? "تسجيل الدخول / إنشاء حساب" : "Sign in / create account"}
                        </button>
                      </>
                    ) : (
                      <span className="topbar-pop-muted">
                        {ar ? "كل البيانات على جهازك بس." : "All data stays on your device."}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Topbar;
