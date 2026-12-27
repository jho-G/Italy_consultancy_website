# Software Requirements Specification (SRS)
## Student Consultancy Management Platform

| Document property | Value |
|---|---|
| Version | 2.2 — File storage moved from Cloudflare R2 to private Supabase Storage |
| Status | Approved for design and development |
| Project type | Web-based student consultancy management platform |
| Primary users | Company administrators, employees (role-based), students |
| Initial target market | Ethiopian students applying to Italian universities and regional scholarship programs |
| Languages (v1) | English (`en`) and Amharic (`am`) from day 1 |
| Proposed framework | Next.js App Router (TypeScript) |
| Database | PostgreSQL hosted on Supabase (database only; Supabase Auth is not used) |
| Authentication | NextAuth (`next-auth`, stable 4.x) with Google or email and password |
| File storage & hosting | Supabase Storage (private) & Cloudflare Workers (via OpenNext) |

> **Scope note:** Payment tracking, payment proof verification, and bank statement handling are explicitly excluded from this platform.

---

# 1. Introduction

## 1.1 Purpose

The Student Consultancy Management Platform is a web application for managing the end-to-end student consultancy lifecycle for Ethiopian students applying to Italian universities and regional scholarships, from registration through final preparation.

The platform centralizes student records, role-based staff assignments, document collection and credential-recognition tracking, university and scholarship applications, Universitaly pre-enrolment, embassy appointment tracking, final summaries, notifications, and audit history.

## 1.2 Business objectives

The system aims to:

1. Centralize student information and application records, replacing spreadsheets and scattered Telegram chats.
2. Assign clear responsibility for each student across specialized staff roles.
3. Track each student's progress independently across overlapping consultancy modules.
4. Collect, validate, review, and securely store official student documents and their credential-recognition steps.
5. Track multiple university and regional scholarship applications per student across academic years.
6. Enforce Italy-specific process rules (admission-locked pre-enrolment, validation-locked embassy appointments).
7. Give students controlled, privacy-safe visibility into their own progress and next required action in English and Amharic.
8. Improve accountability through immutable audit logs and automated deadline reminders.
9. Protect sensitive student data (passports, certificates, transcripts) with strict server-side and database-level authorization.

## 1.3 Scope

The initial release includes three portals:

- **Admin Portal** (super admin, director, operations manager)
- **Employee Portal** (counselors and specialized officers)
- **Student Portal** (active students)

The platform supports consultancy workflows for:

- Bachelor's degree applications to Italian universities.
- Master's degree applications to Italian universities.
- Regional scholarship applications.
- Universitaly pre-enrolment, final summaries, embassy appointments, and final/post-arrival preparation checklists.
- Full English and Amharic localization (`en.json` / `am.json`) from day 1.

## 1.4 Out of scope

The following are excluded from the initial release unless separately approved:

- Payment tracking, payment proof uploads, receipts, and online payment gateway processing.
- Bank statement collection, upload, or processing (handled in a separate system).
- Public self-registration and public consultation booking funnels (student accounts are created by authorized staff in v1).
- Students directly submitting university, scholarship, or Universitaly applications.
- Automated university admission decisions or document authenticity guarantees.
- Direct embassy appointment booking or external portal integrations without an approved API.
- SMS, WhatsApp, Telegram bots, and native mobile applications.

---

# 2. Stakeholders and user roles

Access is modeled using **data-driven Role-Based Access Control (RBAC)** stored in PostgreSQL (`roles`, `permissions`, `role_permissions`, `user_roles`). A single employee may hold multiple roles simultaneously, and every permission check is enforced on the server and in PostgreSQL. Students are not a staff role; they have `kind = 'student'`.

## 2.1 Staff roles

