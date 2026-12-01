// التعضيمة: المستخدم يحدد منطقة لكل يوم في الدورة، والمحرك يوزع كل دكتور
// على أيام منطقته فقط (مع أيام عمل الدكتور والتباعد 6-25 وسقف 15 زيارة).
import { tt, getEngineLang } from "../i18n/engineText.js";

const MAX_DAILY = 15;
const MIN_GAP = 6;
const MAX_GAP = 25;
const MIN_DAY_LOAD = 9;

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function diffDays(a, b) {
    return Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
}

// يعدد كل توليفات تواريخ لدكتور واحد (مرتبة) تحقق التباعد، ويختار الأقل تكلفة.
function bestCombination({ dates, frequency, loads, target, rand }) {
    if (frequency === 0) return [];
    if (dates.length < frequency) return null;
    let best = null;
    let bestCost = Infinity;
    let count = 0;
    const LIMIT = 40000;
    const chosen = [];
    const walk = (startIdx, cost) => {
        if (count > LIMIT) return;
        if (chosen.length === frequency) {
            count++;
            const jitter = rand() * 0.01;
            if (cost + jitter < bestCost) {
                bestCost = cost + jitter;
                best = chosen.slice();
            }
            return;
        }
        const need = frequency - chosen.length;
        for (let i = startIdx; i <= dates.length - need; i++) {
            const d = dates[i];
            if (loads.get(d.date) >= MAX_DAILY) continue;
            if (chosen.length > 0) {
                const gap = diffDays(chosen[chosen.length - 1].date, d.date);
                if (gap < MIN_GAP) continue;
                if (gap > MAX_GAP) break;
            }
            const l = loads.get(d.date);
            const add = Math.pow(l + 1 - target, 2) - Math.pow(l - target, 2);
            chosen.push(d);
            walk(i + 1, cost + add);
            chosen.pop();
        }
    };
    walk(0, 0);
    return best;
}

