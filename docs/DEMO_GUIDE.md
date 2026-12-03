# Demo walkthrough

Use the hosted site in a desktop browser:

**https://conference-paper-review-system-production.up.railway.app**

This guide has three parts: up to two minutes on slides, up to three minutes in the actual code, and five minutes following one paper through the app. The timestamps are targets, not a measured rehearsal result. You can finish the first two sections early.

## Set up before recording

The hosted accounts are already created:

| Role | Username |
| --- | --- |
| Administrator | `admin` |
| Author | `alice` |
| Co-author | `bob` |
| Reviewers | `jordan`, `casey`, `morgan` |

Their passwords are in `data/railway-demo-credentials.txt` on this computer. That file is ignored by Git. The local demo's credentials are different. For a new hosted environment, follow [Railway setup](RAILWAY.md); do not recreate these existing accounts.

Prepare the story once before recording:

1. As `admin`, create a conference named **Student Research Workshop** with city, state, country, start/end dates, a future submission deadline, and a later review deadline. Enter the Chair's name, email, professional title, and affiliation. Save the generated Chair credentials privately. The confirmation displays the password immediately: keep recording off before pressing Create, and save the credentials before navigating away.
2. As `alice`, submit a small sample PDF titled **A Better Campus Scheduling System** and add `bob` as co-author. Use the local demo's `sample-paper.pdf` if needed. Record the actual hosted paper ID; do not assume it is P-0001.
3. As the new Chair, assign `jordan`, `casey`, and `morgan`. As Jordan and Casey, save Accept. Leave Morgan unanswered. This gives the live demo a clear starting point: **two responses, Pending, no final decision**.
4. Keep the PDF available locally and open the code files listed below. Have the conference details and paper ID handy.
5. Use separate browser profiles for Administrator, Alice, Chair, and Morgan if possible, and sign in before recording. Regular tabs in one profile share the same login, so they cannot hold different roles. If you use one profile, log out between roles and allow time for it.
6. Rehearse once with a timer. The login limit is 20 attempts per IP in 15 minutes, including successful attempts. Leave at least 15 minutes after a login-heavy rehearsal before the final take. Do not change this protection for the demo.

The demo uses a prepared conference and paper. Say that clearly at the start. You will show the existing setup, make an Author edit, submit the third review live, and record the final decision live. Conference creation, initial PDF submission, and the first two reviews happen during preparation.

After a complete rehearsal, use a fresh paper for another take. Final decisions cannot be undone and reviewer assignments cannot be replaced. Reuse the conference while its deadlines remain open.

## 0:00-2:00 | Two slides at most

### Slide 1 | What the project does

**ON SCREEN:** Project title and the four roles.

**SAY:** "I built this conference paper review system to follow a paper from submission to a final decision. The Administrator sets up a conference and its Chair. Authors submit papers, reviewers give their recommendations, and the Chair records the final outcome. Each account gets the workspace for its role."

### Slide 2 | Environment and design choices

**ON SCREEN:** Node.js, Express, SQLite, HTML/CSS/JavaScript, and Railway. Briefly list the implementation changes.

**SAY:** "The backend uses Node.js and Express, and SQLite stores the project data. The interface uses HTML, CSS, and JavaScript. I'm running the demo on Railway with persistent storage for the databases and uploaded papers."

**SAY:** "I kept the eight domain tables from the design. Sessions use a separate database, and the final decision also records which Chair made it. Accounts are assigned to users instead of having a signup page. I also simplified the interface by removing the top banner and adding a paper icon and a forest image on the sign-in page."

## 2:00-5:00 | Code highlight

**ON SCREEN:** `src/services/chair.js`, starting at `systemRecommendation`.

**SAY:** "The part I want to highlight is the review logic. The system needs three completed responses before making a recommendation. Three Accept responses give Publish. At least two Neutral or Reject responses give Do Not Publish. Two Accept responses and one other response still give Pending."

**ACTION:** Point to `readChairPaper`, its Chair ownership query, and `can_decide`.

**SAY:** "Pending can mean we're waiting for someone, or it can mean all three answered but the result doesn't meet either recommendation rule. So this check looks at completed responses before allowing a final decision. The query also limits the paper to the signed-in Chair's conference."

**ACTION:** Show `decidePaper`, its validation, transaction, and `PublicationDecision` insert.

**SAY:** "The Chair's decision is saved separately. That means the Chair can disagree with the system without replacing the reviewers' original responses. The transaction keeps the save together, and the checks stop an incomplete or already decided paper from getting another decision."

**ACTION:** Briefly open `src/services/papers.js` and point to `COALESCE(d.final_decision, 'Under Review')` in `readPaper`.

**SAY:** "This is what the Author sees. Until there's a Chair decision, the status stays Under Review, even if all three reviewers chose Accept. That separation is what I wanted to make clear in the implementation."

## 5:00-10:00 | One paper's story

### 5:00-5:40 | Administrator: set the scene

**ACTION:** Show Conferences as `admin`, including Student Research Workshop. Open Conference setup to show the conference and Chair fields without saving another conference. Keep credential files off-screen.

**SAY:** "I prepared this conference and one paper before recording. Two reviewers have already responded, and we'll finish the process live. The Administrator enters the location, dates, deadlines, and Chair details here. Saving creates the conference and Chair account together and provides the Chair's generated login."

