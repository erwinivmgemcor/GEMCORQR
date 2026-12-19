# GEMCOR ERP — System Documentation

**Productivity Cup 2026 entry** · Reference: Memorandum GPI-HRD-45-26
**Release:** 1.6.0 · **Last updated:** 2026-12-18 · Every change is recorded in [CHANGELOG.md](CHANGELOG.md)
**System owner and developer:** Erwin Sister, Inventory Management Team, Greenmetal Electric Manufacturing Corp. (GEMCOR)

## 1. Executive Summary

GEMCOR ERP is an in-house, web-based inventory and operations system. It connects Procurement, Warehouse, Production, Finance and Management in one place for requests, receiving, stock, approvals and costing. Its guiding promise: **every stock movement, on record.**

The system is built and maintained in-house, runs on a Supabase (PostgreSQL) database, and works on desktop, tablet and phone as a Progressive Web App. Every department works on the same live data instead of separate copies.

**At a glance**

| Item | Detail |
|---|---|
| Screens (pages) | 55 |
| Source code | 135 JavaScript modules, 56 HTML pages, 25 stylesheets, about 108,000 lines |
| Server-side functions (RPC) | 62 |
| User roles | 12 (Warehouse, Production, Engineering, Logistics, QC, QCAS, HR, GPI-IVM, Procurement, Finance, Management, Dev) |
| Core documents | PRF, MRIF, MRR, MRS, CAPEX request, Accountability Form, Acknowledgement Receipt, Scrap Selling Form |
| Platform | Supabase Pro (PostgreSQL), GitHub Pages hosting, installable PWA with offline page |

**Headline results from live data (Dec 12–14, 2026)**

- **4,535** MRIF item lines on record, **97.1%** already served (4,403), with 53 unserved, 3 partial and 76 cancelled.
- **55** CAPEX requests filed in 2026, tracked from request to receipt, with **₱693,850.00** purchased so far and **78** accountability forms issued.
- Stock health is watched every minute: the warehouse alert banner shows out-of-stock or negative items (468), items below buffer (156), conflicts (21) and MRIF pending longer than 48 hours (8).
- Approvals and inventory counts are **paperless**: electronic signatures for CAPEX and PRF, and QR-scan counting with automatic variance review.

## 2. Problem Statement

The system was designed to remove specific, documented weaknesses in warehouse and request handling:

| Problem | How GEMCOR ERP answers it |
|---|---|
| Two staff could process the same MRIF or MRS at the same time | Request lock: the page shows "in process by …" and blocks the second person |
| A dropped connection could use up a document number without saving the document | Safe document numbering: number, document and items are saved as one unit |
| Changing an item's price could rewrite the cost of past transactions | Ledger Cost Freeze: past transactions keep their original cost |
| Edits and corrections without accountability | Audit trail: every edit, cancel and void records reason, user and time |
| Stock-outs and below-buffer items found too late | Stock and conflict alerts polled every minute, with banner, toast and sound |
| Hard-copy approvals that could be signed out of order | Electronic signatures in a fixed sequence: Department Manager, Asset Manager, Top Management |
| Paper count sheets and re-encoding | QR-scan inventory count that writes straight into the count list |
| Near-duplicate item codes inflating the catalog | Duplicate finder with preview and merge |
| Documents printed again without anyone knowing | Print log: a notice appears if the document was printed before |
| Information scattered between departments | One database as the single source of truth |

## 3. Objectives

The objectives are mapped to the focus areas named in the Productivity Cup memorandum.

| Focus area | What the system contributes |
|---|---|
| Productivity | Global search (Ctrl+K), bulk printing of many documents in one go, keyboard shortcuts, auto-filled forms, Excel/CSV import and export |
| Operational efficiency | Real-time alerts, replenishment list that shows items still needing a PRF, Warehouse KPI (turnaround, handling time, backlog), live dashboards |
| Quality | Insert-only stock ledger, all-or-nothing transactions, audit trail, cost freeze, inventory accuracy reporting |
| Safety | Buffer and out-of-stock alerts apply to every catalog item, including PPE codes, so protective equipment does not silently run out |
| Innovation | QR-based counting, paperless e-signature approvals, installable offline-aware app, in-system chat and ticketing |
| People engagement | Quick Guide tour for new users, in-app messages with document threads, problem-report tickets, online presence, a Break Room game |

## 4. System Overview

### 4.1 Technology