export function buildAreaDayPlan({
    availableDates,
    areaDays,
    preparedDoctors,
    zoneOf,
    targetLoad,
}) {
    const dayZone = new Map();
    for (const d of availableDates) {
        const raw = areaDays[d.date];
        if (raw && String(raw).trim()) {
            dayZone.set(d.date, { zone: zoneOf(raw), label: String(raw).trim() });
        }
    }

    const eligible = new Map();
    for (const doc of preparedDoctors) {
        let dates = availableDates.filter((d) => {
            const z = dayZone.get(d.date);
            return z && z.zone === doc._brick;
        });
        const days = Array.isArray(doc.visitDays) ? doc.visitDays.map(Number) : [];
        if (days.length > 0 && days.length < 7) {
            dates = dates.filter((d) => days.includes(d.dayNumber));
        }
        if (doc._minDate) dates = dates.filter((d) => d.date >= doc._minDate);
        eligible.set(doc._key, dates);
    }

    const order = preparedDoctors
        .filter((d) => d._frequency > 0)
        .map((d) => d);

    let bestRun = null;
    for (let attempt = 0; attempt < 30; attempt++) {
        const rand = mulberry32(attempt + 1);
        const loads = new Map(availableDates.map((d) => [d.date, 0]));
        const placed = new Map();
        const sorted = [...order].sort((a, b) => {
            const sa = eligible.get(a._key).length - a._frequency;
            const sb = eligible.get(b._key).length - b._frequency;
            if (attempt === 0) return sa - sb || b._frequency - a._frequency;
            return sa - sb + (rand() - 0.5) * 4;
        });
        const place = (doc) => {
            const combo = bestCombination({
                dates: eligible.get(doc._key),
                frequency: doc._frequency,
                loads,
                target: targetLoad,
                rand,
            });
            if (combo) {
                placed.set(doc._key, combo);
                combo.forEach((d) => loads.set(d.date, loads.get(d.date) + 1));
            }
        };
        sorted.forEach(place);
        // تحسين: أعد وضع كل دكتور مع بقية الخريطة ثابتة
        for (let pass = 0; pass < 3; pass++) {
            for (const doc of sorted) {
                const old = placed.get(doc._key);
                if (old) {
                    old.forEach((d) => loads.set(d.date, loads.get(d.date) - 1));
                    placed.delete(doc._key);
                }
                place(doc);
                if (!placed.has(doc._key) && old) {
                    placed.set(doc._key, old);
                    old.forEach((d) => loads.set(d.date, loads.get(d.date) + 1));
                }
            }
        }
        const incomplete = sorted.filter((d) => !placed.has(d._key)).length;
        let spread = 0;
        for (const [date, l] of loads) {
            if (dayZone.has(date)) spread += Math.pow(l - targetLoad, 2);
        }
        const score = incomplete * 1e6 + spread;
        if (!bestRun || score < bestRun.score) bestRun = { score, placed, loads, incomplete };
        if (incomplete === 0 && spread < 1) break;
    }

    const { placed } = bestRun;
    const days = availableDates.map((d) => ({
        date: d.date,
        dayName: d.dayName,
        visits: [],
        totalVisits: 0,
        bricks: [],
        areaLabel: dayZone.get(d.date)?.label || "",
    }));
    const byDate = new Map(days.map((d) => [d.date, d]));
    const scheduledByDoctor = new Map();
    for (const doc of preparedDoctors) {
        const combo = placed.get(doc._key) || [];
        scheduledByDoctor.set(doc._key, combo.length);
        combo.forEach((dt, i) => {
            const day = byDate.get(dt.date);
            day.visits.push({
                id: `${doc.id || doc.name}-${dt.date}-${i + 1}`,
                doctorId: doc.id,
                doctorKey: doc._key,
                doctorName: doc.name,
                specialty: doc.specialty || "",
                brick: doc.brick || "",
                area: doc.area || doc.brick || "",
                zone: doc._brick,
                date: dt.date,
                visitNumber: i + 1,
            });
            if (!day.bricks.includes(doc._brick)) day.bricks.push(doc._brick);
        });
    }
    days.forEach((d) => {
        d.totalVisits = d.visits.length;
        d.bricks = d.bricks.length > 1 ? d.bricks : undefined;
    });

    // تحذيرات خاصة بالتعضيمة
    const isAr = getEngineLang() !== "en";
    const warnings = [];
    const notices = [];
    const noDays = [];
    const short = [];
    for (const doc of order) {
        const have = eligible.get(doc._key).length;
        const got = (placed.get(doc._key) || []).length;
        if (got < doc._frequency) {
            short.push({ doc, have });
        }
        if (have === 0 && !noDays.includes(doc.brick || "")) noDays.push(doc.brick || "");
    }
    if (noDays.length) {
        warnings.push(
            isAr
                ? `مناطق فيها دكاترة ومفيش ليها أي يوم في التعضيمة (أو مفيش يوم يناسب أيام عمل دكاترتها): ${noDays.join("، ")}`
                : `Areas with doctors but no usable day in the area-day table: ${noDays.join(", ")}`
        );
    }
    const emptyAssigned = days.filter(
        (d) => d.areaLabel && d.visits.length === 0
    );
    if (emptyAssigned.length) {
        warnings.push(
            isAr
                ? `أيام متحددلها منطقة بس مفيهاش زيارات: ${emptyAssigned.map((d) => `${d.date} (${d.areaLabel})`).join(" ؛ ")}`
                : `Days with an assigned area but no visits: ${emptyAssigned.map((d) => `${d.date} (${d.areaLabel})`).join("; ")}`
        );
    }
    const unassigned = days.filter((d) => !d.areaLabel);
    if (unassigned.length) {
        warnings.push(
            isAr
                ? `${unassigned.length} يوم من غير منطقة في التعضيمة فاضيين من الزيارات: ${unassigned.map((d) => d.date).join("، ")}`
                : `${unassigned.length} day(s) with no area in the table were left empty: ${unassigned.map((d) => d.date).join(", ")}`
        );
    }
    const light = days.filter((d) => d.areaLabel && d.visits.length > 0 && d.visits.length < MIN_DAY_LOAD);
    if (light.length) {
        warnings.push(
            isAr
                ? `أيام أقل من ${MIN_DAY_LOAD} زيارات بسبب عدد دكاترة المنطقة: ${light.map((d) => `${d.date} (${d.areaLabel}): ${d.visits.length}`).join(" ؛ ")}`
                : `Days under ${MIN_DAY_LOAD} visits because of the area's doctor count: ${light.map((d) => `${d.date} (${d.areaLabel}): ${d.visits.length}`).join("; ")}`
        );
    }
    return { days, scheduledByDoctor, warnings, short, tt };
}
