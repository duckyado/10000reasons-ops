# Cafe Operations Platform — TODO

## Phase 1: Schema & Design System
- [x] Create database schema (users with 3 roles, inventory, portioning, stock requests, leaves)
- [x] Run migrations
- [x] Set up design system (colors, fonts, global CSS)
- [x] Update index.html with fonts

## Phase 2: Backend Routers
- [x] Inventory router (CRUD, CSV export, CSV import, Utak reconciliation)
- [x] Portioning router (packs, allocations, serving counts)
- [x] Stock request router (submit, head-chef approval, manager approval)
- [x] Leave router (file, approve, reject, list)
- [x] Dashboard router (summary stats, low-stock alerts)

## Phase 3: Core UI Shell
- [x] AppLayout with role-aware sidebar navigation
- [x] Auth/login page
- [x] Role-based route guards
- [x] App.tsx routing setup

## Phase 4: Inventory Module
- [x] Inventory list page (table with search/filter)
- [x] Add/edit/delete inventory item form
- [x] CSV export button
- [x] CSV import (staff data upload)
- [x] Utak POS CSV upload and reconciliation view (manager only)
- [x] Low-stock indicator badges

## Phase 5: Portioning Tracker
- [x] Ingredient/pack list page
- [x] Log new purchased pack form (ingredient type, weight, date)
- [x] Allocate pack to menu items with serving counts
- [x] In-use vs available/unopened pack status
- [x] Remaining quantity calculator

## Phase 6: Stock Request Module
- [x] Staff: submit stock request form (item, qty needed, qty remaining, remarks)
- [x] Head Chef: review and approve/reject pending requests
- [x] Manager: final approval/rejection view
- [x] Status tracking (Pending → Chef Approved → Manager Approved / Rejected)
- [x] Request history list

## Phase 7: Leave Management Module
- [x] Staff: file leave form (date range, leave type, reason)
- [x] Leave types: Regular, Emergency, Sick Leave, Others
- [x] Manager: view all leave filings, approve/reject
- [x] Leave history list per user

## Phase 8: Manager Dashboard
- [x] Overview cards (inventory count, pending requests, recent leaves, low-stock alerts)
- [x] Pending stock requests by approval stage
- [x] Recent leave filings widget
- [x] Low-stock alerts list
- [x] Stock usage trend charts (recharts)

## Phase 9: Polish & Tests
- [x] Vitest unit tests for routers (13 tests passing)
- [x] Responsive design (mobile sidebar + desktop sidebar)
- [x] Empty states for all tables
- [x] Loading skeletons
- [x] Final checkpoint

## Batch 3 — July 2026
- [x] Manager-only inventory reset-to-zero with CSV snapshot download before reset
- [x] Fix portioning add-pack bug
- [x] Auto set pack to In-Use when allocation is added
- [x] Depletion confirmation prompt when pack qty reaches 0
- [x] Reconcile History page to browse past saved sessions
- [x] Fuzzy name matching in Utak Reconcile
- [x] Inline unit mismatch resolution in Utak Reconcile table

## Batch 4 — Reconciliation, Requests & Portioning
- [x] Rebuild Utak reconciliation with exact or 90%+ qualifier-aware matching and needs-review pairs
- [x] Export reconciliation results to an Excel workbook with Discrepancies, Matched OK, System Only, and Site Count Only tabs
- [x] Add requested and remaining quantity units to stock requests, including bottles
- [x] Capture and display rejection reasons to stock-request submitters
- [x] Add allocation-unit selection and automatic conversion between compatible portioning units

## Batch 5 — Streamlined Stock Approvals & Staff Roster
- [x] Let Managers directly approve or decline any unreviewed stock request without a redundant Chef stage
- [x] Add role-safe bulk stock decisions, requester names, and re-request from rejected stock requests
- [x] Add manager-defined 15-day roster periods with a seven-day staff submission deadline
- [x] Add staff shift entry, submission, manager editing, and bulk manager approval with immutable audit events
- [x] Detect personal shift overlaps and show designation coverage warnings
- [x] Add a visual shared roster board and Excel payroll export
- [x] Validate permissions, conflict checks, exports, and regressions; save a checkpoint

## Batch 6 — Inventory Consolidation Comparison
- [x] Add selectable week options from saved count history
- [x] Compare any two selected weekly closing-count consolidations by item and floor
- [x] Add easy manager-facing trend summaries, change filters, and a comparison export
- [x] Validate comparison calculations, UI rendering, and regression tests; save a checkpoint

