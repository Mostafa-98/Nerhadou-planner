import * as XLSX from "xlsx";

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function matrixAoA(payload) {
    const { rows, territories, language, basis } = payload;
    const ar = language === "ar";
    const itemHeader = ar ? "الصنف" : "Item";
    const totalHeader = ar ? "الإجمالي" : "Total";
    const head = [itemHeader, ...territories, totalHeader];

    const body = rows.map((row) => [
        row.name,
        ...territories.map((territory) => {
            const cell = row.byTerritory.get(territory);
            return cell ? (basis === "quantity" ? cell[3] : cell[2]) : 0;
        }),
        row.value,
    ]);

    const totals = [
        ar ? "الإجمالي" : "Total",
        ...territories.map((territory) =>
            rows.reduce((sum, row) => {
                const cell = row.byTerritory.get(territory);
                return sum + (cell ? (basis === "quantity" ? cell[3] : cell[2]) : 0);
            }, 0)
        ),
        rows.reduce((sum, row) => sum + row.value, 0),
    ];

    return { head, body, totals };
}

export function exportSalesToExcel(payload) {
    const { targetRows, totals, language, month, basis } = payload;
    const ar = language === "ar";
    const { head, body, totals: matrixTotals } = matrixAoA(payload);

    const targetSheet = XLSX.utils.aoa_to_sheet([
        [ar ? "المنتج" : "Product", ar ? "العلب" : "Boxes", ar ? "التارجت" : "Target", ar ? "النسبة" : "%"],
        ...targetRows.map((row) => [
            row.label,
            row.boxes,
            row.target,
            row.target > 0 ? Number(((row.boxes / row.target) * 100).toFixed(1)) : 0,
        ]),
        [],
        [ar ? "النسبة الموزونة" : "Weighted %", Number(totals.weighted.toFixed(1))],
        [ar ? "النسبة بالعدد" : "Count %", Number(totals.count.toFixed(1))],
    ]);
    targetSheet["!cols"] = [{ wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 10 }];

    const matrixSheet = XLSX.utils.aoa_to_sheet([head, ...body, matrixTotals]);
    matrixSheet["!cols"] = [
        { wch: 34 },
        ...payload.territories.map(() => ({ wch: 16 })),
        { wch: 12 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
        workbook,
        targetSheet,
        ar ? "الأهداف" : "Targets"
    );
    XLSX.utils.book_append_sheet(
        workbook,
        matrixSheet,
        ar ? "المصفوفة" : "Matrix"
    );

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
    const { targetRows, totals, language, month, basis } = payload;
    const ar = language === "ar";
    const { head, body, totals: matrixTotals } = matrixAoA(payload);
    const title = ar ? "تقرير البيع" : "Sales Report";
    const basisLabel =
        basis === "quantity"
            ? ar ? "الكمية فقط" : "Quantity only"
            : ar ? "الكمية الإجمالية (كمية + مجاني)" : "Total quantity (qty + free)";

    const cell = (value, tag) => `<${tag}>${escapeHtml(value)}</${tag}>`;
    const rowsHtml = [head, ...body, matrixTotals]
        .map(
            (row, index) =>
                `<tr class="${index === body.length + 1 ? "total" : ""}">${row
                    .map((value) => cell(value, "td"))
                    .join("")}</tr>`
        )
        .join("\n");

    const targetsHtml = targetRows
        .map(
            (row) =>
                `<tr>${cell(row.label, "td")}${cell(row.boxes, "td")}${cell(
                    row.target,
                    "td"
                )}${cell(`${row.pct.toFixed(1)}%`, "td")}</tr>`
        )
        .join("\n");

    const html = `<!DOCTYPE html>
<html lang="${ar ? "ar" : "en"}" dir="${ar ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; margin: 24px; color: #17293e; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 22px 0 8px; }
  p { margin: 0 0 16px; color: #5b6b7f; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 8px; }
  th, td { border: 1px solid #d5dee8; padding: 5px 7px; text-align: ${ar ? "right" : "left"}; }
  th { background: #eef3f9; }
  tr.total td { background: #eef3f9; font-weight: 700; }
  @media print { body { margin: 8mm; } }
</style>
</head>
<body>
<h1>${title}</h1>
<p>${escapeHtml(month || "")} &middot; ${escapeHtml(basisLabel)} &middot; ${payload.territories.length} ${ar ? "منطقة" : "territories"}</p>
<h2>${ar ? "الأهداف" : "Targets"}</h2>
<table>
<thead><tr><th>${ar ? "المنتج" : "Product"}</th><th>${ar ? "العلب" : "Boxes"}</th><th>${ar ? "التارجت" : "Target"}</th><th>${ar ? "النسبة" : "%"}</th></tr></thead>
<tbody>${targetsHtml}</tbody>
</table>
<p>${ar ? "النسبة الموزونة" : "Weighted"}: ${totals.weighted.toFixed(1)}% &middot; ${ar ? "بالعدد" : "Count"}: ${totals.count.toFixed(1)}%</p>
<h2>${ar ? "الصنف × المنطقة" : "Item x Territory"}</h2>
<table>
<thead><tr>${head.map((value) => `<th>${escapeHtml(value)}</th>`).join("")}</tr></thead>
<tbody>${rowsHtml}</tbody>
</table>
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
