# CBHS care-management module

Implemented in an isolated copy of the current CBHS source. Production, the original CBHS checkout and the retired ZHR deployment were not changed. The module reuses CBHS users and residents, adding `/care` and authenticated `/api/care` endpoints.

## Included

- Private client/date/type document library for assessments, PCPs, prescriptions, after-visit summaries, doctor notes, faxes and other records. Original files use opaque filenames outside public assets. Downloads recheck active account and resident assignments and create an audit event.
- Local text extraction from PDFs, OCR for images, and OCR for scanned PDFs up to 20 pages. Deterministic keyword matching proposes care templates and frequencies, preserving supporting excerpts/page references. It is not clinical interpretation. Without extraction tools, records explicitly request a provider-verified transcript. Mixed text/scanned PDFs must be reviewed page by page; a verified transcript can supply missing text.
- Administrator review, rejection and explicit action approval. Medication actions require a client-specific source document and reconciliation confirmation. No document activates tasks automatically. Uploads are processed serially by the background worker; expired extraction claims can recover after 30 minutes. A document with approved suggestions cannot have its transcript replaced: upload a new record/version and explicitly stop superseded actions instead.
- Facility-wide routines and client-specific actions; hourly intervals, daily, weekly, monthly, one-time and as-needed schedules, effective dates, due windows, priorities and staff assignment. Monthly dates clamp to the last day of shorter months. Ambiguous DST times use their first occurrence; nonexistent times move to the first valid local minute. Hourly intervals use elapsed time. No historical occurrences before the approval date are created.
- Care board with date/client/staff filters and due, upcoming, overdue, completed and exception states. Status labels supplement color. Shared routines do not complete individual residents' care.
- Attributed outcomes and immutable history, optimistic concurrency checks, admin-only corrections, explanations for exceptions, and administrator approval for critical tasks marked not applicable. Staff only access assigned residents and shared routines.
- Durable overdue-critical outbox and one daily summary key per facility/date. Summaries cover the previous cutoff through the current cutoff. Current UI shows delivery states/errors. Refused, escalated and not-performed critical care remains eligible for alerts. An outcome is not treated as completed merely because it was recorded.
- CSV reports filtered by date and resident, with actor, actual time, recorded time and exception notes. CSV formula prefixes are escaped. Exports preserve distinctions between completed and exception outcomes and are audited.

## Setup and migration

1. Back up the existing CBHS database and file storage before integration. Review `prisma/migrations/20261216010000_care_management/migration.sql`; it only adds care tables/indexes. Existing CBHS logs, daily notes and staffing records remain separate.
2. Install locked dependencies, run `npm run prisma:generate` and `npx prisma migrate deploy` using the intended database URL. On Windows, create the empty SQLite file first if the engine cannot initialize it.
3. Set `CARE_DOCUMENT_DIR` to an absolute protected directory outside public assets and Git. Keep it writable only by the service account and include it in encrypted backup/restoration procedures.
4. For extraction, install Poppler and Tesseract locally (Ubuntu packages `poppler-utils tesseract-ocr`). Optional executable paths: `CARE_PDFTOTEXT`, `CARE_PDFINFO`, `CARE_PDFTOPPM`, `CARE_TESSERACT`; optional `CARE_OCR_LANGUAGE`, default `eng`. Never configure shell commands here; each setting is an executable path and subprocesses run without a shell. OCR should run with appropriate memory/storage limits on the deployment host. Uploads are limited to 10 MB. Long scanned PDFs require a verified transcript.
5. Start the application; administrators grant resident care access under Care Management > Administration. Existing staff do not automatically get all resident-care access. Add shared or resident-specific actions and review document suggestions.
6. Schedule `npm run care:worker` once per minute through the included systemd timer or another server scheduler. Separately schedule `npm run care:documents` using the document-worker timer; long OCR runs must not delay critical-alert checks. This works with the app browser closed. A single sweep handles up to seven days of downtime; the worker loops persisted catch-up windows before summarizing.

## Email adapter (disabled until configured)

An administrator must set the recipient, cutoff and email-enabled flag. Deployment must separately configure `CARE_MAIL_WEBHOOK` (an approved HTTPS relay URL), `CARE_MAIL_WEBHOOK_TOKEN` and the app's `NEXTAUTH_URL`. No clinical data is sent to a third-party model or OCR service. No email was sent while developing/testing this module.

The relay receives a JSON POST `{to, subject, text, idempotencyKey}` and `Authorization: Bearer ...`, `Idempotency-Key: ...` headers. The relay must enforce idempotency for that key and send via the organization's approved email service. It must return non-2xx only when it definitely did not accept delivery. HTTP non-success is retried with bounded backoff. Network timeouts, interrupted claims and uncertain responses become REVIEW and are not automatically resent. Review at the provider before any manual retry; exactly-once physical delivery cannot be guaranteed by the app. Messages contain counts and an authenticated link, not resident documents or narratives.

Do not enable delivery or install the worker on production until its service user, paths, recipient, relay and access settings are confirmed. The example unit uses a `zbhs` service account and must be adapted to the actual deployment; it was not installed remotely.

## Verification and preview

- `npm run care:test`: recurrence, month-end, DST, grounded suggestions and medication guard.
- `npx tsc --noEmit --incremental false`: strict TypeScript check (run separately because the inherited Next build config skips validation).
- On a fresh migrated `care-test-*` database: `npx tsx tests/care.integration.ts`. Set `CARE_DOCUMENT_DIR` to a disposable synthetic directory. Tests cover assignment restrictions, protected uploads, approvals, duplicate generation, PRN, outcome corrections, critical exceptions and delivery idempotency/uncertainty with a mocked relay.
- Synthetic preview only: use a fresh `care-test-preview` database, run `npx tsx scripts/care-demo.ts`, set `NEXTAUTH_URL` to the preview URL and run the app. Demo login is intentionally local-only and must never be seeded into a real database.

## Remaining operational work

Real-client onboarding, approved storage/backup configuration, OCR binaries and email relay credentials must be configured in the deployment environment. This change does not certify a clinical record system. The first version uses chronological document records and source-linked actions rather than automatically reconciling conflicting clinical orders. Approvers must resolve conflicts explicitly. No automatic medication dosing, treatment decision, scheduled-absence inference, or electronic medication-administration compliance claims are made.