| Role key | Portal | Primary responsibilities |
|---|---|---|
| `super_admin` | Admin | Full system access, bootstrapping, role/permission management, employee lifecycle, system settings |
| `director` | Admin | Read-all visibility across students, applications, documents, reports, and audit logs; reassignment oversight |
| `ops_manager` | Admin | Assign/reassign staff, monitor workload, manage application visibility, manage tasks, view reports |
| `counselor` | Employee | Manage assigned student profiles, tasks, manual case completion, and final/post-arrival checklists |
| `admission_officer` | Employee | Manage university/program directory, create and track university applications, upload decision letters, manage visibility (if granted) |
| `document_officer` | Employee | Manage document checklists, review/approve/reject uploaded files, upload on behalf of students, track credential-recognition steps |
| `scholarship_officer` | Employee | Manage regional scholarship authorities, dated yearly programs, and student scholarship cases |
| `visa_officer` | Employee | Manage Universitaly pre-enrolment, versioned final summaries, and embassy appointments |

Staff accounts are created exclusively by authorized administrators; there is no public staff sign-up. Deactivating a staff account immediately revokes all permissions, ends its sessions, and blocks login.

## 2.2 Student

Students (`kind = 'student'`) use the Student Portal to provide documents and follow released updates.

Capabilities:

- Log in to their personal account, switch language (English / Amharic), and view permitted profile fields.
- View their dashboard with per-module status badges and a computed **"Next Step"** action card.
- Upload required documents and replace rejected files.
- Download/view their own uploaded files and any explicitly released letters, summaries, or appointment confirmations.
- View released university applications, scholarship updates, pre-enrolment status, embassy appointments, final preparation tasks, and notifications.

Students have **no direct table access** to internal database tables and cannot submit external applications through the platform.

---

# 3. Functional requirements

Requirement IDs are stable for development tasks, database migrations, and acceptance tests.

## 3.1 Authentication and account management

- **FR-001 — Login & MFA:** Administrators, employees, and students shall authenticate through NextAuth with either Google or email and password. Application-managed TOTP MFA shall be supported and enforced for `super_admin` accounts with either login method: a session without a completed MFA check shall reach only the MFA enrolment and verification screens.
- **FR-002 — Staff account creation:** Only authorized administrators (`employees.manage`) shall create employee accounts via invitation/password-setup links; public sign-up shall never grant staff privileges.
- **FR-003 — RBAC assignment:** Each staff account shall be assigned one or more roles mapped to fine-grained permissions.
- **FR-004 — Account deactivation:** Administrators shall deactivate accounts (`is_active = false` + `session_version` increment), blocking login and ending existing sessions on their next request, and prompting reassignment of open students and tasks.
- **FR-005 — Password recovery:** Users shall recover access through an application-managed password reset flow using emailed links (FR-053); authorized staff may trigger a reset email for a student. The response shall not reveal whether an email address is registered. A completed reset shall end all of that user's existing sessions.
- **FR-006 — Session handling:** The system shall protect authenticated routes using NextAuth encrypted JWT sessions in `HttpOnly`, `Secure`, `SameSite=Lax` cookies, and handle session expiration and logout cleanly. Because a JWT cannot be withdrawn before it expires, every protected request shall compare the token's `session_version` with the database and confirm `is_active = true`. Roles and permissions shall be read from the database, never trusted from the token.
- **FR-007 — Server & DB authorization:** Every Server Action, Route Handler, and database query shall verify permissions on the server and in PostgreSQL; hiding UI elements is never considered authorization.
- **FR-053 — Invitation and reset links:** Password setup and reset links shall be random, single-use, and time-limited (default: 72 hours for invitations, 1 hour for resets). Only a hash of each token shall be stored, and issuing a new link shall invalidate earlier unused links of the same type.
- **FR-054 — Login protection:** The system shall limit repeated failed attempts per account and per IP address for login, MFA, and password reset, and shall show the same error for an unknown email, a wrong password, and a deactivated account.
- **FR-055 — Google login:** Google login shall work only for accounts already created by authorized staff; it shall never create an account. The first Google login shall require a Google-verified email matching the account's email, and shall then link the account to Google's permanent user ID, which is used for later logins. Users without a Google account shall use email and password.

## 3.2 Student management

