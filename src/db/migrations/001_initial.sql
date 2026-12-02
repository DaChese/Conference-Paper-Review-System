-- Dates use YYYY-MM-DD; deadlines use UTC YYYY-MM-DDTHH:mm:ssZ.
CREATE TABLE Account (
  username TEXT PRIMARY KEY NOT NULL CHECK (length(trim(username)) BETWEEN 1 AND 64 AND username = trim(username)),
  password_hash TEXT NOT NULL CHECK (length(password_hash) >= 32),
  first_name TEXT NOT NULL CHECK (length(trim(first_name)) > 0),
  last_name TEXT NOT NULL CHECK (length(trim(last_name)) > 0),
  email TEXT NOT NULL CHECK (length(trim(email)) > 0)
) STRICT;

CREATE TABLE AccountRole (
  username TEXT NOT NULL REFERENCES Account(username),
  role_name TEXT NOT NULL CHECK (role_name IN ('Administrator', 'Author', 'Reviewer', 'Program Chair')),
  PRIMARY KEY (username, role_name)
) STRICT;

CREATE TABLE ChairProfile (
  username TEXT PRIMARY KEY NOT NULL REFERENCES Account(username),
  professional_title TEXT NOT NULL CHECK (length(trim(professional_title)) > 0),
  affiliation TEXT NOT NULL CHECK (length(trim(affiliation)) > 0)
) STRICT;

CREATE TABLE Conference (
  conference_id INTEGER PRIMARY KEY CHECK (conference_id > 0),
  conference_name TEXT NOT NULL CHECK (length(trim(conference_name)) > 0),
  city TEXT NOT NULL CHECK (length(trim(city)) > 0),
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL CHECK (length(trim(country)) > 0),
  start_date TEXT NOT NULL CHECK (length(start_date) = 10 AND date(start_date, '+0 days') IS start_date),
  end_date TEXT NOT NULL CHECK (length(end_date) = 10 AND date(end_date, '+0 days') IS end_date),
  submission_deadline TEXT NOT NULL CHECK (length(submission_deadline) = 20 AND strftime('%Y-%m-%dT%H:%M:%SZ', submission_deadline, '+0 seconds') IS submission_deadline),
  review_deadline TEXT NOT NULL CHECK (length(review_deadline) = 20 AND strftime('%Y-%m-%dT%H:%M:%SZ', review_deadline, '+0 seconds') IS review_deadline),
  chair_username TEXT NOT NULL REFERENCES ChairProfile(username),
  CHECK (start_date <= end_date),
  CHECK (submission_deadline < review_deadline)
) STRICT;

CREATE TABLE Paper (
  paper_id INTEGER PRIMARY KEY CHECK (paper_id > 0),
  conference_id INTEGER NOT NULL REFERENCES Conference(conference_id),
  paper_title TEXT NOT NULL CHECK (length(trim(paper_title)) > 0),
  paper_file TEXT NOT NULL UNIQUE CHECK (length(trim(paper_file)) > 0),
  original_filename TEXT NOT NULL CHECK (lower(substr(original_filename, -4)) = '.pdf'),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes BETWEEN 1 AND 10485760),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
) STRICT;

CREATE TABLE PaperAuthor (
  paper_id INTEGER NOT NULL REFERENCES Paper(paper_id),
  username TEXT NOT NULL REFERENCES Account(username),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('Submitting Author', 'Co-author')),
  PRIMARY KEY (paper_id, username)
) STRICT;
CREATE UNIQUE INDEX one_submitting_author ON PaperAuthor(paper_id)
  WHERE author_kind = 'Submitting Author';

CREATE TABLE ReviewAssignment (
  paper_id INTEGER NOT NULL REFERENCES Paper(paper_id),
  reviewer_username TEXT NOT NULL REFERENCES Account(username),
  recommendation TEXT CHECK (recommendation IN ('Accept', 'Neutral', 'Reject')),
  PRIMARY KEY (paper_id, reviewer_username)
) STRICT;

CREATE TABLE PublicationDecision (
  paper_id INTEGER PRIMARY KEY NOT NULL REFERENCES Paper(paper_id),
  final_decision TEXT NOT NULL CHECK (final_decision IN ('Publish', 'Do Not Publish')),
  decided_by TEXT NOT NULL REFERENCES ChairProfile(username),
  decided_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
) STRICT;

CREATE INDEX conferences_by_chair ON Conference(chair_username);
CREATE INDEX papers_by_conference ON Paper(conference_id);
CREATE INDEX papers_by_author ON PaperAuthor(username);
CREATE INDEX assignments_by_reviewer ON ReviewAssignment(reviewer_username);

CREATE TRIGGER paper_conference_is_fixed BEFORE UPDATE OF conference_id ON Paper
WHEN NEW.conference_id != OLD.conference_id
BEGIN SELECT RAISE(ABORT, 'A paper cannot change conferences'); END;

CREATE TRIGGER chair_role_insert BEFORE INSERT ON ChairProfile
WHEN NOT EXISTS (SELECT 1 FROM AccountRole WHERE username = NEW.username AND role_name = 'Program Chair')
BEGIN SELECT RAISE(ABORT, 'Chair profile requires Program Chair role'); END;
CREATE TRIGGER chair_role_update BEFORE UPDATE OF username ON ChairProfile
WHEN NOT EXISTS (SELECT 1 FROM AccountRole WHERE username = NEW.username AND role_name = 'Program Chair')
BEGIN SELECT RAISE(ABORT, 'Chair profile requires Program Chair role'); END;

