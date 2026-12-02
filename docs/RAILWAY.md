# Publish the Conference Paper Review System

This application can host a small class demonstration on Railway with one service instance and one persistent volume. It uses SQLite, not a separate database service. Keep the database, session database, and uploaded PDFs on the same volume. No public registration or password reset is implemented; create accounts through the included commands.

## Repository layout

Use **Part3 itself as the repository root**. `package.json`, `Dockerfile`, `railway.json`, and `.github/` belong at the top level. Do not upload the entire coursework parent directory. The two course reports are supporting documents, not required runtime files; review their contents before making a repository public. A private repository is suitable for deployment.

From the Part3 terminal:

```powershell
git init -b main
git add .
git diff --cached --stat
git status --short
git commit -m "Prepare conference review system for Railway"
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPOSITORY.git
git push -u origin main
```

Create an empty GitHub repository first. Replace the example URL. Review the staged file list before committing. `.env`, databases, uploaded papers, demo credentials, session secrets, dependencies, and temporary test output are ignored. The Docker build uses an allowlist and never copies local data or course reports into the image. GitHub Actions runs automated tests, desktop checks, demo checks, and a Linux Docker build after pushing.

## Railway service

1. Create a project and connect the GitHub repository. Use the repository root; do not select a nested `Part3` directory if Part3 is already the repository root.
2. Attach a persistent volume to the service at **`/data`** before deploying. Railway supplies `RAILWAY_VOLUME_MOUNT_PATH`. The server refuses Railway startup without it, or when configured database/upload paths are outside it.
3. Set these service variables:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `HOST` | `0.0.0.0` |
   | `TRUST_PROXY_HOPS` | `1` for the Railway edge directly in front of this service |
   | `SESSION_SECRET` | A newly generated random secret, at least 32 characters |

   Generate a secret locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`, then paste it into Railway Variables. Keep it stable across redeployments. Do not commit it. Do not copy your local `.env` to Railway. Leave `DATABASE_PATH`, `UPLOAD_DIRECTORY`, and `DATA_DIRECTORY` unset so the volume defaults apply. Railway supplies `PORT`.
4. Use the Dockerfile build and its default start command. `railway.json` configures `/health`, a 120-second health check timeout, and one replica. Do not set a pre-deploy migration command: volume files are available at service startup, where migrations already run.
5. Deploy and generate a public HTTPS domain. Keep one replica in one region. Do not enable serverless sleeping for the demonstration. The container runs as root to match Railway volume ownership. It only exposes the application HTTP service; do not add a public TCP proxy. Reassess proxy trust if you add another ingress layer.

Persistent paths are `/data/conference.sqlite`, `/data/sessions.sqlite`, and `/data/uploads/`. SQLite also creates WAL/SHM files while running. The HTTPS cookie is Secure, HttpOnly, and SameSite=Lax. Production enables HTTPS security headers. `/health` checks both databases and creates no browser session.

## Create the hosted accounts

Open an SSH session in the **running Railway service** using its dashboard's Copy SSH Command or the Railway CLI. Then run:

```sh
cd /app
npm run admin:create -- admin
npm run author:create -- alice Alice Example alice@example.test
npm run author:create -- bob Bob Example bob@example.test
npm run reviewer:create -- jordan Jordan Lee jordan@example.test
npm run reviewer:create -- casey Casey Morgan casey@example.test
npm run reviewer:create -- morgan Morgan Rivera morgan@example.test
```

Use names and addresses appropriate for your demonstration. Each command prints a generated password once and refuses to overwrite an existing account. Save these credentials privately. The Administrator creates conferences and Chair accounts through the website. Do not run account creation during every deployment, and do not use `railway run` for this step: that runs locally with Railway variables, not inside the hosted container and volume.

The local prepared demo and its shared-password accounts are deliberately not included in the production image. Use the standard hosted application for the Railway demo. No local accounts, papers, passwords, or PDFs are uploaded automatically.

## Hosted acceptance check

Local verification commands are `npm test`, `npm run test:production`, `npm run test:desktop`, and `npm run test:demo`. The last command expects an existing fresh local demo. `npm run demo:create` creates one without deleting earlier runs. These local commands do not deploy anything.

Before sharing the URL:

1. Visit `/health` and expect HTTP 200 with `status: ok`.
2. Try an incorrect password, then sign in as Administrator over HTTPS. In browser developer tools, verify `cprs.sid` is Secure and HttpOnly. Confirm logout invalidates the session.
3. Create a conference and Chair. Save the generated credentials. Create an Author submission with a small sample PDF and add the existing co-author. Check the download and role restrictions.
4. Assign three reviewers as Chair, submit their recommendations, record a final decision, and confirm the Author's status and locked Reviewer controls.
5. Redeploy or restart the service without replacing the volume. Confirm the conference, paper, PDF, reviews, and final outcome still exist. An unexpired session should survive if `SESSION_SECRET` stayed unchanged.
6. Check service logs for errors. The GitHub checks and local tests do not replace this real hosted verification.

If login repeatedly returns to the sign-in page, check HTTPS, `NODE_ENV`, `TRUST_PROXY_HOPS`, and the browser's cookie flags. If startup refuses the data paths, remove local path variables and confirm the volume is mounted at `/data`. Do not disable secure cookies to work around a proxy configuration issue.

## Backups and operating limits

Enable Railway volume backups and verify a restore on a separate test service. Back up the database and uploaded PDFs together; copying only `conference.sqlite` from a live WAL database can lose committed data. For a manual file backup, stop writes and shut down the service cleanly before copying the entire volume. Retain the same session secret only if restoring sessions is intended.

Volume-backed deployments can have brief downtime. This single-instance SQLite design is appropriate for a classroom demo, not a claim of high availability or arbitrary traffic capacity. Reviewers and Authors need provisioned accounts. There is no password reset, reviewer reassignment, decision amendment, email delivery, or malware scanner. PDF validation checks file format, not malware. Use sample papers for demonstrations. Login rate limits are held in memory and reset when the process restarts.

## Sources

- [Railway volumes](https://docs.railway.com/volumes)
- [Railway health checks](https://docs.railway.com/deployments/healthchecks)
- [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles)
- [Railway SSH](https://docs.railway.com/cli/ssh)
- [Railway run executes locally](https://docs.railway.com/cli/run)
- [Express proxy configuration](https://expressjs.com/guide/behind-proxies/)
