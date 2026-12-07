import * as XLSX from "xlsx";

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function sourceSheet(payload, source) {
    const { basis, language } = payload;
    const ar = language === "ar";
    const areas = source.areas;
    const head = [ar ? "الصنف" : "Item", ...areas, ar ? "الإجمالي" : "Total"];
    const body = source.rows.map((row) => [
        row.name,
        ...areas.map((area) => {
            const cell = row.byArea.get(area);
            return cell ? (basis === "quantity" ? cell[3] : cell[2]) : 0;
        }),
        row.value,
    ]);
    const totals = [
        ar ? "الإجمالي" : "Total",
        ...areas.map((area) =>
            source.rows.reduce((sum, row) => {
                const cell = row.byArea.get(area);
                return sum + (cell ? (basis === "quantity" ? cell[3] : cell[2]) : 0);
            }, 0)
        ),
        source.rows.reduce((sum, row) => sum + row.value, 0),
    ];
    return { head, body, totals };
}

function summaryRows(payload) {
    const ar = payload.language === "ar";
    const head = [
        ar ? "المنتج" : "Product",
        ...payload.sources.map((source) => source.name),
        ar ? "الملفات" : "Files",
        ar ? "إضافي" : "Extras",
        ar ? "البلك" : "Bulk",
        ar ? "الإجمالي" : "Total",
        ar ? "التارجت" : "Target",
        ar ? "النسبة" : "%",
    ];
    const body = payload.summary.map((row) => [
        row.label,
        ...row.perSource,
        row.boxes,
        row.extra || 0,
        Number((row.bulkValue || 0).toFixed(1)),
        Number((row.total ?? row.boxes).toFixed(1)),
        row.target,
        Number(row.pct.toFixed(1)),
    ]);
    const totals = [
        ar ? "الإجمالي" : "Total",
        ...payload.sources.map((_, index) =>
            payload.summary.reduce((sum, row) => sum + row.perSource[index], 0)
        ),
        payload.summary.reduce((sum, row) => sum + row.boxes, 0),
        payload.summary.reduce((sum, row) => sum + (row.extra || 0), 0),
        Number(
            payload.summary
                .reduce((sum, row) => sum + (row.bulkValue || 0), 0)
                .toFixed(1)
        ),
        payload.summary.reduce((sum, row) => sum + (row.total ?? row.boxes), 0),
        payload.summary.reduce((sum, row) => sum + row.target, 0),
        Number(payload.totals.count.toFixed(1)),
    ];
    return { head, body, totals };
}

export function exportSalesToExcel(payload) {
    const { language, totals, month, basis } = payload;
    const ar = language === "ar";
    const summary = summaryRows(payload);
    const workbook = XLSX.utils.book_new();

    const summarySheet = XLSX.utils.aoa_to_sheet([
        summary.head,
        ...summary.body,
        [],
        summary.totals,
        [],
        [ar ? "النسبة الموزونة" : "Weighted %", Number(totals.weighted.toFixed(1))],
        [ar ? "النسبة بالعدد" : "Count %", Number(totals.count.toFixed(1))],
    ]);
    summarySheet["!cols"] = [
        { wch: 24 },
        ...payload.sources.map(() => ({ wch: 22 })),
        { wch: 10 },
        { wch: 9 },
        { wch: 9 },
        { wch: 12 },
        { wch: 10 },
        { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(
        workbook,
        summarySheet,
        ar ? "الأهداف" : "Targets"
    );

    payload.sources.forEach((source, index) => {
        const sheet = sourceSheet(payload, source);
        const worksheet = XLSX.utils.aoa_to_sheet([sheet.head, ...sheet.body, sheet.totals]);
        worksheet["!cols"] = [
            { wch: 38 },
            ...source.areas.map(() => ({ wch: 16 })),
            { wch: 12 },
        ];
        const name = `${index + 1}-${source.format}`.slice(0, 31);
        XLSX.utils.book_append_sheet(workbook, worksheet, name);
    });

    const fileName = `sales-${month || "summary"}-${basis}.xlsx`;
    const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const mime =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const blob = new Blob([buffer], { type: mime });
    const file =
        typeof File === "function"
            ? new File([blob], fileName, { type: mime })
            : null;
    const isTouch =
        typeof navigator !== "undefined" &&
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");

    if (isTouch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: fileName }).catch(() => {});
        return;
    }

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    setTimeout(() => {
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
    }, 4000);
}

export function printSalesToPdf(payload) {
    const { language, totals, month, basis } = payload;
    const ar = language === "ar";
    const summary = summaryRows(payload);
    const title = ar ? "تقرير البيع" : "Sales Report";
    const basisLabel =
        basis === "quantity"
            ? ar ? "الكمية فقط" : "Quantity only"
            : ar ? "الكمية الإجمالية" : "Total quantity";

    const cell = (value, tag) => `<${tag}>${escapeHtml(value)}</${tag}>`;
    const tableHtml = (head, body, footer) =>
        `<table><thead><tr>${head.map((value) => `<th>${escapeHtml(value)}</th>`).join("")}</tr></thead>
<tbody>${body
            .map((row) => `<tr>${row.map((value) => cell(value, "td")).join("")}</tr>`)
            .join("\n")}</tbody>
<tfoot><tr class="total">${footer.map((value) => cell(value, "td")).join("")}</tr></tfoot></table>`;

    const detail = payload.sources
        .map((source) => {
            const sheet = sourceSheet(payload, source);
            return `<h2>${escapeHtml(source.name)}</h2>${tableHtml(sheet.head, sheet.body, sheet.totals)}`;
        })
        .join("\n");

    const html = `<!DOCTYPE html>
<html lang="${ar ? "ar" : "en"}" dir="${ar ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; margin: 24px; color: #17293e; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 14px; margin: 20px 0 8px; }
  p { margin: 0 0 14px; color: #5b6b7f; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 10px; }
  th, td { border: 1px solid #d5dee8; padding: 5px 7px; text-align: ${ar ? "right" : "left"}; }
  th { background: #eef3f9; }
  tr.total td { background: #eef3f9; font-weight: 700; }
  @media print { body { margin: 8mm; } }
</style>
</head>
<body>
<h1>${title}</h1>
<p>${escapeHtml(month || "")} &middot; ${escapeHtml(basisLabel)}</p>
${tableHtml(summary.head, summary.body, summary.totals)}
<p>${ar ? "النسبة الموزونة" : "Weighted"}: ${totals.weighted.toFixed(1)}% &middot; ${ar ? "بالعدد" : "Count"}: ${totals.count.toFixed(1)}%</p>
${detail}
<p>${ar ? "مشروع شخصي — غير تابع لشركة نيرهادو إنترناشيونال" : "Personal project — not affiliated with Nerhadou International"}</p>
<script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) return false;
    win.document.write(html);
    win.document.close();
    return true;
}
