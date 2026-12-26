CREATE TABLE rooms (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, edit TEXT NOT NULL, review TEXT NOT NULL,
  name TEXT NOT NULL, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
  comments TEXT NOT NULL DEFAULT '[]'
) STRICT;
CREATE TABLE invitations (
  room TEXT REFERENCES rooms(id) ON DELETE CASCADE, token TEXT PRIMARY KEY,
  label TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('editor','reviewer'))
) STRICT;
CREATE INDEX invitations_room ON invitations(room);
CREATE TABLE daily_usage (
  day INTEGER, resource TEXT, principal TEXT, used INTEGER NOT NULL,
  PRIMARY KEY(day,resource,principal)
) STRICT;
