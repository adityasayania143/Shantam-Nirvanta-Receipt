# Shantam Nirvanta – Tower C Payment Receipt Management System

Complete full-stack automated maintenance payment receipt management system for **Shantam Nirvanta CO OP Housing Service Society Limited (Tower-C)**.

## Features
- **Exact Reference Receipt Design (A4 Portrait PDF)**: Rounded pink/magenta borders, circular Tower-C crest logo, `PAYMENT RECEIPT` banner with slanted stripes, aligned fields, Indian Rupee formatting & amount-in-words (thousands, lakhs, crores), Cash/Cheque/Online checkboxes, decorative apartment skyline + trees, `Thank You` with smiley icon, and Authorised Signatory / Treasurer section.
- **Monthly Excel Workflow**: Drag-and-drop `.xlsx` / `.xls` upload, auto-header detection + custom column mapping, duplicate & missing-field validation, inline correction/exclusion, live preview, and one-click bulk generation (`Receipt_XXXX_Flat_YYY_Month_Year.pdf`, `Month_Year_All_Receipts.zip`, `Month_Year_Receipt_Report.xlsx`).
- **Permanent SQLite Database**: Persistent local storage (`data/shantam_nirvanta.db`) with sequential 4-digit receipt numbering (`0001`, `0002`, ...), flat management (including Share Certificate Number), monthly reports, audited revisions (never silently overwriting original receipts), email dispatch tracking, password-gated Builder Documents vault, and verified `.db` backup & restore.
- **Admin Security & Dark/Light Mode**: Password-protected administrator authentication with multi-admin management and Light/Dark UI theme.

## Installation & Startup

```powershell
# 1. Install backend & frontend dependencies
npm install
npm --prefix client install

# 2. Build the React frontend
npm run build

# 3. Start the application
npm start
```

Open **http://localhost:3001** in your browser.

For development mode (with Vite hot reload):
```powershell
# Terminal 1
npm run dev:server

# Terminal 2
npm run dev:client
```

## Automated E2E Tests
```powershell
npm test
```