### 5:40-6:20 | Author: the submitted paper

**ACTION:** Switch to Alice. Open the prepared paper, show its co-author and Under Review status, then edit the title to **A Better Campus Scheduling System - Revised**. Keep the file field empty and save. Point to the unchanged paper ID.

**SAY:** "Alice submitted this PDF and linked Bob's existing account as a co-author. Before the deadline, she can edit it. This change keeps the same paper ID, and leaving the file field empty keeps the original PDF."

### 6:20-6:55 | Chair: two responses so far

**ACTION:** Switch to Chair and refresh the paper. Show the three assigned reviewers, two Accept responses, one unanswered response, Pending, and the unavailable final-decision action.

**SAY:** "The Chair assigned three distinct reviewers. Jordan and Casey have accepted it, but Morgan hasn't answered yet. The system is still Pending, and the Chair cannot make the final decision until that third response arrives."

### 6:55-7:40 | Reviewer: finish the reviews

**ACTION:** Switch to Morgan. Open the assigned paper, show author names, briefly open the PDF download, return to the app, choose Accept, and save.

**SAY:** "Morgan can read the paper, see the authors, and download the PDF. Reviewers only see their own recommendation. I'll save Accept here, which completes the third response."

### 7:40-8:15 | Author: still Under Review

**ACTION:** Switch to Alice and refresh the paper.

**SAY:** "All three reviewers have now accepted it, but Alice still sees Under Review. The system recommendation doesn't become the Author's final outcome by itself."

### 8:15-9:10 | Chair: make the final decision

**ACTION:** Switch to Chair and refresh. Show three completed reviews and system recommendation Publish. Select Do Not Publish and save.

**SAY:** "Now the system recommends Publish. To demonstrate an override, I'll have the Chair choose Do Not Publish. The decision is recorded separately, so all three Accept responses remain visible."

### 9:10-10:00 | Outcome and locked review

**ACTION:** Refresh Alice's paper and show Do Not Publish. Switch to Morgan, refresh, and show the saved Accept response with disabled controls. Leave a few seconds for the final screen.

**SAY:** "Alice now sees the Chair's final outcome. Morgan can still read the paper and the saved response, but the recommendation is locked after the decision. So we've followed the same paper from its submitted state through the final outcome."

## Checks outside the five-minute story

During rehearsal, check invalid login, role restrictions, initial PDF submission, missing/invalid fields, duplicate reviewer selection, co-author view-only access, and deadline locks. These are useful checks, but do not try to squeeze every case into the recording.

Test hosted restart persistence separately: restart or redeploy without replacing the volume, then confirm the paper, PDF, reviews, and decision remain. Do not restart during the presentation.

On December 3, 2026, public endpoint checks confirmed a connected database, rejected invalid credentials, and blocked anonymous Administrator access. All six provisioned accounts passed HTTP login, authenticated workspace access, and logout checks. The full hosted browser workflow and persistence across a hosted restart remain to be verified. These results do not claim that the timed rehearsal has been completed.

## Local backup demonstration

The sections below describe the separate local demo. Its prepared paper IDs and shared demo password do not apply to Railway.

## Start the prepared demonstration

Open a terminal in the Part3 project folder. On a fresh checkout, run `npm ci` and `npm run demo:create` once. Then run:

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

## Extended local rehearsal (not the five-minute recording)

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
npm run demo:create
npm run test:demo
```

`npm test` runs the 50 automated tests, including the production configuration checks added during Railway preparation. `npm run test:production` separately checks real production startup and authenticated session persistence across a process restart. `test:desktop` uses temporary data and a fixed test clock to exercise the four-role flow; it does not depend on or modify the prepared demo. `test:demo` starts the actual demo server on a temporary port, signs into the prepared accounts, checks its initial cases, and downloads a PDF. Run the latter against a fresh demo, before changing the prepared cases. Both browser checks close their servers and browsers when finished. Screenshots normally go to `tmp/desktop-verification`.

If Chromium is already installed elsewhere, `PLAYWRIGHT_EXECUTABLE_PATH` can specify its executable. `DESKTOP_TEST_OUTPUT` can choose a screenshot folder. These variables are optional.

## Verified results and boundaries

On December 2, 2026, all 50 automated tests passed after Railway preparation. The complete desktop four-role test, real demo startup check, and production startup check also passed. Coverage includes all 27 complete review combinations, authorization, reviewer privacy, exact deadline boundaries, duplicate assignments, rollback, PDF validation, unchanged review data during overrides, secure cookies, volume configuration, and restart persistence. The demo repeatability test confirms that a second run does not overwrite the first. These are local results, not verification of the live Railway deployment. No domain-table or migration changes were required.

The application is a classroom project with a hosted Railway deployment and a separate local demo. PDF parsing checks readability and format, not malware. There is no public registration or password reset, reviewer reassignment, or final-decision amendment workflow. A crash between file and database operations may leave an unused file; ordinary failures are cleaned up. Back up the database and its uploads together. The supplied Part 1 and Part 2 reports were not modified. This walkthrough verifies the implemented scope; it does not establish compliance with any additional presentation rubric that has not been supplied.
