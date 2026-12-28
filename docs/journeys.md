# Journeys

How people move through tigerquiz, start to finish. The
[stories](user-stories.md) say what each piece must do; this says what order
people meet the pieces in, and where they can come unstuck. Read it before
changing a screen, to see what comes before and after it.

Games and lectures count equally. Where they need different things, neither one
is the default; the difference is listed in [design.md](design.md#games-and-lectures).

## Instructor

### A live game

| Step | What they see | What can go wrong | Stories |
| --- | --- | --- | --- |
| Rehearse | The quiz on their own, no players, no report | | H9 |
| Set up | Quiz, class list, teams, "No points" | A broken quiz is listed but cannot be picked, with the reason | H1, H5, H12 |
| Lobby | PIN, QR code, names arriving | Page opened as `localhost`: a warning, since phones cannot reach it. A rude name: click it to remove | H1, H8 |
| Ask | Question, clock, how many have answered | A focused button takes Space for itself; otherwise Space advances | H2 |
| Results | Votes, the right answer, the explanation, the leaderboard | A split vote: "Discuss & re-vote" | H4 |
| Laptop drops | Phones say the host is away; the game is paused | Three minutes to reopen the page, then the game is gone | H3 |
| Finish | Podium, "Play again", link to the report | | H10, R1 |

### A lecture from their own slides

| Step | What they see | What can go wrong | Stories |
| --- | --- | --- | --- |
| Start | A small window from the slides: sign in, choose the class list, Start | No class list: a warning that nobody can be credited | H13, H14 |
| Join slide | PIN and QR code inside the slide, and a count | | H13 |
| Question slide | Their own slide, with a small "12 / 40 answered" | It stays open until they close it. There is no clock | H13 |
| Close the vote | The votes, with nothing marked as right | Split vote: discuss, vote again, both shown side by side | H4, H13 |
| Reveal | The right answer and the explanation | | H13 |
| Move around | Any slide, any order; answers are kept | Network drops: the slides still work, and reconnect by themselves | H13 |
| Finish | The report link | Forgot to finish: saved after 30 minutes | H14 |

### Homework

| Step | What they see | What can go wrong | Stories |
| --- | --- | --- | --- |
| Set | Closing time, then a code and QR code | A closing time in the past is refused | H11 |
| Wait | How many started and finished, on the setup screen | Editing the quiz changes nothing already set | H11 |
| Close | The report, filling in as students finish | Questions with a clip: nobody can play it (gap) | H11, A7 |

### A question they did not plan

Quick question → students join → compose → results → ask another, or Finish (H6).
Students have to join first, so it suits a class that already has the page open.

### After class

| Step | What they see | What can go wrong | Stories |
| --- | --- | --- | --- |
| Open the report | Class average, questions worth reviewing, who was absent | | R1 |
| Mark by hand | Each written answer or file, with Right, Partial, Wrong | Anonymous answers cannot be marked | R6, R7 |
| Give credit | Participation file (lectures) or gradebook (everything) | It is a file to upload; nothing is sent to Canvas (gap) | H14, R3, R5 |
| Plan ahead | "Make a review quiz"; the Students tab for one person | | R4, R2 |

## Student

### In a game

| Step | What they see | What can go wrong | Stories |
| --- | --- | --- | --- |
| Join | PIN, then the quiz's title and what it asks for | Not on the class list: told so. Started already: joins from the next question | S1, H7 |
| Wait | "You're in" | | S1 |
| Answer | The question and a control that fits a thumb | A gap left empty can still be submitted (gap) | S2 |
| Result | Correct, Close or Wrong; what they said; the answer; why | Host ended early: "No answer", not "Time's up" | S3 |
| Phone drops | Back in by itself, score intact | Refreshed during the results: waits for the next question (gap) | S4 |
| End | Their place | | S3 |

### In a lecture

Join once with a name, ID or username (a shared name is asked for the username) →
"Look at the screen" → a question appears by itself → "Answer locked in" → voting
closes, nothing revealed → perhaps a second vote → Correct or Wrong, with the
explanation → "Look at the screen" again → "Thanks for taking part" (H13, H14, S4).

### Doing homework

Enter the code → one question at a time, the answer after each → stop whenever →
come back on any device and carry on from the next question → "All done" (S5).
Without a class list or an ID the nickname is all that identifies them, so
another device needs the same nickname.

## Author

| Journey | Steps | What can go wrong | Stories |
| --- | --- | --- | --- |
| New quiz | New quiz → pick a type → fill it in → Preview → it saves itself | Unfinished: "things to fix", not an error. Undo goes back one step | A1, A3 |
| Bring one in | Import → paste, or drop a spreadsheet → see what was recognised → add | No recognisable columns: says so, invents nothing | A2, A6 |
| Class list | New class list → one student per line, with ID and username | Two people with one name need usernames; games do not ask yet (gap) | A4, H14 |
| Shared server | Claim an unowned file, then edit it | Somebody else's work is not visible at all | A5 |

## Operator

| Journey | Steps | What can go wrong | Stories |
| --- | --- | --- | --- |
| Install | Clone, `npm install`, `npm start`; then the proxy and the password | `lecture.html` is a teacher page and needs protecting too | O1, O2 |
| Update | Back up, look at `/health`, pull, restart, look at `/health` again | Live games end, and players are told. Reports, homework and lectures survive | O4, O5, O9 |
| Restore | Stop, run `deploy/restore.sh`, start | Do not copy the file over by hand: a leftover `-wal` would ruin it. What was there is kept aside | O4, R7 |
| Asked about student data | [privacy.md](privacy.md) says what is kept and where | Reports are kept until somebody deletes them (gap) | O7 |

## Gaps

What the journeys above run into, and where each is written down.

| Gap | Who it affects | Story |
| --- | --- | --- |
| An unfinished blank or an untouched slider can be submitted | Students | S2 |
| A phone refreshed during a game's results does not show them again | Students | S4 |
| A picture question cannot be answered from a keyboard | Students | X1 |
| A clip cannot be played in homework | Students | A7 |
| Anonymous homework answers are kept in the order they arrived | Students | S6 |
| No extra time for one student | Students | H16 |
| Games do not tell two students of one name apart | Instructors | H17 |
| Slides can ask only choice, true or false, and polls | Instructors | H15 |
| Grades are a file to upload | Instructors | R5 |
| No rule for how long student data is kept | Operators | O7 |
| The largest class it can hold is not known | Operators | O8 |
