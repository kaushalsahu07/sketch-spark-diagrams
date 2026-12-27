CREATE TABLE room_shortcuts (
  account TEXT NOT NULL,
  room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  opened INTEGER NOT NULL,
  PRIMARY KEY(account,room,token)
) STRICT;
CREATE INDEX room_shortcuts_room ON room_shortcuts(room,token);
