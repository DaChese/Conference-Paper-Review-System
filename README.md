# CIS 425 Conference Paper Review System

Phases 1 through 5 provide the SQLite foundation, login/logout, role authorization, administrator conference setup, Author submissions, Reviewer recommendations, and Program Chair assignments and final decisions. Current interface work and browser acceptance checks focus on desktop. Phase 6 includes isolated demo setup, a desktop walkthrough, and repeatable browser verification.

## Run locally in VS Code

For GitHub and Railway deployment, follow [the hosting guide](docs/RAILWAY.md). Use this Part3 folder as the repository root. The production setup requires HTTPS, a stable `SESSION_SECRET`, one Railway volume, and one service replica. Local defaults remain unchanged.

Use Node.js 24 LTS and open this folder in the VS Code terminal.

```powershell
npm ci
Copy-Item .env.example .env
npm run db:migrate
npm run admin:create
npm test
npm start
```

Open http://127.0.0.1:3000 and sign in with the username and randomly generated password printed by `npm run admin:create`. Save that password when it is displayed; only its hash is stored. Run this command once per new administrator; rerunning with an existing username fails without changing the account. To choose another username, run `npm run admin:create -- another-admin`. The health endpoint remains at `/health`. Stop the server with Ctrl+C. `npm run dev` restarts the server when source files change.

The `.env` copy is optional: the defaults work locally. Do not overwrite an existing `.env`. `DATABASE_PATH` is resolved relative to this project, and the server binds to the local machine by default. Startup also applies pending migrations. Data remains in `data/conference.sqlite` after restarting. `npm ci` reproduces the versions recorded in `package-lock.json`.

## Structure

- `docs/`: unchanged copies of the Part 1 and Part 2 reports and implementation decisions.
- `src/app.js`, `src/server.js`, `src/config.js`: server setup and local configuration.
- `src/db/`: SQLite connection, migration runner, and atomic reviewer-assignment utility.
- `src/db/migrations/`: numbered SQL migrations; never edit a migration after it has been applied.
- `src/services/`: password hashing, conference creation, and persistent session-secret handling.
- `src/middleware/auth.js`: session user lookup, role guards, and CSRF protection.
- `src/routes/author.js`: protected Author endpoints; authentication and administration remain in `src/app.js`.
- `public/`: login page, protected administrator and account pages, shared CSS, and vanilla JavaScript.
- `data/`, `uploads/`: private runtime storage, excluded from source control.
- `scripts/migrate.js`: explicit migration command.
- `tests/`: 50 isolated tests covering the database, all four roles, repeatable demo generation, and production configuration.
- `scripts/create-admin.js`: creates an initial administrator using a generated password.

Runtime dependencies are Express, better-sqlite3, dotenv, express-session, helmet, express-rate-limit, multer (multipart uploads), and pdf-lib (PDF parsing). Passwords use Node's built-in asynchronous scrypt implementation. `better-sqlite3` is a native module: installation needs a compatible prebuilt binary or local build tools.

## Database

The eight domain tables remain `Account`, `AccountRole`, `ChairProfile`, `Conference`, `Paper`, `PaperAuthor`, `ReviewAssignment`, and `PublicationDecision`. `_Migration` is internal migration metadata, not a ninth domain entity. Migrations are transactional, repeatable, and protected by SHA-256 checksums; a failed migration rolls back without leaving partial changes.

Primary keys and foreign keys follow Part 2. Foreign keys are enabled on every connection. Strict tables, named choice checks, nonempty values, date checks, unique author/reviewer pairs, and supporting indexes protect data consistency. Referenced records use restrictive deletion behavior.

Implementation fields added or changed:

| Table | Change |
| --- | --- |
| Account | Replace `password` with `password_hash`; never store a plaintext password. |
| Conference | Add `review_deadline`, separate from `submission_deadline`. |
| Paper | Add `original_filename`, `file_size_bytes`, and `created_at`; `paper_file` stores a unique internal storage key. |
| PublicationDecision | Add `decided_by` and `decided_at` to identify who recorded the decision and when. |

Conference dates use `YYYY-MM-DD`. Deadline timestamps use UTC `YYYY-MM-DDTHH:mm:ssZ`; the review deadline must follow the submission deadline. The form labels the browser timezone and converts local deadline inputs to UTC. Author and Reviewer routes enforce their respective deadlines. Integer paper/conference keys are formatted for display as `P-0001` and `C-001`; no separate mutable display identifier is stored.

The database rejects a fourth reviewer, duplicate reviewer assignments, a second submitting author, invalid role links, conference changes on a paper, and final decisions without three completed reviews. It locks review rows after a final decision. A decision cannot be deleted to bypass that lock. A final decision stores only Publish or Do Not Publish, separately from the reviews. The calculated system recommendation is not a stored column.

