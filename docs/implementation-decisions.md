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
- Use managed account setup: the application operator provisions Administrator, Author, and Reviewer accounts through setup commands and provides credentials separately. The Administrator creates Program Chair accounts through conference setup. Users do not self-register or choose their roles, and the application does not automatically email credentials. Part 1 and Part 2 page 4 explicitly assume existing Author accounts; Part 2 page 6 and Figure 3.6 on page 10 specify Administrator-created Chair credentials. The reports leave initial Author and Reviewer provisioning undefined, so managed provisioning for those roles is an implementation decision, not an explicit original requirement.

The system recommendation is Pending while fewer than three responses exist. With three responses, all Accept means Publish; at least two Neutral/Reject combined means Do Not Publish; otherwise it remains Pending. Authors see Under Review until a separate final decision exists. An override never changes the original reviews.

Part 1 excludes conflict-of-interest checks, detailed review criteria, revision requests, and missing-review escalation. Do not add these as classroom requirements.

Phase 1 defines date storage in UTC, requires the review deadline to follow the submission deadline, and leaves state/province optional for international conferences. Phase 2 adds local deadline display, authentication, and administrator authorization. Phase 3 enforces submission deadlines and parses uploaded PDFs. It accepts unencrypted PDFs with at least one page, stores files privately, and restricts downloads to linked authors. Phase 4 enforces review deadlines and final-decision locks, and exposes only the signed-in reviewer's own response. Session infrastructure is stored in a separate SQLite file; the domain migration remains unchanged.

The supplied Part 1 and Part 2 reports are retained in `docs/`. Their contents are unchanged. The duplicate root copies were removed after verifying that their hashes matched the retained copies. The Part 2 PDF is named `CIS425_Project1_Part2_Report.pdf`, rather than the `(1)` filename mentioned in the initial brief.

Phase 5 restricts every Chair paper operation to conferences owned by the signed-in Chair. Initial reviewer assignment is allowed before the review deadline and uses the existing three-reviewer transaction helper. Final decisions require all three responses and preserve the original recommendations. The interface permits no reassignment or amendment of a recorded final decision; these are implementation boundaries, not newly attributed report requirements. Phase 6 provides separate demo databases and uploads, a desktop walkthrough, and repeatable automated/browser verification.
