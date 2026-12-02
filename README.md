# Conference Paper Review System

A web application that manages conference papers from submission through the final publication decision. Built for CIS 425, the project gives Administrators, Authors, Reviewers, and Program Chairs their own workspace and keeps the review process organized in one place.

## What it does

Administrators set up conferences, define submission and review deadlines, and create Program Chair accounts. Authors submit papers and track their status. Reviewers evaluate assigned papers, while Program Chairs manage assignments and make the final publication decisions.

The system keeps reviewer recommendations separate from the Chair's final decision. This preserves each review while allowing the Chair to choose the publication outcome.

## Main features

### Conference administration

- Create a conference with its location, dates, and deadlines.
- Create and link its Program Chair account in the same transaction.
- Generate unique Chair credentials and confirm successful setup.

### Author submissions

- Submit multiple papers as PDFs up to 10 MiB.
- Add existing co-authors by username.
- Edit a submission before its deadline while keeping the same paper ID.
- View submission details, download papers, and track final outcomes.
- Give co-authors viewing access while reserving edits for the submitting author.

### Reviewer workspace

- View assigned papers and author information.
- Download papers and choose Accept, Neutral, or Reject.
- Update a recommendation before the review deadline, provided no final decision exists.
- Keep each reviewer's response private from other reviewers.

### Program Chair decisions

- Assign exactly three distinct reviewers to each paper.
- Monitor individual responses and overall review progress.
- View the calculated system recommendation.
- Record a final Publish or Do Not Publish decision after all three reviewers respond.
- Override the system recommendation without changing the original reviews.

## How recommendations work

| Review responses | System recommendation |
| --- | --- |
| Fewer than three completed responses | Pending |
| Three Accept responses | Publish |
| At least two Neutral or Reject responses, with all three reviews complete | Do Not Publish |
| Two Accept responses and one Neutral or Reject | Pending |

Authors see **Under Review** until the Chair records a final decision. Once a decision is recorded, the reviewers' responses are locked.

## Technology stack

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

The database uses eight domain tables to represent accounts, roles, conferences, papers, authorship, review assignments, and publication decisions. Session data is stored separately.

## Security and data integrity

Access checks run on the server for every protected workflow. The application uses hashed passwords, CSRF protection, login rate limiting, and HTTP-only session cookies. Production settings enable secure cookies for HTTPS hosting.

Database transactions keep related changes together, including conference and Chair creation, reviewer assignments, and final decisions. Uploaded papers remain private and require an authorized account to download them.

## Interface

The desktop-focused interface uses a forest-green sidebar, light forms, status badges, inline validation, and confirmation messages. Each role sees the actions relevant to its responsibilities.

## Project status

The core workflows are implemented and locally verified. All 50 automated tests passed, along with the desktop walkthrough, prepared-demo checks, and production startup and session-persistence checks.

The application is prepared for a single-instance Railway deployment with persistent storage. Live hosting and the Linux Docker build have not yet been verified. The current scope does not include public registration, password reset, reviewer reassignment, or changes to recorded final decisions.