| Layer | Technology |
|---|---|
| Front end | HTML, CSS and JavaScript, Bootstrap 5, Bootstrap Icons |
| Charts and data | Chart.js, SheetJS (Excel), PapaParse (CSV) |
| Scanning | html5-qrcode (camera QR and barcode reading) |
| Back end | Supabase: PostgreSQL database, REST API and server-side functions |
| Hosting | GitHub Pages |
| App behaviour | Progressive Web App with service worker and offline page; connection watcher; 30-second presence heartbeat |

### 4.2 Architecture

The browser (or installed app) talks directly to Supabase. Requests that must be all-or-nothing (create MRIF, submit MRR, cancel PRF, approve a count) run as server-side functions inside the database, so a half-saved document cannot exist.

```mermaid
flowchart TD
    U["Users · 12 roles<br/>Warehouse · Production and requesters · Procurement · Finance · Management"] --> APP
    subgraph APP["GEMCOR ERP web app · installable PWA on GitHub Pages · 55 screens"]
        A1["Access guard<br/>role home pages, page access by role"]
        A2["QR scanning<br/>camera counts and item lookup"]
        A3["Live alerts<br/>stock, request and chat alerts with sound"]
        A4["Offline-aware<br/>service worker and connection watcher"]
    end
    APP -- "REST and RPC calls" --> DB
    subgraph DB["Supabase Pro · PostgreSQL · single source of truth"]
        D1["REST API<br/>direct calls from the browser"]
        D2["Server functions<br/>62 RPCs, saves are all or nothing"]
        D3["Stock ledger<br/>insert-only record of every movement"]
        D4["Audit and backup<br/>reason, user, time · 7-day daily backups"]
    end
```

### 4.3 Users and roles

| Role | Typical use |
|---|---|
| Warehouse | Full control: process MRIF/MRS, receive MRR, manage items, counts, CAPEX tracking |
| Production, Engineering, Logistics, QC | File own MRIF/MRS requests and follow them in My Requests |
| QCAS, HR, GPI-IVM | Request users; together with the roles above they can file CAPEX requests |
| Procurement | Works from receiving and PRF monitoring (item status opens once a PRF is fully approved) |
| Finance | Works from MRIF monitoring; views Scrap Monitoring (view only) |
| Management | Business-wide view, dashboards, approvals (the IVM Head and Plant Manager sign PRFs here) |
| Dev (IT) | Technical and administration pages |

Each role lands on its own home page, and an access guard restricts pages by role.

## 5. Module Catalog

### 5.1 Requests and documents

| Module | Purpose |
|---|---|
| MRIF — Issuance | Request and issue materials, with JO or manual (no JO); verify and edit quantities, correct items, cancel with reason, bulk print |
| MRR — Receiving | Record received materials, with JO-less manual entry, edit and void with reason, transmittal numbers |
| MRS — Returns | Return materials to the warehouse, verification step, cancel with reason |
| Replenishment and PRFs | List of items needing purchase, PRF creation with the requestor's e-signature (now or later on a tablet, page Sign PRF), paperless Head and Plant Manager approval, emergency PRF (E-PRF) with acknowledgement |
| All Requests | One list of every document with status. Pending requests filed in the last 48 hours are pinned to the top of "Latest first" with a green NEW tag, so Warehouse sees them at once |
| My Requests | Requester's own dashboard |
| Edit Requests | Permission workflow for changing submitted documents |
| SOF Tracker and Project Costing | Track SOFs and compute cost per JO or SOF (MRIF issued minus MRS returned). In the SOF allocation window, tick items and press Create MRIF to open the MRIF form already filled in |
| Operations Floor | Live view of who is working on what, from requests, locks and print log |

### 5.2 Inventory

| Module | Purpose |
|---|---|
| Item Catalog | Add, edit, rename codes, merge duplicates, bulk import, bulk price update |
| Stock Monitor | Live stock with alerts, stock allocation and duplicate finder |
| Inventory Count | QR-scan counting: cycle, spot and full count, review and approval |
| Barcode Generator | Create item QR and barcode labels |

### 5.3 Monitoring and reports