- **FR-008 — Student registration:** Authorized administrators shall create student accounts and profiles, generating a unique student number (e.g., `ITA-2026-0001`) and seeding the default document checklist based on `degree_level`.
- **FR-009 — Student profile:** The system shall store personal, contact, academic, and intake information (`full_name`, `phone` [required], `language` [`en`/`am`], `degree_level` [`bachelor`/`master`], `field_of_study`, `intake`, and `case_status` [`active`/`completed`/`deactivated`]).
- **FR-010 — Multi-role assignment:** Administrators (`students.assign`) shall assign one or more employees to a student by responsibility (`counselor`, `document`, `admission`, `scholarship`, `visa`).
- **FR-011 — Reassignment & history:** Administrators shall reassign students while preserving full assignment history (`assigned_at`, `unassigned_at`, and audit log entries).
- **FR-012 — Search and filtering:** Authorized staff shall search and filter students within their permitted scope (`students.view_all` or `students.view_assigned`).
- **FR-013 — Module-based lifecycle view:** The system shall display each student's progress per module rather than a single rigid status.
- **FR-014 — Manual case completion:** Authorized staff shall manually mark a student's overall case as `completed` once consultancy work is finished, recording the actor and timestamp in the audit log.

## 3.3 Document management & credential recognition

- **FR-015 — Degree-specific document checklists:** Default checklists shall be seeded automatically by `degree_level`. Authorized officers (`checklist.manage`) may add custom items or mark items `not_required`.

### Bachelor's Program Document Checklist
| Document item | Requirement | Allowed format |
|---|---|---|
| Passport or National ID | Required | PDF |
| High school transcript | Required | PDF |
| University entrance score | Required | PDF |
| English Proficiency (IELTS, TOEFL IBT/PBT, Duolingo, or Medium of Instruction letter) | Required | PDF |
| Photo | Required | JPG / PNG |
| Certificates of extracurricular activities | Optional (if any) | PDF |
| At least two recommendation letters | Optional | PDF |
| Updated CV | Optional | PDF |
| Motivation Letter | Optional | PDF |
| Study Plan or essay | Optional (if applicable) | PDF |

### Master's Program Document Checklist
| Document item | Requirement | Allowed format |
|---|---|---|
| Passport or National ID | Required | PDF |
| Bachelor's transcript | Required | PDF |
| Temporary bachelor's degree | Required | PDF |
| English Proficiency (Medium of Instruction letter, IELTS, TOEFL IBT/PBT, or Duolingo) | Required | PDF |
| At least two recommendation letters | Required | PDF |
| Updated CV | Required | PDF |
| Motivation Letter | Required | PDF |
| Photo | Required | JPG / PNG |
| Certificates of extracurricular activities | Optional (if any) | PDF |
| Study Plan or essay | Optional (if applicable) | PDF |

*(Note: Student **Phone number** is captured as a required field on the student profile during registration.)*

- **FR-016 — File format & size limits:** Official documents shall be uploaded as PDFs (max **3 MB**). The **Photo** item shall accept JPG or PNG images (max **2 MB**).
- **FR-017 — Server-side file validation:** Every upload shall be validated server-side beyond browser MIME/extension checks: verify `%PDF-` magic bytes, confirm PDFs parse without corruption or encryption, verify page count >= 1, and validate image magic bytes for Photos.
- **FR-018 — Private Supabase Storage:** All uploaded files shall be stored in private Supabase Storage buckets using deterministic, student-scoped object keys (`{student_id}/{student_document_id}/{random}.{ext}`).
- **FR-019 — Document review & upload-on-behalf:** Authorized officers (`documents.review`) shall preview and download assigned students' files via 5-minute signed URLs. Officers with `documents.upload_for_student` may upload files on a student's behalf.
- **FR-020 — Approval and rejection:** Officers shall approve or reject only the current `under_review` version.
- **FR-021 — Structured rejection reasons:** Rejecting a document shall require a standardized `reason_key` (`blurry`, `page_missing`, `cut_off`, `wrong_document`, `expired`, `not_readable`, `other`) plus an optional explanatory note.
- **FR-022 — Replacement & versioning:** Students may upload a replacement file only when an item's status is `missing` or `rejected` (never when `under_review` or `approved`). Each replacement increments `version_no`.
- **FR-023 — Version retention & review history:** The system shall keep the **current version and 1 previous version** online in Supabase Storage; older versions may be purged by an admin after backup verification (`purged_at`), while version metadata and `document_reviews` history are retained permanently.
- **FR-024 — Credential-recognition tracking:** For documents requiring recognition (`needs_recognition = true`), officers shall configure and track ordered recognition steps (`issuer_verification`, `translation`, `legalization`, `comparability_statement`, `university_acceptance`) with statuses (`pending`, `in_progress`, `done`, `blocked`, `not_needed`), references, and completion dates.
- **FR-025 — Student document visibility:** Students shall view their checklist statuses, rejection reasons, recognition step progress, and download their own uploaded files via 5-minute signed URLs.

