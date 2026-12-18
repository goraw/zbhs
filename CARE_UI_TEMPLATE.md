# Zagol care workspace

The care workspace adapts the layout and navigation of the user-provided private template at https://github.com/goraw/Zagol-Care, reference commit `537478782b3121d18986c68000646bd4e2ab2a68`. The template's sample clinical records, photographs, license number, browser-only persistence, and selectable acting caregiver were not imported.

## Workspace

Care Management is the root and post-login landing page. CBHS is immediately after Daily Schedule and groups Behavior Logs, Weekly Summary, Monthly Progress and the behavior catalog. Standalone Residents, Daily Care Notes, Care Management and individual CBHS navigation entries have been consolidated. Existing daily care notes remain accessible from Shift Notes; no notes were removed. Legacy `/clients` links redirect to the integrated resident directory.


- Today's Care: completion totals, separate house routines and resident-specific care, remaining/completed/attention/assigned filters, explicit outcome entry and existing immutable history.
- Daily Schedule: facility routines filtered by morning, midday, afternoon, evening, or night in the facility timezone. The existing scheduler creates each day; history is never reset.
- Residents & Care Plans uses the existing `Client` records, not a second resident directory. Administrators can add residents and edit name, date of birth, Medicaid ID and authorization tier. Resident IDs and linked CBHS logs, daily notes, monthly reports, documents and care history stay intact. Concurrent edits and duplicate Medicaid IDs are rejected. Staff retain assigned-resident access. The page also provides search, fall-risk filters, room, care-plan focus, diet, mobility and allergy details. Blank details are explicitly unrecorded. Administrators verify and save these details; approved care actions remain separate.
- Shift Notes: persistent dated resident or facility notes with shift/category, follow-up status, authenticated author, per-user acknowledgement and administrator resolution. Unresolved earlier notes carry forward. Acknowledgement never completes care or closes follow-up.
- Existing Documents, Approved Actions, Reports (CSV) and Administration remain accessible. The breadcrumb and sidebar link back to all CBHS tools.
- Responsive desktop/sidebar and mobile horizontal navigation. Acting staff identity comes from the authenticated account.

## Release

This update is released through the existing CBHS deployment. Migration `20261218010000_care_workspace` only creates three additional tables and indexes; it does not rewrite existing clinical tables. Back up the database before deployment, apply the migration, regenerate Prisma, build and restart the existing application. No additional cloud services or AI integrations are needed. Email stays disabled unless separately configured.

Verification: strict TypeScript, care recurrence/rules tests, fresh SQLite migration and integration tests for resident access, private handoffs, repeat acknowledgement, admin-only profile edits and resolution. Local synthetic browser checks cover desktop/mobile layout, note creation/acknowledgement/resolution, profile edits, outcome entry and updated completion totals, and schedule time filters. Local preview data is synthetic and must never be seeded into production.