CREATE TRIGGER author_role_insert BEFORE INSERT ON PaperAuthor
WHEN NOT EXISTS (SELECT 1 FROM AccountRole WHERE username = NEW.username AND role_name = 'Author')
BEGIN SELECT RAISE(ABORT, 'Paper author requires Author role'); END;
CREATE TRIGGER author_role_update BEFORE UPDATE OF username ON PaperAuthor
WHEN NOT EXISTS (SELECT 1 FROM AccountRole WHERE username = NEW.username AND role_name = 'Author')
BEGIN SELECT RAISE(ABORT, 'Paper author requires Author role'); END;

CREATE TRIGGER reviewer_role_insert BEFORE INSERT ON ReviewAssignment
WHEN NOT EXISTS (SELECT 1 FROM AccountRole WHERE username = NEW.reviewer_username AND role_name = 'Reviewer')
BEGIN SELECT RAISE(ABORT, 'Assignment requires Reviewer role'); END;
CREATE TRIGGER reviewer_role_update BEFORE UPDATE OF reviewer_username ON ReviewAssignment
WHEN NOT EXISTS (SELECT 1 FROM AccountRole WHERE username = NEW.reviewer_username AND role_name = 'Reviewer')
BEGIN SELECT RAISE(ABORT, 'Assignment requires Reviewer role'); END;

CREATE TRIGGER role_in_use_delete BEFORE DELETE ON AccountRole
WHEN (OLD.role_name = 'Program Chair' AND EXISTS (SELECT 1 FROM ChairProfile WHERE username = OLD.username))
  OR (OLD.role_name = 'Author' AND EXISTS (SELECT 1 FROM PaperAuthor WHERE username = OLD.username))
  OR (OLD.role_name = 'Reviewer' AND EXISTS (SELECT 1 FROM ReviewAssignment WHERE reviewer_username = OLD.username))
BEGIN SELECT RAISE(ABORT, 'Role is in use'); END;
CREATE TRIGGER role_in_use_update BEFORE UPDATE ON AccountRole
WHEN (NEW.username != OLD.username OR NEW.role_name != OLD.role_name) AND (
  (OLD.role_name = 'Program Chair' AND EXISTS (SELECT 1 FROM ChairProfile WHERE username = OLD.username))
  OR (OLD.role_name = 'Author' AND EXISTS (SELECT 1 FROM PaperAuthor WHERE username = OLD.username))
  OR (OLD.role_name = 'Reviewer' AND EXISTS (SELECT 1 FROM ReviewAssignment WHERE reviewer_username = OLD.username)))
BEGIN SELECT RAISE(ABORT, 'Role is in use'); END;

CREATE TRIGGER three_reviewers_insert BEFORE INSERT ON ReviewAssignment
WHEN (SELECT count(*) FROM ReviewAssignment WHERE paper_id = NEW.paper_id) >= 3
BEGIN SELECT RAISE(ABORT, 'A paper can have only three reviewers'); END;
CREATE TRIGGER three_reviewers_update BEFORE UPDATE OF paper_id ON ReviewAssignment
WHEN NEW.paper_id != OLD.paper_id AND (SELECT count(*) FROM ReviewAssignment WHERE paper_id = NEW.paper_id) >= 3
BEGIN SELECT RAISE(ABORT, 'A paper can have only three reviewers'); END;

CREATE TRIGGER decided_reviews_insert BEFORE INSERT ON ReviewAssignment
WHEN EXISTS (SELECT 1 FROM PublicationDecision WHERE paper_id = NEW.paper_id)
BEGIN SELECT RAISE(ABORT, 'Reviews are locked after a final decision'); END;
CREATE TRIGGER decided_reviews_update BEFORE UPDATE ON ReviewAssignment
WHEN EXISTS (SELECT 1 FROM PublicationDecision WHERE paper_id IN (OLD.paper_id, NEW.paper_id))
BEGIN SELECT RAISE(ABORT, 'Reviews are locked after a final decision'); END;
CREATE TRIGGER decided_reviews_delete BEFORE DELETE ON ReviewAssignment
WHEN EXISTS (SELECT 1 FROM PublicationDecision WHERE paper_id = OLD.paper_id)
BEGIN SELECT RAISE(ABORT, 'Reviews are locked after a final decision'); END;

CREATE TRIGGER final_decision_insert BEFORE INSERT ON PublicationDecision
BEGIN
  SELECT CASE WHEN (SELECT count(recommendation) FROM ReviewAssignment WHERE paper_id = NEW.paper_id) != 3
    THEN RAISE(ABORT, 'A final decision requires three completed reviews') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM Paper JOIN Conference USING (conference_id)
    WHERE paper_id = NEW.paper_id AND chair_username = NEW.decided_by)
    THEN RAISE(ABORT, 'Decision must belong to the conference chair') END;
END;
CREATE TRIGGER final_decision_update BEFORE UPDATE ON PublicationDecision
BEGIN
  SELECT CASE WHEN NEW.paper_id != OLD.paper_id THEN RAISE(ABORT, 'A decision cannot change papers') END;
  SELECT CASE WHEN (SELECT count(recommendation) FROM ReviewAssignment WHERE paper_id = NEW.paper_id) != 3
    THEN RAISE(ABORT, 'A final decision requires three completed reviews') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM Paper JOIN Conference USING (conference_id)
    WHERE paper_id = NEW.paper_id AND chair_username = NEW.decided_by)
    THEN RAISE(ABORT, 'Decision must belong to the conference chair') END;
END;
-- No decision-removal workflow is in scope; deleting would silently unlock reviews.
CREATE TRIGGER final_decision_delete BEFORE DELETE ON PublicationDecision
BEGIN SELECT RAISE(ABORT, 'A recorded final decision cannot be deleted'); END;
