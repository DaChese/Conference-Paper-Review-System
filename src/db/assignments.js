/*
 * Purpose: save exactly three reviewer assignments together.
 */

// The Chair service checks who can assign reviewers. This helper makes sure
// all three assignments are saved together, or none of them are saved.
export function createReviewerAssignments(db, paperId, reviewers) {
  if (
    !Array.isArray(reviewers) ||
    reviewers.length !== 3 ||
    reviewers.some((name) => typeof name !== 'string' || !name.trim()) ||
    new Set(reviewers).size !== 3
  ) {
    throw new Error('Exactly three distinct reviewer usernames are required');
  }
  // We save all three together. An invalid reviewer should not leave one or two assignments behind.
  return db
    .transaction(() => {
      if (db.prepare('SELECT 1 FROM ReviewAssignment WHERE paper_id = ?').get(paperId)) {
        throw new Error('This paper already has reviewer assignments');
      }
      const insert = db.prepare(
        'INSERT INTO ReviewAssignment (paper_id, reviewer_username) VALUES (?, ?)',
      );
      for (const username of reviewers) insert.run(paperId, username);
    })
    .immediate();
}
