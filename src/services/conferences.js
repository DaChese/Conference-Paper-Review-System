/*
 * Purpose: check conference input and create its Chair account.
 */

import { generatePassword, hashPassword } from './passwords.js';

export function validateConference(input) {
  const data = {},
    errors = {};
  // Pull out the expected form fields. The server picks the Chair role and username.
  const fields = [
    'conference_name',
    'city',
    'state',
    'country',
    'start_date',
    'end_date',
    'submission_deadline',
    'review_deadline',
    'first_name',
    'last_name',
    'email',
    'professional_title',
    'affiliation',
  ];
  for (const field of fields) {
    data[field] = typeof input?.[field] === 'string' ? input[field].trim() : '';
    if (!data[field] && field !== 'state') errors[field] = 'This field is required.';
    if (data[field].length > 200) errors[field] = 'Use 200 characters or fewer.';
  }
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))
    errors.email = 'Enter a valid email address.';
  // Check the date again because JavaScript can roll a bad day into the next month.
  for (const field of ['start_date', 'end_date']) {
    const value = data[field];
    if (
      value &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value)
    )
      errors[field] = 'Enter a valid date.';
  }
  // Deadlines need a full UTC timestamp so every user is checked against the same moment.
  for (const field of ['submission_deadline', 'review_deadline']) {
    const value = data[field];
    if (
      value &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().replace('.000Z', 'Z') !== value)
    )
      errors[field] = 'Enter a valid deadline.';
  }
  // Compare dates only after their formats pass, so bad input does not cause misleading errors.
  if (!errors.start_date && !errors.end_date && data.start_date > data.end_date)
    errors.end_date = 'End date must be on or after the start date.';
  if (
    !errors.submission_deadline &&
    !errors.review_deadline &&
    data.submission_deadline >= data.review_deadline
  )
    errors.review_deadline = 'Review deadline must be after the submission deadline.';
  // Send the field errors back together so the user can fix the form.
  if (Object.keys(errors).length) {
    const error = new Error('Please correct the highlighted fields.');
    error.status = 400;
    error.fields = errors;
    throw error;
  }
  return data;
}

export async function createConference(db, input) {
  const data = validateConference(input);
  const password = generatePassword();
  // Hash the password first so the database is not locked while we wait.
  const hash = await hashPassword(password);
  // Save the conference and Chair together. If one part fails, roll back the whole setup.
  return db
    .transaction(() => {
      const base =
        `chair.${data.first_name}.${data.last_name}`
          .toLowerCase()
          .replace(/[^a-z0-9.]/g, '')
          .slice(0, 48) || 'chair';
      // Two chairs can have the same name. Add a number when that username is already taken.
      let username = base,
        suffix = 1;
      while (db.prepare('SELECT 1 FROM Account WHERE username = ?').get(username))
        username = `${base}.${++suffix}`;
      db.prepare('INSERT INTO Account VALUES (?, ?, ?, ?, ?)').run(
        username,
        hash,
        data.first_name,
        data.last_name,
        data.email,
      );
      // Give this new account the Chair role and keep its professional details in ChairProfile.
      db.prepare('INSERT INTO AccountRole VALUES (?, ?)').run(username, 'Program Chair');
      db.prepare('INSERT INTO ChairProfile VALUES (?, ?, ?)').run(
        username,
        data.professional_title,
        data.affiliation,
      );
      // Link the conference to the username created in this same transaction.
      const result = db
        .prepare(
          `INSERT INTO Conference (conference_name, city, state, country, start_date, end_date,
      submission_deadline, review_deadline, chair_username) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          data.conference_name,
          data.city,
          data.state,
          data.country,
          data.start_date,
          data.end_date,
          data.submission_deadline,
          data.review_deadline,
          username,
        );
      // Show the password in this confirmation only. Save just the hash in the database.
      return {
        conference_id: Number(result.lastInsertRowid),
        conference_name: data.conference_name,
        username,
        password,
      };
    })
    .immediate();
}
