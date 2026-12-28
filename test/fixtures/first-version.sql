-- A database as the first version made it (commit 72f7d1d, 7 September 2026),
-- before any column was added to it: written by that commit's own lib/db.js and
-- dumped with sqlite3. The names are made up. test/ops.test.mjs opens it with
-- the current code. Do not bring it up to date; being old is the point.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE games (
      id TEXT PRIMARY KEY,
      pin TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      title TEXT NOT NULL,
      roster_id TEXT,
      started_at INTEGER NOT NULL,
      ended_at INTEGER,
      question_count INTEGER NOT NULL DEFAULT 0,
      player_count INTEGER NOT NULL DEFAULT 0
    );
INSERT INTO games VALUES('old-finished','123456','sample','Cells, week 2',NULL,1788789600000,1788790200000,3,3);
INSERT INTO games VALUES('old-abandoned','654321','sample','Never finished',NULL,1788790300000,NULL,0,0);
CREATE TABLE questions (
      game_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      answer TEXT,
      PRIMARY KEY (game_id, idx)
    );
INSERT INTO questions VALUES('old-finished',0,'choice','Which part of a cell holds the DNA?','Nucleus');
INSERT INTO questions VALUES('old-finished',1,'text','What do plants release in daylight?','oxygen');
INSERT INTO questions VALUES('old-finished',2,'poll','Ready for the test?',NULL);
CREATE TABLE players (
      game_id TEXT NOT NULL,
      name TEXT NOT NULL,
      identifier TEXT,
      score INTEGER NOT NULL DEFAULT 0,
      rank INTEGER,
      PRIMARY KEY (game_id, name)
    );
INSERT INTO players VALUES('old-finished','Robin','S-01',1850,1);
INSERT INTO players VALUES('old-finished','Sam','S-02',800,2);
INSERT INTO players VALUES('old-finished','Kit',NULL,0,3);
INSERT INTO players VALUES('old-abandoned','Robin','S-01',0,NULL);
CREATE TABLE answers (
      game_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      player TEXT NOT NULL,
      response TEXT,
      ms INTEGER,
      correct INTEGER,
      points INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (game_id, idx, player)
    );
INSERT INTO answers VALUES('old-finished',0,'Robin','1',2500,1,900);
INSERT INTO answers VALUES('old-finished',0,'Sam','0',2500,0,0);
INSERT INTO answers VALUES('old-finished',0,'Kit','0',2500,0,0);
INSERT INTO answers VALUES('old-finished',1,'Robin','"oxygen"',2500,1,950);
INSERT INTO answers VALUES('old-finished',1,'Sam','"O2, oxygen"',2500,1,800);
INSERT INTO answers VALUES('old-finished',2,'Robin','0',2500,NULL,0);
INSERT INTO answers VALUES('old-finished',2,'Sam','1',2500,NULL,0);
INSERT INTO answers VALUES('old-finished',2,'Kit','0',2500,NULL,0);
CREATE INDEX answers_by_game ON answers(game_id);
COMMIT;
