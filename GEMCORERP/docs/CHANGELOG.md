# GEMCOR ERP — Change Log

Every change or addition to the system is recorded here, newest first. Each entry lists what changed, why it matters, the files to upload, and any SQL to run in the Supabase SQL Editor. Release numbers: a new feature raises the release by 0.1, a fix by 0.01. IDs (CL-nnn) are permanent.

## [1.6.0] - 2026-12-18

### Added
- **CL-020 · Select items in the SOF Tracker and create the MRIF in one step.** In the SOF Allocation Details window, every item that still has a remaining quantity now has a checkbox (plus a select-all box in the header). A bar appears with the number of items picked and **Create MRIF**. One click opens the MRIF form with the SOF, client, project and the picked items already filled in, each with quantity = remaining allocation. The requester checks the quantities, removes what is not needed, and presses Submit; nothing is created until then.
  - Uses the **MRIF (with JO)** form when the SOF has a JO No. (the JO is looked up automatically), and the **MRIF (manual)** form when it has none.
  - Fully served items cannot be picked. Items that already have a pending MRIF are counted in the bar as a reminder, but can still be picked.
  - Production keeps its read-only SOF Tracker: picking items only carries them to the MRIF form, which Production was already allowed to use. No role or permission was changed. Procurement, Finance, HR and GPIIVM do not see the checkboxes.
  - The hand-over is single-use and expires after 30 minutes, so refreshing the MRIF form does not add the items again.
  - Files: `sof-tracker.js`, `mrif-prefill.js` (new), `new-mrif.html`, `new-mrif-manual.html`
  - SQL: none.

## [1.5.5] - 2026-12-17

### Changed
- **CL-019 · The printed PRF shows only the rows that have items, and the signatures always print.** The form no longer pads to 30 blank rows. The page grows with the number of items and the Prepared / Noted / Approved By block follows right after the table, so nothing is cut off at the bottom (this was clipping the signature lines and captions on an E-PRF with its banner). A PRF with more than 30 items now continues on a second page with the column headings repeated and the signatures on the last page; before, rows past the page were hidden. Checked by rendering 1, 5, 30 and 40 items, with and without the E-PRF banner: every item row prints and the signature block is complete.
  - Files: `prf-print.js`
  - SQL: none.

## [1.5.4] - 2026-12-17

### Fixed
- **CL-018 · Printed PRF cut off the name, line and caption under "Prepared By / Noted By / Approved By".** The e-signature layout added about 0.16 in of height to a form whose page height is fixed, so on a full form (especially an E-PRF with its banner) the signature area was pushed past the bottom of the page and clipped. The signature block now takes exactly the same height as before: the signature image is drawn over the printed name, and the "FOR APPROVAL - not valid until signed" note sits in the top-right corner outside the layout. Checked by rendering legacy, pending and fully approved forms: the signature lines and captions sit at the same position in all three.
  - Files: `prf-print.js`
  - SQL: none.

## [1.5.3] - 2026-12-17

### Changed
- **CL-017 · Canceled PRFs and items are hidden by default in PRF Monitor.** Both tabs (By PRF and By Item) now leave out canceled records unless asked, so the list shows only live work. A line under the filters says how many canceled PRFs and items are hidden, with an **Ipakita** link. The Status filter has a new option **All incl. Canceled**; choosing **Canceled** shows only canceled. **Clear** returns to the default. The KPI cards still count canceled items.
  - Files: `prf-monitor.js`, `prf-monitor.html`
  - SQL: none.

### Fixed
- **Canceled PRFs still showed "Sign needed (you)" and counted as waiting for approval.** Canceled PRFs now show no approval badge or buttons, are no longer counted in the approvals bar or the "Waiting for approval" filter, and the details panel just says they are canceled.
  - Files: `prf-approval.js`
  - SQL: none.

## [1.5.2] - 2026-12-17

### Fixed
- **CL-016 · Create PRF failed with "reqSig is not defined".** The requestor-signature check from 1.5.0 had been placed in the wrong function (the on-screen plan preview, `rpRenderPrfPlan`) instead of the one that creates the PRF (`rpSubmitPrf`). Result: Create PRF / Create E-PRF stopped with an error, and the "no signature yet" confirmation could pop up each time the window refreshed. The check now runs once, in `rpSubmitPrf`, before the PRF is created. Signing now or later on the tablet works as described in CL-015.
  - Files: `replenishment.js`
  - SQL: none.

## [1.5.1] - 2026-12-17

