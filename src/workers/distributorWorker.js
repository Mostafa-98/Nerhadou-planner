import { parseDistributorFile } from "../utils/distributorSales.js";

// A distributor sheet is 6-7 MB and ten thousand rows, so it is read here
// rather than on the page thread: the upload spinner keeps moving while the
// worker chews through the file.
self.onmessage = (event) => {
  const { buffer, fileName, supervisorName } = event.data || {};

  try {
    const result = parseDistributorFile(buffer, fileName, { supervisorName });
    self.postMessage({ ok: true, result });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error?.message || "error",
    });
  }
};
