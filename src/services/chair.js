/*
 * Purpose: handle reviewer assignments, review progress, and the Chair's final decision.
 */

import { paperId, problem } from './papers.js';
import { createReviewerAssignments } from '../db/assignments.js';

// REVIEW RESULTS ----------------------------------
export function systemRecommendation(reviews) {
  // This gives the Chair a recommendation. It does not set the paper's final outcome.
  const completed = reviews.filter((value) => ['Accept', 'Neutral', 'Reject'].includes(value));
  if (reviews.length !== 3 || completed.length !== 3)
    return { value: 'Pending', reason: 'Waiting for three completed reviews.' };
  if (completed.every((value) => value === 'Accept'))
    return { value: 'Publish', reason: 'All three reviewers chose Accept.' };
  if (completed.filter((value) => value !== 'Accept').length >= 2)
    return { value: 'Do Not Publish', reason: 'At least two reviewers chose Neutral or Reject.' };
  // All three answered here, but this combination still leaves the choice to the Chair.
  return {
    value: 'Pending',
    reason:
      'Two reviewers chose Accept and one chose Neutral or Reject. The Chair must choose the final outcome.',
  };
}

// PAPER DETAILS AND CHAIR ACCESS -------------------
export function readChairPaper(db, id, username, now = Date.now()) {
  // Check the Chair's conference too, so changing a paper ID cannot open someone else's paper.
  const p = db
    .prepare(
      `SELECT p.paper_id,p.paper_title,p.original_filename,c.conference_id,c.conference_name,c.review_deadline,
    d.final_decision,d.decided_at FROM Paper p JOIN Conference c USING(conference_id)
    LEFT JOIN PublicationDecision d USING(paper_id) WHERE p.paper_id=? AND c.chair_username=?`,
    )
    .get(paperId(id), username);
  if (!p) throw problem(404, 'Paper not found in your conferences.');
  p.authors = db
    .prepare(
      `SELECT a.username,a.first_name,a.last_name FROM PaperAuthor pa JOIN Account a USING(username)
    WHERE pa.paper_id=? ORDER BY CASE pa.author_kind WHEN 'Submitting Author' THEN 0 ELSE 1 END,a.username`,
    )
    .all(p.paper_id);
  p.reviews = db
    .prepare(
      `SELECT r.reviewer_username,a.first_name,a.last_name,r.recommendation FROM ReviewAssignment r
    JOIN Account a ON a.username=r.reviewer_username WHERE r.paper_id=? ORDER BY r.reviewer_username`,
    )
    .all(p.paper_id);
  // An assignment is not a completed review until the reviewer has chosen a response.
  p.completed_reviews = p.reviews.filter((r) => r.recommendation !== null).length;
  p.system_recommendation = systemRecommendation(p.reviews.map((r) => r.recommendation));
  p.can_assign = !p.final_decision && p.reviews.length === 0 && now < Date.parse(p.review_deadline);
  // A complete set of reviews can still be Pending. Completion is what allows the final choice.
  p.can_decide = !p.final_decision && p.reviews.length === 3 && p.completed_reviews === 3;
  return p;
}

// SAVE THE THREE REVIEWER ASSIGNMENTS --------------
export function assignReviewers(db, id, username, reviewers, now = Date.now) {
  return db
    .transaction(() => {
      const p = readChairPaper(db, id, username, now());
      if (p.reviews.length || p.final_decision)
        throw problem(409, 'Reviewer assignments already exist and cannot be replaced.');
      if (!p.can_assign) throw problem(403, 'The review deadline has passed.');
      if (
        !Array.isArray(reviewers) ||
        reviewers.length !== 3 ||
        reviewers.some((r) => typeof r !== 'string' || !r.trim()) ||
        new Set(reviewers).size !== 3
      ) {
        throw problem(400, 'Choose exactly three distinct reviewers.');
      }
      for (const name of reviewers)
        if (
          !db
            .prepare("SELECT 1 FROM AccountRole WHERE username=? AND role_name='Reviewer'")
            .get(name)
        )
          throw problem(400, 'Every selection must be an existing Reviewer account.');
      // Use the shared helper so a failed insert cannot leave just one or two assignments.
      createReviewerAssignments(db, p.paper_id, reviewers);
      return readChairPaper(db, p.paper_id, username, now());
    })
    .immediate();
}

// RECORD THE FINAL OUTCOME -------------------------
export function decidePaper(db, id, username, decision, now = Date.now) {
  return db
    .transaction(() => {
      const p = readChairPaper(db, id, username, now());
      if (p.final_decision) throw problem(409, 'A final decision has already been recorded.');
      if (!p.can_decide)
        throw problem(409, 'All three reviewers must respond before you record a final decision.');
      // Pending belongs to the system recommendation, not the Chair's final decision.
      if (!['Publish', 'Do Not Publish'].includes(decision))
        throw problem(400, 'Choose Publish or Do Not Publish.');
      // Save the decision separately so an override keeps every reviewer's original response.
      db.prepare(
        'INSERT INTO PublicationDecision (paper_id,final_decision,decided_by,decided_at) VALUES (?,?,?,?)',
      ).run(p.paper_id, decision, username, new Date(now()).toISOString().replace('.000Z', 'Z'));
      return readChairPaper(db, p.paper_id, username, now());
    })
    .immediate();
}
