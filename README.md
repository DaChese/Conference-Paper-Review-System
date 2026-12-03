# Conference Paper Review System

I built this project for CIS 425 to manage the process of submitting and reviewing papers for a conference. The idea is to give everyone involved a place to do their part, from setting up the conference to deciding which papers get published.

There are four roles: Administrator, Author, Reviewer, and Program Chair. Each role has its own workspace and access to the actions it needs.

## What it does

The process starts with the Administrator creating a conference and its Chair account. Authors can then submit their papers, and the Chair assigns three reviewers to each paper. Once all three reviewers respond, the Chair makes the final publication decision.

One detail I wanted to keep clear is the difference between a recommendation and a final decision. The system calculates a recommendation from the reviews, but the Chair still makes the final call. So even if all three reviewers choose Accept, the Chair can choose Do Not Publish without changing what the reviewers originally said.

## How users get access

For this version, accounts are set up for users and their login details are provided to them directly. Users sign in with those credentials; they do not register themselves or choose their own role.

The person managing the application creates the initial Administrator, Author, and Reviewer accounts through setup commands. The Administrator creates Program Chair accounts through conference setup. Credentials are handed to users separately; the application does not send account emails automatically.

This follows the design's use of existing Author accounts and Administrator-created Chair credentials. The reports do not define how Author and Reviewer accounts are first issued, so I used managed account setup for this implementation.

## Main features

### Administrator

The Administrator enters the conference name, location, dates, and deadlines, along with the Chair's information. The conference and Chair account are created together. If either part fails, neither is saved. After a successful setup, the Administrator receives the generated Chair credentials.

### Author

Authors can submit multiple papers, upload a PDF up to 10 MiB, and add existing co-authors by username. They can also edit a submission before the deadline, and the paper keeps the same ID through those changes.

The submitting author controls the edits. Co-authors can view the paper and download it, but they cannot change the submission. Authors can check their papers' status from their workspace.

### Reviewer

Reviewers can see the papers assigned to them, view the author information, and download the PDFs. For each paper, they choose Accept, Neutral, or Reject.

They can update their response before the review deadline, as long as the Chair has not recorded a final decision. Reviewers only see their own response, so they cannot view the other reviewers' recommendations.

### Program Chair

The Chair assigns exactly three different reviewers and follows their progress. Once all three responses are in, the Chair can record Publish or Do Not Publish as the final decision.

The original reviews stay unchanged, even if the Chair chooses a different outcome from the system recommendation. After the decision is recorded, the reviews are locked.

## How recommendations work

| Review responses | System recommendation |
| --- | --- |
| Fewer than three completed responses | Pending |
| Three Accept responses | Publish |
| At least two Neutral or Reject responses, with all three reviews complete | Do Not Publish |
| Two Accept responses and one Neutral or Reject | Pending |

A paper stays **Under Review** from the Author's perspective until the Chair records a decision. Also, Pending does not always mean a review is missing. It can mean all three reviewers responded, but the combination of responses still leaves the choice to the Chair.

## Tech stack

I used Node.js and Express for the backend, SQLite for the database, and HTML, CSS, and JavaScript for the interface. The frontend uses vanilla JavaScript.

| Area | Technology |
| --- | --- |
| Runtime | Node.js 24 |
| Backend | Express 5 |
| Database | SQLite with better-sqlite3 |
| Frontend | HTML, CSS, and vanilla JavaScript |
| Authentication | Session-based authentication with express-session |
| Password security | Node.js scrypt with random salts |
| Upload handling | Multer and pdf-lib |
| Security middleware | Helmet and express-rate-limit |
| Automated testing | Node.js test runner and Playwright |
| Deployment preparation | Docker, Railway, and GitHub Actions |

I kept the eight domain tables from the project design. They store the accounts, conferences, papers, and review information. Login sessions are stored separately from that project data.

## Security and saved data

The server checks permissions for protected actions. Hiding a button in the interface is not the only access check, so changing a URL does not give someone another role's permissions.

Passwords are stored as salted hashes. I also included CSRF protection, login rate limiting, and HTTP-only session cookies. Production settings use secure cookies for HTTPS.

Related database changes happen together in transactions. For example, assigning three reviewers either saves all three assignments or rolls the operation back. Uploaded papers also stay private and can only be downloaded by someone with access to that paper.

## Interface

I kept the forest-green sidebar and light forms from the design. The interface focuses on desktop use, with status labels, form validation, and confirmation messages to make it clear what happened after each action.

## Where the project stands

The main workflows are implemented and tested locally. All 50 automated tests passed, along with the desktop walkthrough, prepared-demo checks, and production startup and session-persistence checks.

The project is also prepared for a single-instance Railway deployment with persistent storage. The live deployment and Linux Docker build still need to be verified. Public registration, password reset, reviewer reassignment, and changes to a recorded final decision are not part of the current version.
