# Implementation decisions

These decisions combine the supplied Part 1 and Part 2 reports with the user's implementation instructions. Phases 1 through 6 are implemented and locally verified. New interface work and browser acceptance checks focus on desktop, per the user's December 2 instruction.

- Store secure password hashes instead of the reports' classroom plaintext assumption.
- Keep other reviewers' recommendations hidden from reviewers at all times, including API responses.
- Require three completed reviews before the Chair may record a final decision.
- Lock reviewer recommendations after a final decision is recorded.
- Allow only the submitting author to edit; co-authors may view.
- Keep a paper's conference fixed after submission.
- Accept PDF uploads only, with a limit of 10 MB (implemented as 10 × 1024 × 1024 bytes).
- Collect a separate conference review deadline during conference setup.
- Save exactly three distinct initial reviewer assignments together in a database transaction.
- Preserve the eight domain tables from Part 2. Migration tracking is infrastructure metadata.

The system recommendation is Pending while fewer than three responses exist. With three responses, all Accept means Publish; at least two Neutral/Reject combined means Do Not Publish; otherwise it remains Pending. Authors see Under Review until a separate final decision exists. An override never changes the original reviews.

Part 1 excludes conflict-of-interest checks, detailed review criteria, revision requests, and missing-review escalation. Do not add these as classroom requirements.

Phase 1 defines date storage in UTC, requires the review deadline to follow the submission deadline, and leaves state/province optional for international conferences. Phase 2 adds local deadline display, authentication, and administrator authorization. Phase 3 enforces submission deadlines and parses uploaded PDFs. It accepts unencrypted PDFs with at least one page, stores files privately, and restricts downloads to linked authors. Phase 4 enforces review deadlines and final-decision locks, and exposes only the signed-in reviewer's own response. Session infrastructure is stored in a separate SQLite file; the domain migration remains unchanged.

The reference PDF supplied in the project is named `CIS425_Project1_Part2_Report.pdf`, rather than the `(1)` filename mentioned in the initial brief. The files in `docs/` are byte-for-byte copies of the root originals, which remain untouched.

Phase 5 restricts every Chair paper operation to conferences owned by the signed-in Chair. Initial reviewer assignment is allowed before the review deadline and uses the existing three-reviewer transaction helper. Final decisions require all three responses and preserve the original recommendations. The interface permits no reassignment or amendment of a recorded final decision; these are implementation boundaries, not newly attributed report requirements. Phase 6 provides separate demo databases and uploads, a desktop walkthrough, and repeatable automated/browser verification.
