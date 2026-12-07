import { parseSalesFile } from "../utils/salesAnalytics";

// Parsing a full-month Sales By Client sheet (tens of thousands of rows) takes
// a few seconds. Doing it here keeps the page responsive and lets the UI show
// a progress state instead of freezing.
self.onmessage = (event) => {
    const { buffer, fileName } = event.data || {};

    try {
        const result = parseSalesFile(buffer, fileName);
        self.postMessage({ ok: true, result });
    } catch (error) {
        self.postMessage({
            ok: false,
            error: error?.message || "error",
        });
    }
};
