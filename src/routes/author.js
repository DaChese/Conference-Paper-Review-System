/*
 * Purpose: handle Author requests and private paper downloads.
 */

import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_PDF_BYTES, problem, paperId, readPaper, savePaper } from '../services/papers.js';

export function authorRoutes(db, options = {}) {
  const router = Router();
  const uploadDirectory = path.resolve(
    options.uploadDirectory || fileURLToPath(new URL('../../uploads/', import.meta.url)),
  );
  const now = options.now || Date.now;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES, files: 1, fields: 3, fieldSize: 4096, parts: 4 },
  }).single('paper');
  const receive = (req, res, next) =>
    upload(req, res, (error) => {
      if (!error) return next();
      next(
        problem(400, 'Please correct the highlighted fields.', {
          paper:
            error.code === 'LIMIT_FILE_SIZE'
              ? 'Choose a PDF of 10 MB or less.'
              : 'Upload one PDF with the submission fields.',
        }),
      );
    });
  router.get('/conferences', (_req, res) =>
    res.json({
      conferences: db
        .prepare(
          `SELECT conference_id,conference_name,city,state,country,start_date,end_date,submission_deadline
    FROM Conference ORDER BY start_date,conference_id`,
        )
        .all()
        .map((c) => ({ ...c, open: now() < Date.parse(c.submission_deadline) })),
    }),
  );
  router.get('/papers', (req, res) =>
    res.json({
      papers: db
        .prepare('SELECT paper_id FROM PaperAuthor WHERE username=? ORDER BY paper_id DESC')
        .all(req.user.username)
        .map((p) => readPaper(db, p.paper_id, req.user.username, now())),
    }),
  );
  router.get('/papers/:id', (req, res) =>
    res.json({ paper: readPaper(db, req.params.id, req.user.username, now()) }),
  );
  router.get('/papers/:id/file', (req, res, next) => {
    const paper = readPaper(db, req.params.id, req.user.username, now());
    const { paper_file: key } = db
      .prepare('SELECT paper_file FROM Paper WHERE paper_id=?')
      .get(paper.paper_id);
    if (path.basename(key) !== key) throw problem(404, 'Paper file is unavailable.');
    res.download(path.join(uploadDirectory, key), paper.original_filename, (error) => {
      if (error && !res.headersSent) next(problem(404, 'Paper file is unavailable.'));
    });
  });
  router.post('/papers', receive, async (req, res) =>
    res.status(201).json({
      paper: await savePaper(db, req.user.username, req.body, req.file, { uploadDirectory, now }),
    }),
  );
  router.put(
    '/papers/:id',
    (req, _res, next) => {
      const paper = readPaper(db, req.params.id, req.user.username, now());
      if (paper.author_kind !== 'Submitting Author')
        throw problem(403, 'Only the submitting author can edit this paper.');
      if (!paper.can_edit) throw problem(403, 'The submission deadline has passed.');
      next();
    },
    receive,
    async (req, res) =>
      res.json({
        paper: await savePaper(
          db,
          req.user.username,
          req.body,
          req.file,
          { uploadDirectory, now },
          paperId(req.params.id),
        ),
      }),
  );
  return router;
}