Document statuses: `missing`, `processing`, `under_review`, `approved`, `rejected`, `not_required`.

## 3.4 University application management

- **FR-026 — Academic years & directory:** Authorized staff (`universities.manage`) shall manage `academic_years` (with yearly ministry `rules_notes` and `rules_source_url`), `universities`, `courses`, and dated `course_intakes` (`opens_on`, `deadline`, `pre_evaluation_deadline`, `preenrolment_deadline`, `source_url`, `verified_on`). New academic years add rows and never overwrite prior years.
- **FR-027 — Multiple applications & cycles:** Authorized officers (`applications.manage`) shall create and manage multiple university/program applications per student across one or more academic years/intakes.
- **FR-028 — Application tracking & history:** Each application shall track its own status, `assigned_officer`, `internal_ref`, `external_ref`, key dates, and an automatic `application_status_history` log on every status change.
- **FR-029 — Eligibility letter separation:** `eligibility_letter_on` shall be recorded as an independent date field and shall never automatically advance pre-enrolment status.
- **FR-030 — Decisions & letters:** Officers shall record admission outcomes (`accepted`, `rejected`, etc.) and upload private decision/eligibility letters (`acceptance_letter`, `rejection_letter`, `eligibility_letter`, `other`) to Supabase Storage.
- **FR-031 — Granular student visibility:** Staff with `applications.visibility` shall control what students see per application via:
  - `visibility_mode`: `auto` (default: hidden pre-submission, shown from `submitted` onward), `released` (shown immediately), or `hidden` (never shown or counted).
  - Field flags: `hide_university`, `hide_course`, `hide_reference` (default `true`), `release_result` (default `false`; accepted/rejected appear as `under_review` until released), and `release_letters` (default `false`).
  - Hidden `auto` applications appear to students only as an aggregate count ("in preparation").

Application statuses: `planned`, `researching`, `preparing`, `waiting_for_documents`, `ready_to_submit`, `submitted`, `under_review`, `additional_information_requested`, `accepted`, `rejected`, `withdrawn`, `closed`.

## 3.5 Scholarship management

- **FR-032 — Scholarship directory:** Authorized officers (`scholarships.manage`) shall manage regional `scholarship_authorities` and dated `scholarship_programs` per `academic_year` (`opens_on`, `deadline`, `ranking_date`, `appeal_deadline`, `requirements`, `required_documents`, `source_url`, `verified_on`).
- **FR-033 — Multiple scholarship cases:** Officers shall create and track multiple independent scholarship cases per student (`unique (student_id, program_id)`).
- **FR-034 — Status, results & visibility:** Each case shall track status, `assigned_officer`, external reference, submission date, ranking/appeal/result details, and a `visible` flag controlling student visibility.

Scholarship statuses: `not_started`, `checking_requirements`, `waiting_for_documents`, `preparing`, `ready_to_submit`, `submitted`, `under_review`, `provisional_ranking`, `eligible`, `ineligible`, `appeal_submitted`, `final_result`, `further_action_required`, `completed`.

## 3.6 Pre-enrolment (Universitaly)

- **FR-035 — Admission-locked creation:** Authorized officers (`preenrolment.manage`) shall create a pre-enrolment record **only** for an application whose status is `accepted`. A database trigger shall copy `student_id`, `university_id`, and `course_id` from that application and forbid editing them.
- **FR-036 — Progress & references:** Officers shall update pre-enrolment status, `universitaly_ref`, `submitted_on`, `validated_on`, `additional_request`, `student_note`, and attach supporting documents.
- **FR-037 — Visibility & history:** Students shall view pre-enrolment updates when `visible = true`; all status changes shall be audited.