## Batch 7 — Comparison Reports, High-Value Alerts & Category Summaries
- [x] Add immutable named manager reports with saved comparison rows
- [x] Add a manager-controlled high-value item watch list and sharp-drop threshold
- [x] Automatically create owner alerts when a watched item falls sharply between saved weeks
- [x] Add Kitchen, Barista, and Utility comparison summaries with change counts
- [x] Validate reports, notifications, summaries, permissions, and regressions; save a checkpoint

## Batch 8 — Roster Export Permissions
- [x] Restrict roster and payroll workbook exports to Manager and Head Chef roles in the interface
- [x] Enforce roster export authorization in the server API
- [x] Test staff denial and Manager/Head Chef export access; validate and checkpoint

## Batch 9 — Lab Student Promo
- [x] Add protected promo claims, settings, and immutable change-audit tables
- [x] Enforce unique normalized slip numbers and all eligibility rules server-side
- [x] Build mobile-first staff counter workflow for checking and logging claims
- [x] Build Manager-only claims dashboard, settings, edits, voids, audit history, and exports
- [x] Validate privacy, role access, duplicate protection, reporting, and responsive interface; save a checkpoint

## Batch 10 — Roster Lock, Rejection Visibility & Overrides
- [x] Add a Manager-controlled staff schedule editing lock with immutable audit events
- [x] Enforce the staff lock in submit and edit APIs while retaining Manager changes
- [x] Exclude rejected shifts from the shared visual roster and scheduling warnings
- [x] Add an explicit audited Manager override for approved shifts, including a correction reason
- [x] Validate permissions, locking, rejected visibility, overrides, responsive UI, and regressions; save a checkpoint

## Batch 11 — Manager-Lock-Only Staff Schedule Access
- [x] Remove the roster deadline as a staff submission or editing restriction
- [x] Remove deadline controls and messages from the staff schedule interface
- [x] Preserve the Manager lock as the sole way to pause staff schedule input
- [x] Verify legacy past-deadline rosters remain available to staff when unlocked; test and checkpoint

## Batch 12 — Fixed Shift Picker, Sunday Duty & Promo Threshold
- [x] Define selectable fixed shifts and require a Sunday-duty choice (12:00–21:30) with staff designation
- [x] Add atomic staff submission of up to three fixed date-and-shift selections
- [x] Color-code job positions in the visual roster and add clear role legend
- [x] Add Manager schedule-entry filters and ordering for efficient approval
- [x] Set Lab Student Promo's default and active minimum slip amount to ₱900
- [x] Validate schedule permissions, Sunday rule, filters, fixed-shift guardrails, promo threshold, responsive UI, and checkpoint

## Batch 13 — Reopen Finalized Roster & DTR Export
- [x] Allow only the Manager to reopen a finalized roster for staff input, with an immutable audit entry
- [x] Restore staff edit access after reopening and preserve the Manager lock as the optional pause control
- [x] Export a DTR-friendly schedule workbook without roster status, approval status, or calculated hours
- [x] Validate Manager/staff permissions, reopening, audit history, export columns, responsive controls, and checkpoint

## Batch 14 — Reliable Inventory Reset & Remove Shared Count Overview
- [x] Diagnose reset failure risks without changing live inventory counts; original device error remains unconfirmed
- [x] Make manager-only reset atomic with durable pre-reset snapshots and safe retries, preserving previous counts and audit history
- [x] Remove Shared Count Overview and its unused controls while retaining Quick Count and historical records
- [x] Cover reset failure/success, permissions, mobile download behavior, and overview removal with regression tests
- [x] Run type checks, 152 tests, production build, and responsive preview checks
- [x] Save the verified repair checkpoint for publishing (bfebf1c3)

## Batch 15 — Monthly Rosters, Weekly Entry, Emergency Changes & Attendance Removal
- [x] Create and verify a fresh pre-change database backup; confirm exact attendance deletion scope
- [x] Archive/hide existing roster periods and entries; open December 1–31, 2026 without deleting roster history
- [x] Replace 15-day periods with calendar months and weekly fixed-shift/Day Off/Leave submission
- [x] Set Sunday duty to 12:00–22:30, prevent wrong Sunday times, and allow Day Off/Leave on every day
- [x] Add staff fixed-shift/Day Off emergency change requests even when locked/finalized, with audited Manager decisions
- [x] Add Manager date-specific special hours; flag existing affected schedules without silently changing them
- [x] Remove Attendance & Time UI/API/dashboard references and delete its records only after confirmed backup/scope
- [x] Preserve approval, bulk decisions, manual locks, position colors, clean role-restricted DTR export, and archive access
- [x] Validate calendar boundaries, weekly entry, locks, permissions, request concurrency, specials, archives, responsive UI; save checkpoint