### Added
- **CL-015 · Sign PRF on a tablet.** The requestor can now create a PRF on the computer, skip the signature, and sign later on a tablet. A new page **Sign PRF** (`prf-sign.html`, menu for Warehouse, Management and Dev) lists the PRFs still waiting for the requestor's signature, shows the items being signed, and opens a large signature pad for finger or stylus. The IVM Head cannot sign until the requestor has.
  - PRFs without a requestor signature show **Sign needed (you)** to the requestor and **Waiting: Requestor signature** to everyone else; the PRF Monitor bar links to the tablet page; a bell alert reminds the requestor.
  - Signing for someone else asks for confirmation first.
  - Files: `prf-sign.html` (new), `prf-sign.js` (new), `prf-approval.js`, `replenishment.html`, `replenishment.js`, `erp-nav.js`, `notifications.js`, `notif-alerts.js`
  - SQL: none. Nothing to run if `prf-approval.sql` (CL-014) was already run.

### Fixed
- **Create PRF window had no visible Close or Create button.** The signature box sat outside the scrolling part of the window and was drawn far too large on wide screens, pushing the footer off the screen. It now sits inside the scrolling body at a fixed, compact size (max height 200 px), so Close, Save Draft and Create PRF are always reachable.
- **The signature was mandatory when creating a PRF.** It is now optional on the computer (a confirmation explains that the PRF will wait for the requestor's signature).

## [1.5.0] - 2026-12-16

### Added
- **CL-014 · Paperless PRF approval with electronic signatures.** A PRF now moves through a fixed chain: **Requestor (Prepared By) e-signs when creating the PRF, then the IVM Head (Noted By), then the Plant Manager (Approved By)**. The order cannot be skipped: a database rule refuses a Head signature without the requestor's, a Plant Manager signature without the Head's, and an Approved status without both.
  - **Create PRF (Replenishment):** new signature box; the PRF cannot be created without it. If the signature fails to save, PRF Monitor offers **Sign as Requestor**.
  - **PRF Monitor:** approval badge on every PRF (Waiting: IVM Head, Waiting: Plant Manager, For your signature, Approved, Rejected), an approvals bar with **Set approvers** (admin / Dev), a new **Approvals** filter including **For my signature**, and an approval panel in the PRF details with the three steps, signature thumbnails, **Sign & Approve**, **Reject** (reason required) and **Resubmit**.
  - **Gate:** Procurement and Warehouse cannot change item status on a PRF until it is fully approved (switch: `REQUIRE_APPROVAL_FOR_STATUS` in `prf-approval.js`).
  - **Editing:** changing the items of a signed PRF voids the Head and Plant Manager signatures and returns it to the Head, so nobody signs content they did not see.
  - **Print:** the form shows the e-signatures and the real signers' names; an unapproved PRF prints a "FOR APPROVAL - not valid until signed" notice.
  - **Bell alerts:** approvers are alerted when a PRF waits for their signature; the requestor is alerted when it is approved or rejected.
  - **Legacy PRFs:** every PRF that existed before this release is marked Approved (legacy) and is never asked for e-signatures.
  - **Safe roll-out:** until the SQL is run the feature stays off and PRFs work as before.
  - Why: the PRF was printed, signed by hand and walked around; now the signatures are on screen, in order, with a log of every decision (table `erp_prf_approvals`).
  - Files: `prf-approval.js` (new), `prf-approval.sql` (new), `replenishment.html`, `replenishment.js`, `prf-monitor.html`, `prf-monitor.js`, `prf-print.js`, `notifications.js`, `notif-alerts.js`, `erp-guard.js`
  - SQL: run `prf-approval.sql` once in the Supabase SQL Editor (safe to re-run). Then, in PRF Monitor, use **Set approvers** to enter the usernames of the IVM Head and the Plant Manager; until set, only an admin can sign that step.
  - Notes: approvers need access to PRF Monitor (Management, Procurement, Warehouse or Dev role). The new tables use the same open access policy as other ERP tables; include them in the planned row-level security review.

## [1.4.0] - 2026-12-15

### Changed
- **CL-013 · Scrap Monitoring: AR No. is now entered by Warehouse, not Finance.** The **Attach AR / Edit AR** button, the AR No. form and the "Waiting for AR No." landing list now belong to the Warehouse role. Finance keeps view-only access to the page and can no longer save an AR No. (the read-only guard no longer makes an exception for Finance). Because Warehouse enters the AR No. themselves, the bell alert "AR No. attached", the green NEW tag next to the AR No., and the "Finance" wording in the form, the printed Scrap Selling Form ("Payment received by") and the Excel export were removed. "Attached by" now records the logged-in user.
  - Why: the responsibility for the AR No. moved from Finance to Warehouse.
  - Files: `scrap-monitor.js`, `scrap-monitor.html`, `erp-guard.js`, `notifications.js`
  - SQL: none required. If the Supabase database has a rule or policy that only lets the Finance role update `erp_scrap_sales`, or a trigger that notifies Warehouse when an AR No. is saved (`scrap-monitor-ar-notify.sql`), review it so Warehouse can save the AR No.

### Fixed
- **CL-012 · All Requests: new requests now show at the top.** The list was ordered by document series number, and each document type has its own numbering, so a brand-new MRS (for example MRS0048) fell below older MRIFs (MRIF0022698). Pending requests filed in the last 48 hours are now pinned to the top of **Latest first**, newest first, and carry a green **NEW** tag in the Doc No. column. Everything below them keeps the chosen sort (Series No. or Date). **Oldest first** is not pinned. The window is set in one place, `AR_NEW_HOURS` at the top of the sort section of `all-requests.js`.
  - Why: warehouse staff must see new requests immediately without scrolling.
  - Files: `all-requests.js`

## [1.3.0] - 2026-12-15

### Added
- **CL-011 · Scrap Selling Form: bending cost.** When an employee buys scrap and also has it bent, the form now has an **Add bending cost** button. The row takes the number of bends in Quantity and the rate per bend in Price (default ₱10), and Amount is bends × rate, for example 12 bends × ₱10 = ₱120. The amount is included in the total, in the amount in words, in the printed form (shown as "Bending cost (per bend)") and in the sales list.
  - Why: bending is a service charged on top of the scrap, and it was not possible to record it on the form.
  - Files: `scrap-monitor.js`, `scrap-monitor.html`
  - The default rate is set in one place, `SC_BEND_RATE` at the top of `scrap-monitor.js`.

## [1.2.0] - 2026-12-14

### Added
- **CL-010 · Documentation inside the system.** New page Help → System Documentation (admin access) shows the system documentation and this change log, with Download .md and Print / Save PDF. The documents live in `GEMCORERP/docs/` and are uploaded to GitHub with the code. A root `README.md` introduces the project on GitHub.
  - Why: the documentation always matches the deployed system, and can be exported at any time.
  - Files: `GEMCORERP/docs/SYSTEM_DOCUMENTATION.md`, `GEMCORERP/docs/CHANGELOG.md`, `GEMCORERP/system-docs.html`, `GEMCORERP/system-docs.js`, `GEMCORERP/erp-nav.js`, `GEMCORERP/erp-guard.js`, `README.md`
- **CL-009 · First full system documentation** created for the Productivity Cup 2026 entry.

### Changed
- **CL-008 · CAPEX: sequential approval and numbering.** CRF numbers follow the highest number in use plus one; a deleted request that nobody signed gives its number back. The requester can no longer edit a request after creating it. The approver whose turn it is may edit, which voids earlier signatures. A database rule enforces the order Department Manager, Asset Manager, Top Management.
  - Files: `capex.js`
  - SQL: `capex-series.sql`
- **CL-005 · Inventory Count.** The scanner pauses and ignores scans while the quantity form is open, with a short pause after it closes. On a Full Count, items that were not counted can be set to zero before submission.
  - Files: `inventory-count.js`, `inventory-count.html`

### Infrastructure
- **CL-002 · Supabase Pro adopted.** Daily backups kept for 7 days. Security and backup checklist defined: MFA, SSL enforcement, Point-in-Time Recovery around year-end, row-level security review.

## [1.1.0] - 2026-12-12 to 2026-12-13

### Added
- **CL-007 · CAPEX: requester e-signature** is required when creating a request and cannot be changed afterwards.
  - Files: `capex.js`, `capex.html`, `capex.css`, `capex-print.js`
  - SQL: `capex-signatures.sql` (column `requester_signature`)
- **CL-006 · CAPEX: paperless approval.** Each approver draws an e-signature on screen when approving; signatures are stored with the request and printed on the CAPEX form above each printed name. Dark, ballpen-like ink with smooth strokes.
  - Files: `capex.js`, `capex.html`, `capex.css`, `capex-print.js`
  - SQL: `capex-signatures.sql` (columns `dept_signature`, `am_signature`, `top_signature`)

### Changed
- **CL-004 · Scrap Selling Form print.** Prints on the top half of a whole bond paper (A4 by default; short and long bond values are in the file). Rows only for items with values, plus one blank row before the total.
  - Files: `scrap-monitor.js`
- **CL-003 · MRIF remarks.** In MRIF Monitoring and MRIF Issuance, the system defaults "PENDING" and "SERVED" are no longer shown as remarks; only text typed by a person appears. New MRIFs no longer store "PENDING" as a default remark.
  - Files: `mrif-monitoring.js`, `mrif-list.js`, `new-mrif.js`, `new-mrif-manual.js`, `process-mrif.js`

## [1.0.0] - 2026-12

### Added
- **CL-001 · CAPEX approval chain.** Department Manager (Checked By), Asset Manager (Noted By), Top Management (Approved By), with approval log and tracking after approval.
  - SQL: `capex-approval-chain.sql`

## SQL to run in Supabase (once each, in this order)

1. `capex-approval-chain.sql` (CL-001)
2. `capex-signatures.sql` (CL-006, CL-007; safe to run again)
3. `capex-series.sql` (CL-008; includes an optional one-time cleanup section, read it first)