Pre-enrolment statuses: `not_started`, `preparing`, `ready_to_submit`, `submitted`, `under_university_review`, `additional_information_requested`, `validated`, `rejected`, `completed`.

## 3.7 Embassy appointment management

- **FR-038 — Validation-locked guard:** Authorized officers (`appointments.manage`) shall record embassy appointment details (`embassy`, `appointment_at`, `location`, `reference`, `confirmation_path`, `instructions`). A database guard shall **block** moving an appointment to `obtained`, `rescheduled`, `attended`, or `completed` unless the student has a pre-enrolment with status `validated` or `completed`.
- **FR-039 — Controlled release & history:** Students shall view appointment details and download confirmation files only when `released = true`. Changes shall be audited.

Appointment statuses: `not_scheduled`, `request_in_progress`, `obtained`, `rescheduled`, `attended`, `completed`, `cancelled`.

## 3.8 Final summaries and preparation

- **FR-040 — Versioned summaries:** Authorized officers (`summaries.manage`) shall upload versioned final summaries (`version_no`, `status`: `draft`, `ready`, `released`). Only officers with `summaries.release` may release a summary to the student.
- **FR-041 — Preparation & arrival checklists:** Employees shall manage final preparation and post-arrival checklist items (`arrival_checklist_items`: final university enrolment, tax code, residence permit application, housing, health insurance, plus custom tasks) with status, owner, due date, and completion notes.
- **FR-042 — Student visibility:** Students shall view released summaries (with 5-minute signed download URLs) and released preparation instructions.

## 3.9 Tasks, notifications, and reminders

- **FR-043 — Staff tasks & deduplication:** The system shall support manual and auto-generated staff tasks (`review_document`, `application_deadline_soon`, `scholarship_deadline_soon`, overdue document review) with a unique `dedupe_key` so the same event never creates duplicate tasks.
- **FR-044 — In-app & email notifications:** The system shall generate in-app notifications (`read_at` tracking) and queue generic transactional emails (via Resend) for key events.
- **FR-045 — Zero-leak notification rule:** Notification `params` and outgoing emails shall carry only generic keys and safe IDs—**never** university names, course names, or hidden data. The Student Portal resolves display text through visibility-enforcing queries.
- **FR-046 — Daily automated jobs:** A scheduled daily job shall create 14-day deadline tasks for unsubmitted applications/scholarships, flag documents waiting > 2 working days, send 3-day appointment reminders, and clean up orphaned Storage uploads older than 24 hours.

## 3.10 Dashboards and reporting

- **FR-047 — Admin dashboard:** Display company-wide totals for active/completed students, module status breakdowns, pending document reviews, application outcomes, overdue staff tasks, and storage/backup health.
- **FR-048 — Employee dashboard:** Display assigned students, pending document reviews, upcoming deadlines, and open tasks within the employee's authorized scope.
- **FR-049 — Student dashboard:** Display a computed **"Next Step"** action card (prioritizing rejected documents -> missing required documents -> info requested -> we are working), per-module status cards, and a chronological notification timeline.
- **FR-050 — Authorized reports & exports:** Staff with `reports.view` shall view aggregate reports. CSV exports require `exports.run` and shall never leak unauthorized or hidden data.

## 3.11 Audit and activity history

- **FR-051 — Immutable audit log:** Database triggers (`audit_row()`) shall automatically record `INSERT`, `UPDATE` (column-level `from`/`to` diffs), and `DELETE` on sensitive tables (`students`, `student_assignments`, `user_roles`, `applications`, `application_visibility`, `document_reviews`, `pre_enrolments`, `student_summaries`, `visa_appointments`, `scholarship_cases`), plus staff file downloads, denied access attempts, and authentication events (login, failed login, logout, password change or reset, MFA change). Passwords, tokens, and MFA secrets shall never be logged.
- **FR-052 — Protection & review:** Audit records shall be append-only and readable only by staff with `audit.view`.

---

# 4. Business workflow

High-level student lifecycle:

1. **Registration & Assignment** — Admin creates student account (with required phone number and degree level), assigns responsible employees, and seeds the Bachelor's or Master's document checklist.
2. **Document Collection & Credential Recognition** — Student uploads PDFs and Photo; Document Officer reviews, approves/rejects with reason keys, and tracks recognition steps.
3. **University Applications** — Admission Officer prepares and submits applications externally, logs statuses/references, and controls visibility.
4. **Admission Results** — Admission Officer records outcomes, uploads letters, and releases authorized results/letters to the student.
5. **Pre-enrolment & Regional Scholarships** — Visa Officer creates admission-locked Universitaly pre-enrolment and tracks validation; Scholarship Officer manages regional scholarship cases in parallel.
6. **Final Summary & Embassy Appointment** — After pre-enrolment validation, Visa Officer records embassy appointment details and releases the versioned final summary.
7. **Final Preparation & Manual Completion** — Counselor maintains final/post-arrival checklist items and manually marks the student case `completed` when finished.

---

# 5. Business rules

- **BR-001:** Only administrators with `employees.manage` can create or deactivate staff accounts.
- **BR-002:** Every active student must have at least one assigned responsible employee.
- **BR-003:** Staff can access only students permitted by `students.view_all` or active `student_assignments` (`students.view_assigned`).
- **BR-004:** Students have zero direct table access on internal tables; all student reads go through visibility-enforcing server/RPC functions.
- **BR-005:** Students cannot submit university, scholarship, or pre-enrolment applications through the platform.
- **BR-006:** Official student documents must be valid, unencrypted PDFs <= 3 MB; Photos must be valid JPG/PNG <= 2 MB.
- **BR-007:** Documents require employee review before becoming `approved`; rejections require a `reason_key`.
- **BR-008:** Students cannot overwrite or upload to a document item whose status is `under_review` or `approved`.
- **BR-009:** Application visibility defaults to `auto` with `release_result = false` and `release_letters = false` until explicitly changed by authorized staff.
- **BR-010:** Pre-enrolment requires an `accepted` application and locks `university_id` and `course_id` to that application.
- **BR-011:** Eligibility letter dates never advance pre-enrolment status.
- **BR-012:** Embassy appointments cannot reach `obtained`, `rescheduled`, `attended`, or `completed` without a `validated` or `completed` pre-enrolment.
- **BR-013:** Notifications and emails must never expose hidden university names, course names, or unreleased decisions.
- **BR-014:** Payment tracking, payment proofs, and bank statement processing are completely outside platform scope.
- **BR-015:** Student cases are marked `completed` manually by authorized staff.
- **BR-016:** All sensitive mutations, visibility changes, role changes, and staff file downloads must be recorded in `audit_log`.

---

# 6. Conceptual data requirements

All tables live in PostgreSQL (`public` schema), use `uuid` primary keys, enable RLS, and revoke default grants from `anon` and `authenticated`. Authentication secrets are the exception: they live in a separate `app_auth` schema that staff and student database roles cannot read. Supabase's built-in `auth` schema and Data API are not used.

| Domain | Entities |
|---|---|
| Identity & RBAC | `profiles` (with unique login `email`, `kind`, `is_active`, `session_version`), `roles`, `permissions`, `role_permissions`, `user_roles` |
| Authentication (`app_auth` schema) | `credentials` (password hash), `google_accounts` (linked Google user ID), `mfa_factors`, `mfa_recovery_codes`, `auth_tokens` (invitation and reset), `login_attempts` |
| Students & Staffing | `students`, `student_assignments` (with `assigned_at`/`unassigned_at`) |
| Documents | `document_types`, `student_documents`, `document_versions`, `document_reviews`, `credential_step_templates`, `credential_steps` |
| Universities & Applications | `academic_years`, `universities`, `courses`, `course_intakes`, `applications`, `application_visibility`, `application_status_history`, `application_files` |
| Scholarships | `scholarship_authorities`, `scholarship_programs`, `scholarship_cases` |
| Pre-enrolment & Visa | `pre_enrolments`, `student_summaries`, `visa_appointments`, `arrival_checklist_items` |
| Operations & Audit | `tasks`, `notifications`, `email_outbox`, `audit_log`, `app_settings`, `ops_backup_log` |

