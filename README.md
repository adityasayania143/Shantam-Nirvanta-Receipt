# Shantam Nirvanta – Tower C Automated Payment Receipt Management System

Complete full-stack automated maintenance payment receipt management system for **Shantam Nirvanta CO OP Housing Service Society Limited (Tower-C)**.

---

## Project Overview

![Project Overview](docs/images/01-project-overview.png)

---

## Exact Reference A4 Payment Receipt Output

Generated as crisp printable A4 Portrait PDFs via headless Playwright Chromium matching the official Tower-C society receipt layout:

![Generated Payment Receipt Sample](docs/images/05-receipt-sample.png)

---

## System Architecture & Technology Stack

![System Architecture and Tech Stack](docs/images/02-tech-stack-architecture.png)

---

## Database Schema & Security Design

![Database Schema and Security Design](docs/images/03-database-schema.png)

---

## Monthly 9-Step Workflow & REST API Reference

![Monthly Workflow and REST API](docs/images/04-workflow-and-api.png)

---

## Application Screenshots

### 1. Administrator Login
![Login Screen](docs/images/06-ui-login.png)

### 2. Society Dashboard & Analytics
![Society Dashboard](docs/images/07-ui-dashboard.png)

### 3. Generate Monthly Receipts (Excel Upload & Bulk PDF/ZIP)
![Generate Monthly Receipts](docs/images/08-ui-generate-receipts.png)

### 4. Receipt History, Revisions & Bulk Email Dispatch
![Receipt History](docs/images/09-ui-receipt-history.png)

### 5. Flat Management (with Share Certificate Number)
![Flat Management](docs/images/10-ui-flat-management.png)

### 6. Monthly Collection Reports
![Monthly Collection Reports](docs/images/11-ui-monthly-reports.png)

### 7. Builder Documents Vault (Password-Gated Admin Vault)
![Builder Documents Vault](docs/images/12-ui-builder-documents.png)

### 8. Administrator Settings & Live Template Preview
![Administrator Settings](docs/images/13-ui-settings.png)

### 9. Database Manager, Backup & Restore
![Database Manager Backup and Restore](docs/images/14-ui-backup-restore.png)

---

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
