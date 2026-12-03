/*
 * Purpose: handle the Chair workspace, assignments, and decisions.
 */

import { Router } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { problem } from '../services/papers.js';
import { readChairPaper, assignReviewers, decidePaper } from '../services/chair.js';
export function chairRoutes(db, options = {}) {
  const router = Router(),
    now = options.now || Date.now;
  const uploads = path.resolve(
    options.uploadDirectory || fileURLToPath(new URL('../../uploads/', import.meta.url)),
  );
  router.get('/papers', (req, res) =>
    res.json({
      papers: db
        .prepare(
          `SELECT p.paper_id FROM Paper p JOIN Conference c USING(conference_id)
    WHERE c.chair_username=? ORDER BY p.paper_id DESC`,
        )
        .all(req.user.username)
        .map((p) => readChairPaper(db, p.paper_id, req.user.username, now())),
    }),
  );
  router.get('/papers/:id', (req, res) =>
    res.json({ paper: readChairPaper(db, req.params.id, req.user.username, now()) }),
  );
  router.get('/papers/:id/reviewers', (req, res) => {
    readChairPaper(db, req.params.id, req.user.username, now());
    res.json({
      reviewers: db
        .prepare(
          `SELECT a.username,a.first_name,a.last_name FROM Account a JOIN AccountRole r USING(username)
      WHERE r.role_name='Reviewer' ORDER BY a.last_name,a.first_name,a.username`,
        )
        .all(),
    });
  });
  router.post('/papers/:id/assignments', (req, res) =>
    res.status(201).json({
      paper: assignReviewers(db, req.params.id, req.user.username, req.body?.reviewers, now),
    }),
  );
  router.post('/papers/:id/decision', (req, res) =>
    res
      .status(201)
      .json({ paper: decidePaper(db, req.params.id, req.user.username, req.body?.decision, now) }),
  );
  router.get('/papers/:id/file', (req, res, next) => {
    const p = readChairPaper(db, req.params.id, req.user.username, now());
    const { paper_file: key } = db
      .prepare('SELECT paper_file FROM Paper WHERE paper_id=?')
      .get(p.paper_id);
    if (path.basename(key) !== key) throw problem(404, 'Paper file is unavailable.');
    res.download(path.join(uploads, key), p.original_filename, (error) => {
      if (error && !res.headersSent) next(problem(404, 'Paper file is unavailable.'));
    });
  });
  return router;
}