`createReviewerAssignments` validates exactly three distinct usernames and inserts all three in one transaction. If any insert fails, none persist. It creates initial assignments only and does not replace existing reviews. Future Chair routes must call this helper after checking the signed-in user's access.

SQL alone allows a new paper to have no authors or assignments while it is being created. The partial unique index enforces *at most* one submitter; the later submission transaction must ensure *exactly* one. Similarly, the three-assignment minimum is enforced by the database helper, not by individual raw SQL inserts. All application assignment writes must use that helper.

The database filename and size checks protect metadata. Phase 3 additionally parses uploaded PDFs and enforces submission deadlines on the server. Phase 4 enforces review deadlines. The local domain database is not automatically seeded; use the administrator, Author, and Reviewer creation commands to initialize access.

## Verification

`npm test` uses in-memory databases and a temporary on-disk database. It checks migration initialization and repeatability, rollback and checksum protection, restart persistence, foreign keys, role constraints, date validation, file metadata limits, author uniqueness, atomic three-reviewer assignment, final-decision prerequisites, review locking, and the health endpoint. Tests do not modify the application database.

The test runner uses `--test-isolation=none` because the managed Windows environment blocks child-process spawning (`EPERM`). Each database test still creates its own database. Installation reported a deprecation warning for the transitive `prebuild-install` package used by better-sqlite3; installation succeeded, the native database tests passed, and the installation audit reported zero known vulnerabilities.

## Phase 2 authentication and administration

Passwords use scrypt (N=32768, r=8, p=1) with independent 16-byte random salts and constant-time hash comparison. Login returns the same invalid-credentials message for an unknown account or wrong password. Login attempts are limited to 20 per IP per 15 minutes.

Sessions use an HttpOnly, SameSite=Lax cookie with an eight-hour lifetime. Successful login rotates the session ID; logout destroys the stored session. A CSRF token is required on every API mutation, including login and logout. Roles are read from the database on every request. Administrator API routes and HTML are protected on the server, and protected HTML is not served by a public static-directory route.

Locally, sessions persist in `data/sessions.sqlite`, separately from the unchanged eight-table domain schema. A random signing secret is generated once in `data/session-secret`; keep this file private and stable across restarts. Local development can optionally set `SESSION_SECRET`. Production requires this variable with at least 32 random characters, enables secure cookies and HTTPS headers, and uses the configured trusted proxy hops. Railway stores sessions beside the domain database on its persistent volume. These runtime files are ignored by Git. Local HTTP on 127.0.0.1 remains the default.

Conference setup validates all required fields, email shape, valid dates, date ordering, and the separate review deadline. State/province remains optional for international conferences. Account, Program Chair role, ChairProfile, and Conference are inserted in one transaction. Generated usernames receive numeric suffixes on collision. The generated password is returned only in the successful setup response and never included in conference listings or saved as plaintext. Credentials disappear when leaving the confirmation or starting another setup.

All four roles can sign in. Only Administrators can create conferences; Authors can list conferences and manage their own submissions. Reviewers can access assigned papers and save their own recommendation. Program Chairs manage only papers in their own conferences, assign reviewers, inspect review progress, and record final outcomes. No public registration or password reset is exposed.

## Repeatable Phase 2 check

1. Create an administrator, start the server, and log in. A wrong password should produce a clear error.
2. Open Conference setup. Submit an empty form to see field errors; entered values remain available for correction.
3. Enter valid conference and Chair information. Use a review deadline after the submission deadline and an end date on or after the start date.
4. Save the generated Chair credentials from the success confirmation. Open Conferences to see the saved conference.
5. Create another conference with the same Chair name to verify a distinct username is generated.
6. Log out, then log in with the generated Chair credentials. The account page is available, but `/admin` is forbidden.
7. Restart the server. Conference data and unexpired sessions remain available. Log out to invalidate the session.

Automated tests cover these backend behaviors, all role restrictions, hashing, cookie flags, CSRF rejection, session rotation/logout, field validation, duplicate-name credential generation, rollback at ChairProfile and Conference inserts, and persistence after closing/restarting the application. Domain migrations remain unchanged.

Verification on December 1, 2026: all 29 automated tests passed in the copied D: project. Playwright subsequently passed using the installed Chromium headless shell: invalid and successful login, inline required-field validation, conference creation and confirmation, listing, credential clearing, logout, generated Chair login, and denial of administrator access to the Chair. No page JavaScript errors occurred. Desktop (1440px) and mobile (390px) screenshots were inspected; the mobile page had no horizontal overflow. Browser tests used an isolated in-memory database. The earlier Edge startup failure did not affect the Chromium run. The interface uses responsive CSS, a forest-green sidebar, light forms, and the two-column layout from Figure 3.6. Its shallow banner uses a local CSS treatment rather than copying the report's campus photograph.

