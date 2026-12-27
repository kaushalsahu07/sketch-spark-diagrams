CREATE TABLE personal_boards (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  tag TEXT NOT NULL,
  name TEXT NOT NULL,
  modified INTEGER NOT NULL,
  starred INTEGER NOT NULL,
  trashed INTEGER NOT NULL,
  PRIMARY KEY(owner,id)
) STRICT;

CREATE TABLE personal_parts (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  part INTEGER NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY(owner,id,part),
  FOREIGN KEY(owner,id) REFERENCES personal_boards(owner,id) ON DELETE CASCADE
) STRICT;
