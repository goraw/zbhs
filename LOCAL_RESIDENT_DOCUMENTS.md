# Resident document workflow

This workflow updates resident document handling and source-backed care suggestions. No database migration, AI service, or external document processing is introduced.

Resident pages have Care Plan and Documents tabs. Uploads originate in the resident's Documents tab and keep that resident's identity fixed in the upload dialog. The global Documents tab is a dated list with links to resident documents. Both views show up to the latest 200 matching documents; selecting a resident scopes the server query before the limit is applied. Resident and sub-tab links survive refresh.

Extraction uses local rules to propose explicit resident-specific care instructions from assessments, PCPs, and other source records. Monitoring and wound care have distinct categories. Diagnoses, past observations, negated instructions, and generic house routines alone should not generate tasks. Source excerpts remain intact, including conditions and designated-provider wording. Multiple daily times, mixed frequencies, conditional timing, and invalid intervals require schedule review rather than guessing. This is a conservative keyword/pattern scanner, not clinical understanding; it can miss instructions or misread unfamiliar layouts. OCR and original-page review remain necessary.

Monitoring/wound tasks require a resident-specific source and confirmation of the source instructions and provider authorization. A source that identifies a designated/qualified provider also requires a named staff assignment. Staff selection is not automatic credential verification. All actions still require administrator approval; source text never directly activates care.

Existing text can be rescanned explicitly. Rescanning replaces pending suggestions only, preserving source text, reviewed decisions, and existing approved actions. Existing records are not automatically rewritten.

Validation uses synthetic data only: strict TypeScript, extraction/recurrence tests, fresh SQLite integration tests (including designated-provider and source guards, rescan preservation, resident isolation, and existing care history), local multipart upload without a title, and browser checks of resident navigation, document lists, source excerpts, and approval defaults. The browser file chooser stalled; the actual authenticated local upload endpoint was checked separately.