### Data integrity rules
- Store Supabase Storage object keys and metadata in PostgreSQL—never raw file bytes.
- Store status values as canonical English keys (`under_review`), translated in the frontend via `en.json` and `am.json`.
- `profiles.id` is the application's own user ID; no table references Supabase's `auth.users`.
- Enforce protected column transitions via PostgreSQL `SECURITY DEFINER` functions with `SET search_path = ''` and revoked table-wide updates.
- Keep `current` + 1 previous file version in Supabase Storage; preserve all version metadata and review records permanently.

---

# 7. Non-functional requirements

## 7.1 Security
- **NFR-001:** Cookie-based session management via NextAuth with the JWT session strategy, which its Credentials provider requires. The session signing secret is stored as a server/Worker secret.
- **NFR-002:** Defense in depth: Next.js Server Actions/Route Handlers check permissions, and PostgreSQL RLS + `SECURITY DEFINER` functions enforce them at the database layer. See NFR-016 for how the database identifies the user.
- **NFR-003:** Private Supabase Storage buckets only; no public bucket URLs.
- **NFR-004:** All file downloads use **5-minute (300s) signed URLs** generated only after passing `can_read_file(bucket, path)`.
- **NFR-005:** Database credentials, the NextAuth secret, the Google client secret, the MFA encryption key, and the Supabase Storage secret key exist strictly in server/Worker secrets—never in browser bundles or Git.
- **NFR-006:** Server-side file validation verifies magic bytes (`%PDF-` / JPEG / PNG), structure, and non-encryption.
- **NFR-007:** Automated security tests (`pgTAP` + Vitest) verify cross-student isolation, zero student table access, permission denials (`42501`), and zero-leak notifications. Tests shall also cover session revocation, expired and reused links, login limits, and requests with no database user set.
- **NFR-016 — User identity in the database:** NextAuth does not provide Supabase's `auth.uid()`. After verifying the session, the server shall run user queries inside a transaction that uses `SET LOCAL ROLE` to select a restricted staff or student role and sets a transaction-local `app.user_id`. RLS policies and functions shall read the user through `current_app_user_id()` and deny access when it is missing. These roles shall not own tables or have `BYPASSRLS`, and the browser shall never connect to the database.
- **NFR-017 — Password and MFA storage:** Passwords shall be stored only as salted Argon2id or scrypt hashes. TOTP secrets shall be encrypted at rest, a TOTP code shall not be accepted twice, and recovery codes shall be hashed and single-use.

## 7.2 Performance, Usability & Localization
- **NFR-008:** Paginated, filtered queries with indexes on `student_id`, `status`, `assigned_officer`, and foreign keys.
- **NFR-009:** Mobile-first responsive layouts (360px up to desktop) with 44px minimum touch targets.
- **NFR-010:** Full English and Amharic UI from day 1 using self-hosted `Noto Sans Ethiopic` font and native-speaker-reviewed locale strings.
- **NFR-011:** Status indicators always pair color badges with clear text labels (never color alone).
- **NFR-012:** Every screen provides loading, empty, success, and plain-language error states, plus confirmation dialogs for sensitive actions.

## 7.3 Reliability & Maintainability
- **NFR-013:** Atomic transactions for multi-step operations.
- **NFR-014:** Automated weekly encrypted backups (database + Storage files) stored outside Supabase/Cloudflare with periodic restore drills.
- **NFR-015:** Modular TypeScript codebase with consistent linting, formatting, and CI test gates (Vitest, pgTAP, Playwright).

---

# 8. Technology stack & infrastructure

| Layer | Technology | Purpose |
|---|---|---|
| Full-stack framework | Next.js App Router | Routing, Server Components, Server Actions, Route Handlers |
| UI, styling & i18n | React, TypeScript (strict), Tailwind CSS, shadcn/ui, `next-intl` (or `i18next`) | Accessible, mobile-first bilingual (EN/AM) UI |
| Database | Supabase PostgreSQL with RLS, through a server-side pooled connection | Relational data, row-level authorization |
| Authentication | NextAuth (`next-auth`, stable 4.x), Google and Credentials providers, JWT sessions | Login, logout, and session cookies |
| Forms & Validation | React Hook Form + Zod | Client/server schema validation |
| Data fetching | Next.js Server Components (+ TanStack Query where needed) | Server-first reads, client mutations/caching |
| File storage | Supabase Storage (private buckets) | Private PDF, photo, and decision/summary file storage (Free tier: 1 GB storage, 5 GB egress/month) |
| Hosting | Cloudflare Workers (via OpenNext for Cloudflare) | Production Next.js deployment |
| Transactional email | Resend | Generic privacy-safe update & auth emails |
| Scheduled jobs | GitHub Actions / Cloudflare Cron Triggers | Daily deadline tasks, reminders, orphan cleanup, backups |
| Testing | pgTAP, Vitest, React Testing Library, Playwright | DB security, unit/integration, and E2E workflow tests |
| Version control | Git & GitHub | Source control and CI/CD |

