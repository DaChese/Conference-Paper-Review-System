/*
 * Purpose: validate paper submissions, save PDFs, and handle Author edits.
 */

import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export function problem(status, message, fields) {
  return Object.assign(new Error(message), { status, fields, publicMessage: true });
}
const invalid = (field, message) =>
  problem(400, 'Please correct the highlighted fields.', { [field]: message });
// Reject partial IDs like "12abc" instead of guessing which paper was requested.
export function paperId(value) {
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value)))
    throw problem(404, 'Paper not found.');
  return Number(value);
}
export function readPaper(db, id, username, now = Date.now()) {
  // The Author sees Under Review until a Chair decision exists, even if every review says Accept.
  const row = db
    .prepare(
      `SELECT p.paper_id, p.conference_id, p.paper_title, p.original_filename,
    p.file_size_bytes, c.conference_name, c.submission_deadline, pa.author_kind,
    COALESCE(d.final_decision, 'Under Review') AS status
    FROM Paper p JOIN Conference c USING(conference_id)
    JOIN PaperAuthor pa ON pa.paper_id=p.paper_id AND pa.username=?
    LEFT JOIN PublicationDecision d ON d.paper_id=p.paper_id WHERE p.paper_id=?`,
    )
    .get(username, paperId(id));
  if (!row) throw problem(404, 'Paper not found.');
  row.authors = db
    .prepare(
      `SELECT a.username, a.first_name, a.last_name, pa.author_kind
    FROM PaperAuthor pa JOIN Account a USING(username) WHERE pa.paper_id=?
    ORDER BY CASE pa.author_kind WHEN 'Submitting Author' THEN 0 ELSE 1 END, a.username`,
    )
    .all(row.paper_id);
  // Co-authors can read the submission, but only the submitting Author can change it.
  row.can_edit =
    row.author_kind === 'Submitting Author' && now < Date.parse(row.submission_deadline);
  return row;
}

// CHECK THE UPLOADED PDF ---------------------------
async function validateFile(file, required) {
  if (!file) {
    if (required) throw invalid('paper', 'Choose a PDF file.');
    return;
  }
  if (!file.size || file.size > MAX_PDF_BYTES)
    throw invalid('paper', 'Choose a PDF of 10 MB or less.');
  if (
    !/\.pdf$/i.test(file.originalname) ||
    !file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))
  ) {
    throw invalid('paper', 'Upload a valid PDF file.');
  }
  try {
    // A .pdf name alone is not enough. Check that we can actually read the document and its pages.
    const pdf = await PDFDocument.load(file.buffer, { throwOnInvalidObject: true });
    if (!pdf.getPageCount()) throw new Error('No pages');
  } catch {
    throw invalid(
      'paper',
      'The PDF is damaged, encrypted, or has no pages. Choose a readable PDF.',
    );
  }
}