## Phase 3 Author workflow

Authors can submit multiple papers, see their own and co-authored papers, download their PDFs, and edit title, file, and co-authors before the conference submission deadline. Only the submitting author can edit. The conference and paper ID remain unchanged. Status is Under Review until a PublicationDecision row exists, regardless of completed reviewer recommendations.

For local demonstration, create existing Author accounts before signing in:

```powershell
npm run author:create -- alice Alice Example alice@example.test
npm run author:create -- bob Bob Example bob@example.test
npm start
```

Each command prints a generated password once and refuses to overwrite an existing account. Sign in as an administrator first to create an open conference if needed. Then sign in as Alice, choose New submission, select the conference, enter a title and Bob's username, and choose a PDF. A receipt shows the paper ID, title, authors, conference, filename, and status. My submissions provides View paper and, when permitted, Edit submission. An empty replacement-file input keeps the previous PDF. Dates are shown in the browser's local timezone.

Uploads are limited to 10 MiB, must have a PDF extension/header, and must parse as an unencrypted document with at least one page. Files are kept outside public assets under random internal names and downloaded as attachments only after author membership checks. This is format validation, not malware scanning. Paper and author links are transactional. A normal save failure removes the new file; replacement removes the old file only after commit. A process or machine crash between filesystem and database operations can leave an unreferenced file; it does not expose that file through an API. Back up both the domain database and uploads directory together.

No migrations were added or changed. The existing eight tables support Phase 3. Added files: `src/services/papers.js`, `src/routes/author.js`, `public/pages/author.html`, `public/js/author.js`, `scripts/create-author.js`, and `tests/author.test.js`. Updated files: `src/app.js`, `public/js/app.js`, `public/css/app.css`, `package.json`, `package-lock.json`, `tests/auth-admin.test.js`, this README, and implementation decisions.

Verification on December 2, 2026: all 36 automated tests passed, including multipart uploads, missing/invalid co-authors, malformed and oversized PDFs, authorization, private downloads, exact deadline boundaries, file replacement, stable IDs, rollback and status semantics. Playwright verified Author login, retained input after missing-file validation, receipt, title edits, replacement/download, co-author read-only access, and saved paper/file persistence after closing and reopening the application and database. Desktop and mobile screenshots were reviewed. Tests used isolated data and did not alter saved application accounts or conferences. At that Phase 3 verification point, Reviewer and Program Chair workflows had not started. Phase 4 results follow below.

## Phase 4 Reviewer workflow

A Reviewer signs in at the existing login page and opens Assigned papers. Each assignment shows its stable paper ID, title, author names, review deadline, and the signed-in reviewer's own recommendation. The detail page provides a private PDF download and Accept, Neutral, or Reject choices. Saving updates the existing assignment; it never creates another assignment or changes another reviewer's response. The saved choice is preselected on return.

The server checks assignment membership for lists, details, downloads, and saves. Other reviewers' names and recommendations are not included in Reviewer API responses. Saves are allowed strictly before the review deadline and blocked once a final decision exists. The authorization and deadline checks run inside the same write transaction as the update. Locked reviews remain readable.

Create a local existing Reviewer account with:

```powershell
npm run reviewer:create -- jordan Jordan Lee jordan@example.test
npm start
```

Save the generated password. New reviewers see an empty assignment list until their Program Chair assigns papers using the Phase 5 screens. Automated tests use isolated databases. No test accounts or assignments were added to the application database.

Verification on December 2, 2026: all 41 automated tests passed. Desktop Playwright verified login, assigned author names, private PDF download, missing-choice feedback, initial save, update, restored selection, a deadline passing while the form is open, and the final-decision lock. Screenshots at 1440 x 1000 were inspected and no page JavaScript errors occurred. Full application/database restart persistence is covered by the Reviewer HTTP test. No additional mobile work was performed.

Added files: `src/services/reviews.js`, `src/routes/reviewer.js`, `public/pages/reviewer.html`, `public/js/reviewer.js`, `scripts/create-reviewer.js`, and `tests/reviewer.test.js`. Updated files: `src/app.js`, `public/js/app.js`, `public/css/app.css`, `package.json`, `tests/auth-admin.test.js`, this README, and `docs/implementation-decisions.md`. No dependency changes or migrations were required; the eight domain tables remain unchanged.

## Phase 5 Program Chair workflow

Use the Chair credentials produced by Administrator conference setup. After login, Conference papers lists only papers belonging to that Chair's conferences. Manage paper opens author names, the PDF download, reviewer assignments and progress, the calculated system recommendation, and the separately stored final decision.

Choose exactly three distinct existing Reviewer accounts and Save assignments before the review deadline. The existing Phase 1 helper saves all three together. Reassignment is not exposed. Missing, duplicate, invalid, or late selections fail without partial assignments.