| Module | Purpose |
|---|---|
| Management Dashboard | Where the company's money sits and what to do about it, with ratio settings |
| Warehouse KPI | Requests received and completed, average turnaround, handling time, open backlog, per staff |
| Weekly Monitoring, MRIF / MRR / MRS Monitoring, PRF Monitor | Day-to-day tracking of every document type |
| Item In & Out, Monthly Movement, Usage Entry and Trend | Movement and consumption analysis; usage feeds buffer stock and classification |
| Aging Monitor | How long current stock has been sitting, by receipt date (FIFO layers) |
| Imported Items, Hot Dipped Monitoring | Special flows: imported shipments, and items sent to and returned from a supplier |
| Catmon Plant Monitoring | SOF dashboard: where each SOF is in the production pipeline |
| Asset Management | Fixed asset register by value |
| CAPEX and Accountability | Capital expenditure requests, approvals, procurement tracking and accountability forms |
| AR (Acknowledgement Receipt) | Issue and track acknowledgement receipts |
| Scrap Monitoring | Scrap selling with a printable Scrap Selling Form, including a bending cost line (number of bends × rate per bend) for scrap that the buyer has bent. Warehouse enters the AR No. for each sale; Finance has view-only access |
| Process History | Log of all warehouse activity |

### 5.4 Administration and support

| Module | Purpose |
|---|---|
| User Management | Create and manage users and roles |
| Supabase Admin Console and System Health | Inspect tables, connection status and performance without leaving the system |
| Messages | In-app chat with document threads |
| Tickets | Report a problem or request a change from any page |
| System Documentation | This documentation and the change log, viewable, downloadable and printable inside the system (Help menu, admin access) |
| About and Quick Guide | Process flows, FAQs, feature list and guided tour |

## 6. Innovation Highlights

### 6.1 Paperless CAPEX approval with electronic signatures

A CAPEX request moves through a fixed chain: **Department Manager (Checked By), then Asset Manager (Noted By), then Top Management (Approved By).**

```mermaid
flowchart TD
    R["Requester files and e-signs<br/>CRF number assigned in sequence"] --> D["Department Manager signs<br/>Checked By"]
    D --> A["Asset Manager signs<br/>Noted By, after Department Manager"]
    A --> T["Top Management signs<br/>Approved By, after Asset Manager"]
    T --> FA["Fully approved<br/>status moves to Approved"]
    FA --> W["Warehouse tracks the purchase<br/>PRF, PO, receiving, release"]
    W --> AF["Accountability Form issued"]
    D -. reject .-> X["Rejected<br/>reason recorded, request stops"]
    A -. reject .-> X
    T -. reject .-> X
```

- The requester draws an e-signature when filing; it is required and cannot be changed afterwards.
- Each approver signs on screen. The Asset Manager cannot sign before the Department Manager, and Top Management cannot sign before the Asset Manager. A database rule enforces this order as well as the screen.
- Signatures are stored with the request and printed on the CAPEX form above each printed name.
- Once submitted, the requester cannot edit the request. An approver whose turn it is may edit, and doing so voids earlier signatures so no one signs content they did not see.
- CRF numbers are sequential: a deleted request that nobody signed gives its number back.
- After full approval, warehouse tracks PRF, PO, receiving, release and accountability forms.

### 6.2 Paperless PRF approval with electronic signatures

A PRF moves through a fixed chain: **Requestor (Prepared By), then IVM Head (Noted By), then Plant Manager (Approved By).**

```mermaid
flowchart TD
    R["Requestor creates the PRF<br/>and e-signs now, or later on a tablet"] --> H["IVM Head signs<br/>Noted By"]
    H --> P["Plant Manager signs<br/>Approved By, after the Head"]
    P --> A["Fully approved<br/>Procurement and Warehouse can process items"]
    H -. reject .-> X["Rejected<br/>reason recorded"]
    P -. reject .-> X
    X --> S["Resubmit (edit items if needed)<br/>returns to the Head"]
    S --> H
```

