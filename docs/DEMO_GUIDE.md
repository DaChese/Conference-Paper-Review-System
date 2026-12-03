# Conference Paper Review System demonstration guide

The main presentation uses the hosted Railway site in a desktop browser:

**https://conference-paper-review-system-production.up.railway.app**

The story follows one paper from submission to the Chair's final decision. The local prepared demo is a backup and uses separate accounts and data.

## Prepare the hosted accounts before recording

The hosted accounts `admin`, `alice`, `bob`, `jordan`, `casey`, and `morgan` have been created. On this computer, their generated passwords are saved in `data/railway-demo-credentials.txt`, which is ignored by Git. Use that file for the hosted presentation; the local demo credentials are different. Do not rerun the creation commands for these existing accounts.

The commands below are for setting up a new hosted environment:

Open an SSH session in the running Railway service using the dashboard's Copy SSH Command. Run these commands inside the service, not in your local project terminal:

```sh
cd /app
npm run admin:create -- admin
npm run author:create -- alice Alice Example alice@example.test
npm run author:create -- bob Bob Example bob@example.test
npm run reviewer:create -- jordan Jordan Lee jordan@example.test
npm run reviewer:create -- casey Casey Morgan casey@example.test
npm run reviewer:create -- morgan Morgan Rivera morgan@example.test
```

Each command generates its own password and prints it once. Save the output privately outside version control, such as the Git-ignored credentials file above. Do not show passwords in the recording. If a username already exists, the command refuses to overwrite it; use the saved credentials or choose a different username and note it for the walkthrough.

The Administrator creates the Chair account through Conference setup. Save that generated username and password too. Accounts are assigned to users; there is no public signup page.

Pushing code does not create these accounts or copy the local demo database to Railway. The local `credentials.txt` only works with its local demo run. Also, `railway run` executes locally; use an actual SSH session for hosted setup. See [Railway setup](RAILWAY.md) for deployment settings.

## Before the presentation

- Sign in once with every hosted account and confirm each opens the correct workspace.
- Have a small sample PDF ready. The local demo's `sample-paper.pdf` is fine to upload to the hosted app.
- Prepare a rehearsal conference with submission and review deadlines in the future. Create a separate conference or fresh paper for the recording, since recorded final decisions cannot be changed.
- Keep the generated Chair credentials in a private window. Pause or hide the recording when copying them.
- Use the paper ID shown by the hosted site. Hosted IDs will not necessarily match the local prepared examples below.
- Rehearse the five-minute demo once. Keep the local version ready in case the connection drops.

## Presentation script: 10 minutes maximum

### 0:00-2:00 - Two slides at most

**ON SCREEN:** Slide 1, project overview.

**SAY:** "I built a conference paper review system with four roles: Administrator, Author, Reviewer, and Program Chair. The idea is to follow a paper through the whole process, from submitting it to getting a final decision. Each account sees the actions that belong to its role."

**ON SCREEN:** Slide 2, environment and design choices.

**SAY:** "The app uses Node.js and Express, with SQLite for the database and HTML, CSS, and JavaScript for the interface. I'm running this demo on Railway, where the database and uploaded papers use persistent storage. I kept the eight domain tables from the design. Sessions use a separate database, and I added decision attribution so we know which Chair recorded the outcome. Accounts are provided to users instead of having a public signup form."

### 2:00-5:00 - Code highlight: reviews and the final decision

**ON SCREEN:** Open `src/services/chair.js` in the editor. Start at `systemRecommendation`, then show `readChairPaper` and `decidePaper`.

**SAY:** "The part I want to highlight is how the system handles reviews without replacing the Chair's decision. First, it waits for three completed responses. Three Accept responses produce Publish. Two or more Neutral or Reject responses produce Do Not Publish. Two Accept responses and one other response still produce Pending."

**ACTION:** Point to `can_decide`, then the transaction in `decidePaper`.

**SAY:** "Pending can mean we're still waiting, or it can mean the reviews are complete but don't meet either recommendation rule. So the code checks whether all three people answered before letting the Chair decide. It also checks that this paper belongs to the signed-in Chair."

**ACTION:** Point to the insert into `PublicationDecision`. Briefly show `readPaper` in `src/services/papers.js`.

**SAY:** "The final decision is saved separately from the reviews. That lets the Chair disagree with the system while keeping everyone's original response. The Author sees Under Review until that final decision exists. The transaction also keeps a failed save from leaving a partial change."

### 5:00-10:00 - Hosted demo story

**5:00-5:45 - ADMINISTRATOR**

**ACTION:** Sign in as `admin`. Create a conference with future deadlines and Chair details. Show the success confirmation, keeping the generated password off the recording.

**SAY:** "First, the Administrator sets up the conference and its Chair together. The Chair gets a generated login, and the two records are saved as one operation."

**5:45-6:30 - AUTHOR**

**ACTION:** Log out. Sign in as `alice`. Submit the sample PDF to the new conference, with `bob` as a co-author. Note the paper ID. Edit its title and save without replacing the PDF.

**SAY:** "Now Alice submits a paper and links an existing co-author. She can edit before the submission deadline, and the paper keeps the same ID. Leaving the file field empty keeps the PDF already submitted."

**6:30-7:15 - PROGRAM CHAIR**

**ACTION:** Sign in with the newly generated Chair credentials. Open that paper. Try a repeated reviewer selection to show validation, then assign `jordan`, `casey`, and `morgan`.

**SAY:** "The Chair assigns three different reviewers. The system rejects duplicate choices. Right now, there are no responses, so the recommendation is Pending and the Chair cannot record a final decision yet."

**7:15-8:30 - REVIEWERS**

**ACTION:** Sign in as each reviewer, logging out between accounts. Open the paper and save Accept. With the first reviewer, show the author names and PDF download.

**SAY:** "Each reviewer can see the assigned paper and its authors, download the PDF, and save one overall recommendation. They can update their own response while reviews are open. They do not see the other reviewers' responses."

**8:30-9:15 - PROGRAM CHAIR**

**ACTION:** Return as Chair. Show three Accept responses and the system recommendation Publish. Record Do Not Publish to demonstrate an override.

**SAY:** "All three reviews are in, so the system recommends Publish. For this example, the Chair chooses Do Not Publish. The final outcome changes, but the original Accept responses stay there."

**9:15-10:00 - AUTHOR AND REVIEWER**

**ACTION:** Return as `alice` and show Do Not Publish. Then sign in as one reviewer and show the saved Accept response with locked controls. Log out.

**SAY:** "The Author now sees the Chair's final outcome. The reviewer can still read the paper and their saved response, but the recommendation is locked after the decision. So that completes the paper's path through the system."

## Hosted rehearsal checks

Before recording, also check an incorrect password, an unauthorized role URL, and a PDF download. Confirm a co-author can view but cannot edit. Reopen the paper after a normal logout and login to check the saved result.

Test restart persistence separately before the presentation: restart or redeploy the Railway service without replacing its volume, then confirm the paper, PDF, reviews, and final decision remain. Do not restart the service during the timed demo.

Public endpoint checks have confirmed that the site responds, health reports a connected database, invalid credentials are rejected, and anonymous Administrator access is blocked. On December 3, 2026, all six hosted accounts passed HTTP checks for successful login, authenticated session persistence between requests, access to their role workspace, and logout. The complete hosted browser story, Chair setup, PDF submission, review-to-decision flow, and persistence across a hosted restart still need rehearsal. These login checks do not establish those remaining results.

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