Each response appears beside its reviewer. Fewer than three responses means Pending; three Accept means Publish; at least two combined Neutral/Reject means Do Not Publish; two Accept and one Neutral/Reject remains Pending. With all three responses present, the Chair may record either Publish or Do Not Publish, even when the system result is Pending or differs from the chosen outcome. Recording a decision updates Author status and locks Reviewer edits without changing their responses.

A recorded final decision cannot be overwritten through the application. This is an implementation boundary for this phase, not an added requirement from the reports. Decision amendment and reviewer reassignment workflows are not implemented. Ownership, complete-review checks, and decision insertion run in one transaction. No additional deadline restriction is imposed on final decisions once all three reviews exist.

Verification on December 2, 2026: all 46 automated tests passed. Tests cover all 27 complete recommendation combinations, incomplete-review Pending, conference ownership on every Chair endpoint, duplicate/invalid/late assignments, assignment and decision rollback, premature/invalid/repeated decisions, overrides, unchanged reviews, Author status, Reviewer locks, and database restart persistence. Desktop Playwright completed Administrator conference/Chair creation, Author PDF submission, Chair assignment (including duplicate rejection), all three Reviewer responses, Author Under Review before decision, a Chair override, final Author status, and locked unchanged reviews. Chair progress and decision screenshots were visually inspected; no page JavaScript errors occurred. All test records were isolated from application data.

Added files: `src/services/chair.js`, `src/routes/chair.js`, `public/pages/chair.html`, `public/js/chair.js`, and `tests/chair.test.js`. Updated files: `src/app.js`, `public/js/app.js`, `tests/auth-admin.test.js`, this README, and `docs/implementation-decisions.md`. No dependencies, migrations, or domain tables changed.

## Phase 6 demonstration and final verification

The desktop walkthrough is in `docs/DEMO_GUIDE.md`. A prepared demo can be started with `npm run demo:start` at http://127.0.0.1:3001. Use `npm run demo:create` to generate a fresh separate run when needed; it never resets the regular database or deletes earlier runs. Read `data/demo-latest.json` to locate the run's `credentials.txt`, `sample-paper.pdf`, and `manifest.json`. Generated credentials are demo-only, and runtime data remains ignored by Git.

The seven prepared papers cover unassigned, incomplete, Publish, Do Not Publish, complete-but-Pending, recorded override, and expired-deadline cases. Open deadlines are relative to demo generation. Demo startup selects its own database, upload folder and session store; regular startup retains the existing defaults. `UPLOAD_DIRECTORY` can now configure regular file storage alongside `DATABASE_PATH`.

Verification on December 2, 2026: `npm test` passed all 47 tests; `npm run test:desktop` passed the full four-role desktop flow; `npm run test:demo` passed actual demo startup, role logins, scenario states, decision availability, deadline lock and private file download. The browser tests used installed Chromium. For a new environment, run `npx playwright install chromium` once after `npm ci`. The optional `PLAYWRIGHT_EXECUTABLE_PATH` selects an existing browser. Browser screenshots go to `tmp/desktop-verification` unless `DESKTOP_TEST_OUTPUT` is set. Dependency installation reported zero known vulnerabilities at the time of verification.

Added files: `scripts/demo-data.js`, `scripts/demo-create.js`, `scripts/demo-start.js`, `scripts/verify-desktop.mjs`, `scripts/verify-demo.mjs`, `tests/demo.test.js`, and `docs/DEMO_GUIDE.md`. Updated files: `src/config.js`, `src/server.js`, `package.json`, `package-lock.json`, this README, and implementation decisions. Playwright is a development dependency; no domain schema changes were made.

## Railway preparation and current verification

On December 2, 2026, all 50 automated tests passed after the hosting changes. The full desktop workflow and actual local demo-startup checks also passed. `npm run test:production` starts the real server with production settings and isolated volume paths, provisions an administrator through the real CLI, signs in through simulated HTTPS proxy headers, and verifies that the authenticated session survives a process restart. The production dependency audit reported zero known vulnerabilities.

Added `Dockerfile`, `.dockerignore`, `railway.json`, `.github/workflows/ci.yml`, `docs/RAILWAY.md`, `tests/deployment.test.js`, and `scripts/verify-production.mjs`. Updated startup/configuration, HTTPS/session handling, health checks, ignore rules, environment examples, package scripts, and this README. No dependencies, migrations, or domain tables changed.

Git is initialized locally on `main`; no remote or commit was created as part of preparation. The Docker engine was unavailable, so the Linux image build has not been verified locally. GitHub Actions includes that build check. No Railway deployment or hosted acceptance check has been performed. Follow the hosting guide to configure the volume and variables, create hosted accounts, and verify persistence after a real redeploy.
