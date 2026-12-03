/*
 * Purpose: show assigned papers and save the signed-in reviewer's response.
 */

import { paperId, problem } from './papers.js';

export function readAssignedPaper(db, id, username, now = Date.now()) {
  // Only return this reviewer's response, so the other reviews stay private.
  const paper = db
    .prepare(
      `SELECT p.paper_id,p.paper_title,p.original_filename,c.conference_name,c.review_deadline,
    r.recommendation, EXISTS(SELECT 1 FROM PublicationDecision d WHERE d.paper_id=p.paper_id) AS decided
    FROM ReviewAssignment r JOIN Paper p USING(paper_id) JOIN Conference c USING(conference_id)
    WHERE r.paper_id=? AND r.reviewer_username=?`,
    )
    .get(paperId(id), username);
  if (!paper) throw problem(404, 'Assigned paper not found.');
  paper.authors = db
    .prepare(
      `SELECT a.username,a.first_name,a.last_name FROM PaperAuthor pa JOIN Account a USING(username)
    WHERE pa.paper_id=? ORDER BY CASE pa.author_kind WHEN 'Submitting Author' THEN 0 ELSE 1 END,a.username`,
    )
    .all(paper.paper_id);
  // Explain the lock on the page, whether it came from a decision or the deadline.
  paper.lock_reason = paper.decided
    ? 'A final decision has been recorded. Your recommendation is locked.'
    : now >= Date.parse(paper.review_deadline)
      ? 'The review deadline has passed. Your recommendation is locked.'
      : null;
  paper.can_review = !paper.lock_reason;
  delete paper.decided;
  return paper;
}

export function saveRecommendation(db, id, username, recommendation, now = Date.now) {
  // Check the deadline and decision again when saving; the page may have been open for a while.
  return db
    .transaction(() => {
      const paper = readAssignedPaper(db, id, username, now());
      if (!paper.can_review) throw problem(403, paper.lock_reason);
      if (!['Accept', 'Neutral', 'Reject'].includes(recommendation)) {
        throw problem(400, 'Choose Accept, Neutral, or Reject.', {
          recommendation: 'Select one recommendation.',
        });
      }
      // Update this reviewer's existing response; another save does not add a second review.
      db.prepare(
        'UPDATE ReviewAssignment SET recommendation=? WHERE paper_id=? AND reviewer_username=?',
      ).run(recommendation, paper.paper_id, username);
      return readAssignedPaper(db, paper.paper_id, username, now());
    })
    .immediate();
}