- The requestor draws an e-signature when creating the PRF, or skips it and signs later on a tablet (page **Sign PRF**, which lists the requestor's unsigned PRFs and shows the items being signed). The IVM Head cannot sign until the requestor has.
- Each approver signs on screen and sees a bell alert when it is their turn. The Plant Manager cannot sign before the Head; a database rule enforces this order as well as the screen.
- Signatures are stored with the PRF and printed above each printed name; the names come from the people who actually signed. An unapproved PRF prints a "for approval" notice.
- Item status on a PRF cannot be changed until it is fully approved (one switch in `prf-approval.js`).
- Editing the items of a signed PRF voids the Head and Plant Manager signatures and returns it to the Head.
- Every decision (signed, approved, rejected, reset) is logged with user, time and comment in `erp_prf_approvals`.
- The Head and Plant Manager are set by an administrator or Dev (**Set approvers** in PRF Monitor); until set, only an administrator can sign that step.
- PRFs created before this release are marked approved (legacy) and are not asked for e-signatures.
- Canceled PRFs are ignored by the approval chain (no badge, no signature needed). In PRF Monitor, canceled PRFs and items are hidden by default; the Status filter can show them.

### 6.3 QR-based inventory count

- Three count types: **Cycle** (by category), **Spot** (specific items), **Full** (all items), each snapshotted from the item catalog.
- Staff scan the item QR; the quantity form opens and the camera pauses so the quantity cannot be disturbed. Manual entry is also supported.
- Every counted item lands directly in the scanned list, with live variance against system stock.
- The count is submitted for review and approved by an administrator, which adjusts stock.
- On a Full Count, items that were not counted can be set to zero in one step before submission.

### 6.4 Real-time warehouse alerts

Stock and conflict alerts are polled every minute and appear as a banner on every page, with toast and sound when an item newly goes out of stock, falls below buffer or conflicts. A separate check flags MRIF numbers that were used but have no saved document, so gaps are investigated before they are voided.

### 6.5 Data integrity by design

Insert-only stock ledger (each movement recorded once), all-or-nothing transactions, safe document numbering, request locks, ledger cost freeze, and an audit trail with reason, user and timestamp for every correction.

### 6.6 Productivity tools built in

Global search (Ctrl+K), bulk print with one preview, an already-printed notice, notification sound and desktop alerts, chat alerts with quick reply, online presence, keyboard shortcuts, a guided tour for new users and a Tickets button on every page.

### 6.7 Standard printable forms

MRIF, MRR, MRS, PRF, CAPEX (F-PUR-003b), Accountability Form (F-IVM-006), Acknowledgement Receipt and the Scrap Selling Form print from the system in company format. The Scrap Selling Form prints on the top half of a whole bond paper, with only the rows that have values. The PRF also prints only the rows that have items, carries the e-signatures, and continues on a second page (headings repeated) when it has more than 30 items.

## 7. Core Process Flows

**Materials request to issuance (MRIF)**

1. Requester files an MRIF (with JO or manual) from New MRIF, or ticks the items in the SOF Tracker and presses Create MRIF, which opens the same form with the SOF, client and items already filled in (quantity = remaining allocation) for the requester to check and submit.
2. Warehouse is alerted by sound and banner and opens the request; a lock prevents double processing.
3. Warehouse verifies and edits quantities, then submits; stock is deducted through the ledger.
4. Status moves to Completed or Partial; remarks stay blank unless a person types one.

**Purchase to receiving (PRF and MRR)**

1. Replenishment lists items below buffer that still need a PRF.
2. Warehouse creates the PRF and the requestor signs on screen.
3. The IVM Head, then the Plant Manager, sign on screen; either can reject with a reason.
4. Once fully approved, Procurement works the PRF, with emergency E-PRF acknowledgement when urgent.
5. Warehouse records the MRR on receipt; stock increases through the ledger at the stated cost.

**CAPEX request**

1. Requester files and signs. The CRF number is assigned in sequence.
2. Department Manager, Asset Manager and Top Management sign in order.
3. Warehouse records PRF, PO, receiving and release; the status follows the work: Approved, For Procurement, Ordered, Delivered.
4. An Accountability Form is issued to the end user.

**Scrap sale (SSF and AR No.)**

1. Warehouse records the Scrap Selling Form (buyer, scrap lines, optional bending cost, disposed by, approved by).
2. After payment, Warehouse attaches the AR No. and the name of who received the payment using **Attach AR**.
3. The sales list shows Pending until an AR No. is attached; the printed form shows the AR No. and the receiver. Finance can view the sales but cannot edit them.

**Inventory count**

1. Create a count (Cycle, Spot or Full) and snapshot the items.
2. Scan items and enter quantities; review variances live.
3. Submit; an administrator approves or rejects; approval adjusts stock.

## 8. Data Integrity, Security and Continuity

**Controls in place**

- Role-based access guard and role home pages.
- Reasons required for cancel, void, reject and correction.
- Database rules for approval order and e-signature presence on CAPEX and PRF.
- Supabase Pro: automatic daily backups kept for 7 days, with Point-in-Time Recovery available as an add-on.
- Offline-aware app with connection watcher, plus System Health and an admin console for monitoring.

**Hardening plan**

- Move to per-user database authentication so access rules can follow each person.
- Enforce multi-factor authentication on the Supabase organization and SSL on database connections.
- Enable Point-in-Time Recovery around year-end counting and keep a scheduled off-site backup.
- Review access policies on every table with the Security Advisor.

## 9. System in Numbers

| Measure | Value | As of |
|---|---|---|
| Screens | 55 | 2026-12-14 |
| Lines of code | about 108,000 | 2026-12-14 |
| Server-side functions | 62 | 2026-12-14 |
| MRIF item lines | 4,535 | 2026-12-12 |
| Served / Unserved / Partial / Cancelled | 4,403 / 53 / 3 / 76 | 2026-12-12 |
| CAPEX requests (2026) | 55 | 2026-12-14 |
| CAPEX purchased amount | ₱693,850.00 | 2026-12-14 |
| Accountability forms | 78 (76 active) | 2026-12-14 |
| Warehouse alerts | 468 out of stock or negative, 156 below buffer, 21 conflicts, 8 MRIF pending over 48 hours | 2026-12-12 |

Figures were read from live system screens and should be refreshed right before presenting.

## 10. Expected Outcomes and Measurement Plan

The system already records the timestamps needed to prove improvement. Baselines must come from the department.

| KPI | What it shows | Source in the system | Baseline |
|---|---|---|---|
| Request turnaround | Time from MRIF/MRS request to completed | Warehouse KPI | To be supplied |
| Handling time | Time from opening a request to submitting | Warehouse KPI | To be supplied |
| CAPEX approval lead time | Filed to fully approved, per approver | CAPEX stage timestamps | To be supplied |
| Count duration and accuracy | Hours per count and variance | Inventory Count and accuracy report | To be supplied |
| Early stock-out detection | Items flagged before they run out | Stock alerts | To be supplied |
| Documents handled digitally | MRIF, MRR, MRS and CAPEX per month | Process History | To be supplied |
| Corrections with documented reason | Share of voids and edits with reason | Audit trail | To be supplied |

**Expected outcomes:** faster request and approval cycles, fewer lost or duplicated documents, earlier action on shortages, shorter and more accurate counts, and a complete audit trail without paper.

## 11. Roadmap

- Per-user database authentication.
- Notify the next CAPEX approver automatically (PRF approvers are already notified).
- Point-in-Time Recovery and scheduled off-site backups.
- Database-level locking of submitted CAPEX content.

## 12. How This Documentation Is Maintained

This documentation is part of the system. It lives in the repository next to the code and is viewable in the ERP under **Help → System Documentation** (admin access), where it can also be downloaded or printed to PDF.

| File | Purpose |
|---|---|
| `GEMCORERP/docs/SYSTEM_DOCUMENTATION.md` | This document |
| `GEMCORERP/docs/CHANGELOG.md` | Dated record of every change: what changed, why it matters, which files, which SQL to run |
| `GEMCORERP/system-docs.html`, `system-docs.js` | The in-system viewer |

**Policy:** every change or addition to the system adds an entry to `CHANGELOG.md` and updates the affected sections above, and the release number and "Last updated" date at the top. A new feature raises the release by 0.1 and a fix by 0.01. The files in `docs/` are uploaded to GitHub together with the code, so the documentation always matches what is deployed.

## Appendix A — Glossary

| Term | Meaning |
|---|---|
| MRIF | Document used to request and issue materials from the warehouse |
| MRR | Document recording materials received |
| MRS | Document returning materials to the warehouse |
| PRF / E-PRF | Purchase requisition; emergency version. Approved on screen by the IVM Head and the Plant Manager |
| CAPEX / CRF | Capital expenditure request; its request number |
| AF | Accountability Form issued for an item to an end user |
| SOF / JO | Sales order form; job order |
| SSF | Scrap Selling Form |
| RPC | A function that runs inside the database |
| PWA | Web app that can be installed and works with weak connections |

## Appendix B — Document Numbering

| Document | Format | Example |
|---|---|---|
| CAPEX request | year-0000, sequential per year | 26-0077 |
| PRF | PRF#year-number | PRF#26-1185 |
| MRIF | number-department | MRIF0022981-busbarring |
| SOF | bare number | 13440 |