### Batch 15 verification — November 27, 2026
- Migration 0025 generated and reviewed; additive schema applied. Explicitly approved `leave_requests` table and its sole record ID 1 permanently removed after verified backup.
- Old periods 1 and 30001 archived/read-only; all 77 shifts and 205 earlier audit events retained. Three transition events added (208 total). December period 60001 is open/unlocked with zero entries. No live staff submissions, test shifts, change requests, or special-hour rules created.
- TypeScript check, 218 tests across 37 files, production build, and diff checks passed.
- Phone (390px), iPad (768px), and desktop (1440px) renders had no page errors or horizontal overflow. Weekly/Sunday choices and last partial week checked using real saved data with mocked read-only auth/API transport; authenticated production submission was not performed.

## Batch 16 — Full-Month Entry & Manager On-Behalf Scheduling
- [x] Add staff atomic submissions across the entire 28–31-day calendar month while preserving the weekly API
- [x] Add Manager-only monthly/partial-day entry for an approved staff account, with Manager attribution and pending approval
- [x] Retain locks for staff, archived/finalized restrictions, approved-entry and special-review protections, emergency requests, Sunday rules, and immutable audits
- [x] Make full-month selection the default staff screen and expose Manager on-behalf entry; retain optional weekly entry and custom-duty corrections
- [x] Validate full-month calendar lengths, sparse batches, target ownership/roles, late-write rollback, and all existing regressions
- [x] Verify phone, iPad, and desktop rendering using read-only mocked transport without live test submissions
- [x] Run TypeScript, full tests, production build, diff checks, and save the completed checkpoint

### Batch 16 verification — November 27, 2026
Staff default to all calendar-month dates grouped by week and submit up to 31 selections together. Manager entry uses an approved-account selector, permits partial or full-month submissions while staff input is locked in an open month, and records Manager attribution without silently replacing approvals. Local month drafts persist across tab switches; optional weekly entry and existing custom-duty corrections remain.

TypeScript, all 252 tests across 38 files, production build, and diff checks passed. Read-only real-data mocked-transport checks at 390px, 768px, and 1440px confirmed all 31 December dates, Sunday 12:00–22:30/Day Off/Leave choices, retained drafts, two-date submission counts, and no page errors or horizontal overflow. No schema migration or live test submission was needed. Fresh read-only December verification still showed open period 60001 with zero shifts, zero requests, and zero special-hour rules.

## Batch 17 — Off-Manus hosting + scheduling completion (Claude, December 7, 2026)
- [x] Carried the off-Manus migration onto the Dec 7 export: staff username/password + Google sign-in, decline notifications (bell, phone, email), owner-alert email, manager backup download, Render/TiDB deploy files
- [x] Monthly editor submits only explicit drafts (never prefilled pending/rejected entries); rejected entries stay in history and a resubmission is a new pending entry
- [x] Per-date states with outline + icon + text: Unfilled, Draft — not submitted, Fix this choice, Awaiting approval, Approved, Needs special-hours review, Rejected — resubmit; missing/unsaved counts; Show unfilled; Jump to next gap
- [x] Repeat weekly pattern across month (staff + Manager on-behalf): weekday template, load from a source week (partial weeks stay blank), Preview → Apply to drafts → Undo → Submit; fill-only default; confirmed replace; protected dates never touched; per-date Sunday/special-hours resolution
- [x] Server stale-write protection: per-date expectedRevision + fillOnly on submitMonth/managerSubmitMonth/submitWeek; stale batches rejected atomically (no partial schedule/audit writes)
- [x] Manager drafts kept per staff member when switching; weekly tab no longer resubmits prefills or loses edits on refresh
- [x] Shift labels "Day Cook/Chef", "Night Cook/Chef"
- [x] DTR export by whole month or date range (payroll cutoffs across months), Manager/Head Chef only, same five columns, special-hours safeguard
- Verified: type check, 296 tests, production build, git diff --check; end-to-end on a copy of the Dec 7 database (25 checks, real December entries unchanged); phone 390 / iPad 768 / desktop 1440 with no page errors or horizontal overflow
