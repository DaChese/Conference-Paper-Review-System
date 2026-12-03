# Desktop demonstration guide

This guide demonstrates the Conference Paper Review System through all four roles. The demo has its own database, sessions, credentials, and uploaded PDFs. The regular application data is preserved.

## Start the prepared demonstration

Open a terminal in `D:\codex\CIS425_Information_Systems\Part3` and run:

```powershell
npm run demo:start
```

Open **http://127.0.0.1:3001** in a desktop browser. Keep the terminal running. Stop it with Ctrl+C when finished. Restarting the same command preserves your demonstration changes.

To find the latest demo folder and display its demonstration credentials:

```powershell
$demoRun = Get-Content .\data\demo-latest.json | ConvertFrom-Json
Get-Content (Join-Path $demoRun.directory 'credentials.txt')
```

All accounts in a run use the generated password shown in that file. This convenience applies only to these demonstration accounts. The application database still stores password hashes.

| Role | Username |
| --- | --- |
| Administrator | `demo.admin` |
| Submitting Author | `demo.author` |
| Co-author | `demo.coauthor` |
| Reviewer 1 | `demo.jordan` |
| Reviewer 2 | `demo.casey` |
| Reviewer 3 | `demo.morgan` |
| Chair for open workshop | `chair.demo.chair` |
| Chair for closed workshop | `chair.demo.closed` |

The upload sample is `sample-paper.pdf` in the same demo folder. No personal documents are needed.

## Prepared paper cases

Paper IDs below apply to a fresh demo run. Submission deadlines in the open workshop are 14 days after generation, and review deadlines are 30 days after generation. The closed workshop already has expired deadlines. The application uses its real clock.

| Paper | Scenario | System recommendation | Final decision |
| --- | --- | --- | --- |
| P-0001 | Unassigned paper | Pending | Not recorded |
| P-0002 | One Accept, two unanswered | Pending | Not recorded |
| P-0003 | Three Accept | Publish | Not recorded |
| P-0004 | Accept, Neutral, Reject | Do Not Publish | Not recorded |
| P-0005 | Accept, Accept, Neutral | Pending | Not recorded |
| P-0006 | Three Accept, Chair override | Publish | Do Not Publish |
| P-0007 | Submission and review deadlines passed | Pending | Not recorded |

The open-workshop Chair sees P-0001 through P-0006. The closed-workshop Chair sees only P-0007. This also demonstrates conference ownership restrictions.

## Suggested walkthrough

1. **Administrator setup.** Sign in as `demo.admin`. Open Conferences to show both prepared workshops. Open Conference setup to show conference and Chair fields. To demonstrate creation, enter a new conference with future submission and review deadlines, then save. Show the confirmation and generated Chair credentials. Save those credentials if you want to use the newly created conference later.

2. **Author submission.** Log out and sign in as `demo.author`. Show My submissions: undecided papers say Under Review, even P-0003 with three Accept reviews. Choose New submission, select Desktop Demo Workshop, enter a title, and add `demo.coauthor`. Submit without a PDF to demonstrate validation and retained input. Then attach `sample-paper.pdf` and submit. Show the receipt and new paper ID. Edit the title and save; the ID remains the same. Leave the replacement field empty to retain the PDF.

3. **Co-author access.** Log out and sign in as `demo.coauthor`. View the same new paper and download its PDF. The co-author can view but has no Edit submission action.

4. **Chair assignments.** Log out and sign in as `chair.demo.chair`. Open P-0001 with Manage paper. Choose the three demo Reviewers. Selecting the same person twice produces a validation error. Correct the selection and Save assignments. Show 0 of 3 reviews received and Pending. There is no final-decision form yet.

5. **Reviewer responses.** Sign in as each of `demo.jordan`, `demo.casey`, and `demo.morgan`, logging out between accounts. Open P-0001, show the author names and PDF download, select Accept, and save. Reopen a saved review to show the retained choice and Update recommendation action. Each reviewer sees only their own response.

6. **Chair decision and override.** Return as `chair.demo.chair`. Open P-0001. Show 3 of 3 reviews received, the individual Accept responses, and system recommendation Publish. Select Do Not Publish and record the final decision. Explain that the Chair's outcome is stored separately: all original reviews still show Accept. The action is final in this interface.

7. **Outcome and lock.** Sign in as `demo.author` and show P-0001 now says Do Not Publish. Sign in as a Reviewer and reopen P-0001: the saved Accept remains visible, but controls are locked because a final decision exists.

8. **Other recommendation cases.** Return as the open-workshop Chair. Show P-0002 Pending with missing reviews, P-0004 Do Not Publish, and P-0005 Pending despite three completed reviews. P-0005 permits a final Chair choice because all three reviewers responded. P-0006 provides a ready-made override example if time is short.

9. **Deadline enforcement.** As `demo.author`, view P-0007 and show that editing is unavailable. As a Reviewer, open P-0007 and show the expired-deadline lock. If needed, sign in as `chair.demo.closed` to show that this paper belongs to a different Chair.

10. **Persistence.** Stop the server with Ctrl+C, run `npm run demo:start` again, and revisit the paper. Your submitted paper, saved recommendations, decision, and PDF download remain available. Do not regenerate the demo before this step.

## Start over safely

Stop the demo server first, then run:

```powershell
npm run demo:create
npm run demo:start
```

Every creation makes a new run directory and fresh credentials. Earlier runs remain on disk. The latest-run pointer selects the newly generated demo. No reset command deletes application records or previous demos.

To use a different local port:

```powershell
$env:DEMO_PORT = '3002'
npm run demo:start
```

The ordinary `npm start` continues to use the regular application, normally on port 3000. Demo startup forces localhost and uses a separate upload folder.

## Repeat verification

Use Node.js 24. On a new checkout, install dependencies and the browser once:

```powershell
npm ci
npx playwright install chromium
```

Then run:

```powershell
npm test
npm run test:desktop
npm run test:demo
```

`npm test` runs the 50 automated tests, including the production configuration checks added during Railway preparation. `npm run test:production` separately checks real production startup and authenticated session persistence across a process restart. `test:desktop` uses temporary data and a fixed test clock to exercise the four-role flow; it does not depend on or modify the prepared demo. `test:demo` starts the actual demo server on a temporary port, signs into the prepared accounts, checks its initial cases, and downloads a PDF. Run the latter against a fresh demo, before changing the prepared cases. Both browser checks close their servers and browsers when finished. Screenshots normally go to `tmp/desktop-verification`.

If Chromium is already installed elsewhere, `PLAYWRIGHT_EXECUTABLE_PATH` can specify its executable. `DESKTOP_TEST_OUTPUT` can choose a screenshot folder. These variables are optional.

## Verified results and boundaries

On December 2, 2026, all 50 automated tests passed after Railway preparation. The complete desktop four-role test, real demo startup check, and production startup check also passed. Coverage includes all 27 complete review combinations, authorization, reviewer privacy, exact deadline boundaries, duplicate assignments, rollback, PDF validation, unchanged review data during overrides, secure cookies, volume configuration, and restart persistence. The demo repeatability test confirms that a second run does not overwrite the first. These are local results, not verification of the live Railway deployment. No domain-table or migration changes were required.

The application is a local classroom implementation. PDF parsing checks readability and format, not malware. There is no public registration or password reset, reviewer reassignment, or final-decision amendment workflow. A crash between file and database operations may leave an unused file; ordinary failures are cleaned up. Back up the database and its uploads together. The supplied Part 1 and Part 2 reports were not modified. This walkthrough verifies the implemented scope; it does not establish compliance with any additional presentation rubric that has not been supplied.
