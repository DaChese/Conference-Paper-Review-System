/*
 * Purpose: handle assigned papers and Reviewer responses.
 */

import { Router } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { problem } from '../services/papers.js';
import { readAssignedPaper, saveRecommendation } from '../services/reviews.js';

export function reviewerRoutes(db, options = {}) {
  const router = Router();
  const now = options.now || Date.now;
  const uploads = path.resolve(
    options.uploadDirectory || fileURLToPath(new URL('../../uploads/', import.meta.url)),
  );
  router.get('/papers', (req, res) =>
    res.json({
      papers: db
        .prepare(
          'SELECT paper_id FROM ReviewAssignment WHERE reviewer_username=? ORDER BY paper_id DESC',
        )
        .all(req.user.username)
        .map((p) => readAssignedPaper(db, p.paper_id, req.user.username, now())),
    }),
  );
  router.get('/papers/:id', (req, res) =>
    res.json({ paper: readAssignedPaper(db, req.params.id, req.user.username, now()) }),
  );
  router.put('/papers/:id/recommendation', (req, res) =>
    res.json({
      paper: saveRecommendation(
        db,
        req.params.id,
        req.user.username,
        req.body?.recommendation,
        now,
      ),
      message: 'Recommendation saved.',
    }),
  );
  router.get('/papers/:id/file', (req, res, next) => {
    const paper = readAssignedPaper(db, req.params.id, req.user.username, now());
    const { paper_file: key } = db
      .prepare('SELECT paper_file FROM Paper WHERE paper_id=?')
      .get(paper.paper_id);
    if (path.basename(key) !== key) throw problem(404, 'Paper file is unavailable.');
    res.download(path.join(uploads, key), paper.original_filename, (error) => {
      if (error && !res.headersSent) next(problem(404, 'Paper file is unavailable.'));
    });
  });
  return router;
}
