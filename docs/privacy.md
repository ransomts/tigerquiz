# Student data, and what could go wrong

What tigerquiz keeps about people, who can see it, and which misuse it does and
does not prevent. It describes the software. Whether a course may use it this way
is for the institution to say.

## What is kept

| What | Where | Until |
| --- | --- | --- |
| Nickname, and the name or ID typed when joining | The database, `data/tigerquiz.db` | The report is deleted |
| Every answer, whether it was right, how long it took, and the score | The database | The report is deleted |
| Photos and PDFs handed in | `data/uploads/` | The report is deleted |
| Class lists: names, IDs, usernames | `quizzes/rosters/` | Somebody deletes the list |
| Instructors who have signed in: campus username, name, first and last visit | The database | No way to remove them yet |
| All of the database and the files | Wherever `deploy/backup.sh` puts them | 30 days, unless told otherwise |
| Data replaced by a restore | `data/before-restore-*` | Somebody deletes it |
| PIN, nickname and ID, to get back in after a refresh | That browser tab | The tab is closed, or the game ends |

Nothing is removed by age. Deleting a report does not touch the backups made
before it, which keep a copy until they are rotated out. The log has PINs, quiz
titles and class list titles, not student names.

Network addresses are held in memory to limit PIN guessing, and not written down
by the app. A proxy in front usually logs them itself.

**Who else is told:** nobody, unless a quiz says so. There are no trackers and no
outside fonts or scripts. But a picture given as a web address is fetched from that
site by every phone, and a YouTube or linked clip by the host's screen. Put the
file in `quizzes/images/` or `quizzes/media/` to avoid it.

**Anonymous questions** are stored without a name. In homework they are stored in
the order they arrived, which may give somebody away (story S6).

## Who can see it

| | Sign-in off | Sign-in on |
| --- | --- | --- |
| Reports, class lists | Anybody who can open the teacher pages | The instructor who owns them |
| Who that is | Whatever the proxy's password allows. **With no proxy, everybody** | Whoever the campus sign-in says |

Students see their own answers and result, and in a game the names and scores on
the leaderboard. Whoever runs the server can read everything.

## What could go wrong

| Somebody could | Now | Left over |
| --- | --- | --- |
| Guess PINs to find games | Wrong guesses are limited for each network address | Many addresses at once would get further |
| Join under a classmate's name | A class list limits it to real names | Names are easy to type. Do not hang much credit on it (O6, H17) |
| Answer from outside the room | Nothing prevents it | A PIN can be passed on |
| Work out the answer from what a phone is sent | It is not sent before the reveal | |
| Put something rude on the projector | Nicknames are checked, and players can be removed | Written answers and word clouds are shown as typed |
| Hand in a harmful file | Photos and PDFs only, 10 MB each, opened from the reports page | The type is what the phone claimed, and the file is not scanned |
| Stop the server with a malformed message | It is answered with an error | Enough traffic would still slow it down |
| Start a game without being an instructor | Needs a key from a page behind the password | A server with no proxy gives anybody the key |
| Read reports straight from the server, around the proxy | Set `HOST=127.0.0.1` | An install that leaves the port open has no protection |
| Take a copy of the backups | Only their owner can read them | They are not encrypted |

## Before using it for credit

- Put a password or campus sign-in in front of the teacher pages, and check from a
  browser that is not signed in that they ask for it.
- Decide how long reports are kept, and delete the old ones at the end of term.
- Tell students what is recorded. "Your answers, whether they were right, and how
  long you took, under your name, seen by your instructor" covers it.

Still to build: removing reports by age, and exporting or deleting one student's
records (story O7).