// CREATE OR UPDATE A SUBMISSION --------------------
export async function savePaper(
  db,
  username,
  input,
  file,
  { uploadDirectory, now = Date.now },
  id,
) {
  const title = typeof input?.paper_title === 'string' ? input.paper_title.trim() : '';
  if (!title || title.length > 300)
    throw invalid('paper_title', 'Enter a title of 1 to 300 characters.');
  const coauthors = input?.coauthors ?? '';
  if (typeof coauthors !== 'string' || coauthors.length > 4096)
    throw invalid('coauthors', 'Enter co-author usernames separated by commas.');
  // Ignore empty entries from extra commas, then check for repeats below.
  const names = coauthors
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length > 50 || new Set(names).size !== names.length || names.includes(username)) {
    throw invalid('coauthors', 'Use up to 50 distinct co-authors, excluding your own username.');
  }
  const conferenceId = Number(input?.conference_id);
  if (!Number.isSafeInteger(conferenceId) || conferenceId < 1)
    throw invalid('conference_id', 'Choose a conference.');
  // A new submission needs a PDF. An edit can keep the one already saved.
  await validateFile(file, !id);
  let newPath;
  let oldKey;
  try {
    const result = db
      .transaction(() => {
        // Check the time when saving, since PDF validation may have taken a moment.
        const time = now();
        if (id) {
          const existing = readPaper(db, id, username, time);
          if (existing.author_kind !== 'Submitting Author')
            throw problem(403, 'Only the submitting author can edit this paper.');
          if (existing.conference_id !== conferenceId)
            throw invalid('conference_id', 'A submitted paper cannot change conferences.');
          oldKey = db.prepare('SELECT paper_file FROM Paper WHERE paper_id=?').get(id).paper_file;
        }
        const conference = db
          .prepare('SELECT submission_deadline FROM Conference WHERE conference_id=?')
          .get(conferenceId);
        if (!conference) throw invalid('conference_id', 'Choose an existing conference.');
        if (time >= Date.parse(conference.submission_deadline))
          throw problem(
            403,
            'The submission deadline has passed. This paper cannot be submitted or edited.',
          );
        // Link existing Author accounts here; entering a name does not create an account.
        for (const name of [username, ...names]) {
          if (
            !db
              .prepare("SELECT 1 FROM AccountRole WHERE username=? AND role_name='Author'")
              .get(name)
          ) {
            throw invalid('coauthors', `No existing Author account matches username: ${name}`);
          }
        }
        let key = oldKey;
        if (file) {
          mkdirSync(uploadDirectory, { recursive: true });
          // Give the stored file its own name so matching upload names do not overwrite it.
          key = `${randomUUID()}.pdf`;
          newPath = path.join(uploadDirectory, key);
          writeFileSync(newPath, file.buffer, { flag: 'wx', mode: 0o600 });
        }
        // Keep a cleaned display name separately from the file name used on disk.
        const filename =
          file &&
          path
            .basename(file.originalname.replaceAll('\\', '/'))
            .replace(/[\x00-\x1f\x7f]/g, '')
            .slice(-200);
        let savedId = id;
        if (id) {
          // Update this record instead of replacing it, so its paper ID stays the same.
          db.prepare('UPDATE Paper SET paper_title=? WHERE paper_id=?').run(title, id);
          if (file)
            db.prepare(
              'UPDATE Paper SET paper_file=?, original_filename=?, file_size_bytes=? WHERE paper_id=?',
            ).run(key, filename, file.size, id);
          db.prepare("DELETE FROM PaperAuthor WHERE paper_id=? AND author_kind='Co-author'").run(
            id,
          );
        } else {
          savedId = Number(
            db
              .prepare(
                'INSERT INTO Paper (conference_id,paper_title,paper_file,original_filename,file_size_bytes) VALUES (?,?,?,?,?)',
              )
              .run(conferenceId, title, key, filename, file.size).lastInsertRowid,
          );
          db.prepare('INSERT INTO PaperAuthor VALUES (?,?,?)').run(
            savedId,
            username,
            'Submitting Author',
          );
        }
        // The paper and its author links all save together, or the transaction rolls back.
        for (const name of names)
          db.prepare('INSERT INTO PaperAuthor VALUES (?,?,?)').run(savedId, name, 'Co-author');
        return readPaper(db, savedId, username, time);
      })
      .immediate();
    // Keep the old PDF until the save succeeds, so a failed edit does not lose it.
    if (file && oldKey) {
      try {
        unlinkSync(path.join(uploadDirectory, oldKey));
      } catch (error) {
        if (error.code !== 'ENOENT')
          console.error('Unable to remove superseded upload:', error.code);
      }
    }
    return result;
  } catch (error) {
    // SQLite cannot undo a file write, so remove the new PDF ourselves if saving fails.
    if (newPath) {
      try {
        unlinkSync(newPath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT')
          console.error('Upload cleanup failed:', cleanupError.code);
      }
    }
    throw error;
  }
}