---

# 9. Acceptance criteria

The initial release is accepted when all of the following pass in staging and automated CI:

1. `super_admin` can bootstrap, enable MFA, create/deactivate staff accounts, and assign RBAC roles; no public staff sign-up exists.
2. Administrators can create student accounts (with phone number and degree level), assign/reassign staff across responsibilities, and view assignment history.
3. Automated DB security tests confirm students have zero direct table access and cannot read another student's records or files.
4. Staff without a required permission receive authorization errors (`42501`) on both server and database layers.
5. Bachelor's and Master's checklists seed accurately; students can upload valid PDFs (<= 3 MB) and Photos (JPG/PNG <= 2 MB) to private Supabase Storage; corrupt, encrypted, oversized, or spoofed files are rejected server-side.
6. Document officers can preview via 5-minute signed URLs, approve, or reject with a required `reason_key`, and track credential-recognition steps; replacements create new versions while retaining history.
7. Admission officers can manage dated university/course intakes, multiple applications per student, status history, and decision letters.
8. Visibility rules (`auto`, `released`, `hidden`, `hide_university`, `release_result`, `release_letters`) strictly govern what students see and download.
9. Pre-enrolment cannot be created without an `accepted` application, and its university/course cannot be edited; eligibility letters never advance pre-enrolment.
10. Embassy appointments cannot move to `obtained`/`attended`/`completed` without a `validated` pre-enrolment.
11. Scholarship officers can manage dated yearly scholarship programs and multiple scholarship cases per student.
12. Visa officers can manage versioned final summaries and release them; counselors can manage final/post-arrival checklists and manually mark a case `completed`.
13. Notifications and emails never contain hidden university, course, or unreleased decision details.
14. Daily scheduled jobs generate deduplicated deadline tasks and overdue review alerts.
15. Admin/employee/student dashboards and permission-checked CSV reports match database counts.
16. All portals work cleanly in both English and Amharic at 360px mobile and desktop viewports.
17. Audit logs record all sensitive mutations and staff file downloads and cannot be modified by users.
18. Weekly encrypted backup and restore drill succeeds on a clean staging project.
19. Deactivating an account or resetting its password ends its existing sessions on their next request; expired, reused, and replaced invitation or reset links are rejected.
20. A `super_admin` without completed MFA cannot reach any admin page or action, and database queries with no user set return no protected data.
21. Login, MFA, and password hashing are verified on a Cloudflare Workers staging deployment.
22. Google login works for an existing active account and is refused for unknown emails, unverified emails, and deactivated accounts.

---

# 10. Deferred policy item

- **Rejected/inactive data retention:** Retention duration and archival/purging schedule for rejected or inactive student records and Storage files will be decided later before production archival is enabled.

---

# 11. Change history

| Version | Change |
|---|---|
| 2.2 | Replaced Cloudflare R2 with private Supabase Storage buckets (no international card required for free tier). Updated FR-018, FR-023, FR-030, FR-046, NFR-003, NFR-005, NFR-014, sections 6, 8, and 10, and acceptance criterion 5. |
| 2.1 | Replaced Supabase Auth and `@supabase/ssr` with NextAuth. Supabase remains the PostgreSQL host. Changed FR-001, FR-004 to FR-006, FR-051, NFR-001, NFR-002, NFR-005, NFR-007, and sections 2.1, 6, and 8. Added Google login as an option beside email and password. Added FR-053 to FR-055, NFR-016, NFR-017, and acceptance criteria 19 to 22. |
| 2.0 | Implementation-ready baseline. |