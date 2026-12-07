# Medical Visit Planner

> **Personal project — not affiliated with Nerhadou International.**
> All demo data and screenshots use synthetic sample data only.

A React web app that plans a medical representative's monthly doctor visits: import a doctor list from Excel, set workdays and area groups, and generate a balanced visit plan that respects visit frequencies, area grouping, and a daily call-rate target.

**Live demo:** https://mostafa-98.github.io/Nerhadou-planner/

## Features

- **Excel import** — tolerant importer that accepts Arabic or English headers (many spellings), needs only name, area and frequency; skips total rows, parses Arabic-Indic digits, and names missing columns in its error messages.
- **Visit plan generation** — a planning engine (runs in a Web Worker) distributes visits across the plan period respecting each doctor's requested frequency, area groups (only compatible areas share a day), one area group per day, holidays and meetings, and a daily call-rate target. Reports honestly when constraints make the target unreachable.
- **Monthly plan & performance** — calendar view of the generated plan and per-doctor performance analysis.
- **Sales page** — upload a monthly "Sales By Client" export and the app works out the numbers itself: quantity per item, an item × territory matrix, editable monthly targets with achievement percentages, and Excel/print export.
- **Bilingual UI** — full Arabic/English interface with RTL/LTR switching, including engine messages and importer errors.
- **Light & dark themes**, responsive down to phone screens.
- **Private by design** — all data stays in the browser (localStorage); nothing is sent to a server.

## Sales page

Upload the monthly **Sales By Client** report (xlsx, xls or csv) on the Sales page. The page finds the header row itself and reads the columns by name — `Item Name`, `Territory Name`, `Quantity`, `Free Unit`, `Total Quantity` — so extra columns, a title row above the header, or a total row at the bottom do not break it. Everything is aggregated inside the browser.

Pick the territories you care about, search for an item, and choose whether the numbers count `Total Quantity` (quantity + free units) or `Quantity` only. The targets block is editable: change a target and the percentage next to it updates.

Example with synthetic data:

| Item | AREA A | AREA B | Total |
| --- | --- | --- | --- |
| PRODUCT A 20 FILM | 120 | 80 | 200 |
| PRODUCT B 10 FILM | 30 | 10 | 40 |

The file never leaves the device: it is parsed locally and the aggregated numbers are kept in this browser only.

## Tech

React + Vite, Web Workers for plan generation, SheetJS (xlsx) for Excel parsing, CSS custom properties for theming.

## Screenshots

| | |
| --- | --- |
| ![Dashboard (light, English)](docs/screenshots/dashboard-light.png) | ![Doctors (dark, English)](docs/screenshots/doctors-dark.png) |
| ![Dashboard (dark, Arabic/RTL)](docs/screenshots/dashboard-ar-dark.png) | ![Dashboard (phone)](docs/screenshots/dashboard-phone.png) |

## Run locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```
