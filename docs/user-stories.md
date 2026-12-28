# User stories

What tigerquiz is for, written as the things people need to be able to do.
Each story has acceptance criteria concrete enough to check against the app,
and a status: **done** means every criterion is true of the app today, **partly
done** means one is not and says what is missing, and **open** means it is
wanted and not built.

"Checked by" names the automated checks that prove a story, by suite: *game*,
*auth*, *lecture*, *browser*, *sequences* and *ops* are `test/*.test.mjs` run by `npm test` and
`npm run test:…`; *questions*, *import* and *ratelimit* are the unit tests. *specs* names a rule in
`specs/`, proved for the design and tested against the code by *sequences*.
Whatever no test covers is said too. `npm run test:unit` fails if a named check
does not exist.

This is the document to read before adding a feature. If a change does not
serve one of these stories, or a new one worth writing down, it probably does
not belong. The stories are grouped by who is asking:

- **Host**: the person at the front of the room running a live game.
- **Student**: anyone answering on a phone, live or at home.
- **Author**: an instructor writing or importing quizzes and class lists.
- **Reviewer**: an instructor reading what happened afterwards.
- **Operator**: whoever installs and runs the server.
- **Everyone**: what holds on every screen.

The identifiers (H1, S4 and so on) are stable; refer to them in commit messages
and tests rather than renumbering.

## Host

### H1. Start a game in under a minute — done
As a host, I want to pick a quiz and put a PIN on the projector, so that a class
can be playing before anyone loses interest.
- The setup screen lists every valid quiz with its question count, and
  disables any file that would fail mid-lesson with the reason beside it.
- Creating a game shows a six-digit PIN, the join address and a QR code
  encoding the join link with the PIN filled in.
- Players appear in the lobby as they join, and Start is enabled as soon as
  there is one.
- If the host opened the page as `localhost`, the lobby warns that students
  cannot reach that address, before the lesson rather than during it.

*Checked by* game: "quiz list is sent for the jump menu", "lobby lookup reports what to ask for", "a game cannot be created without a host key"; browser: "a phone joins". *Not checked automatically:* the disabled entry for a broken quiz, and the localhost warning.

### H2. Control the pace — done
As a host, I want to pause, end a question early, go back and jump around, so
that the game follows the discussion rather than the other way round.
- Space or Enter advances; the arrow keys move between questions; `P` pauses.
- Pause stops the clock for everyone, refuses answers, and does not count the
  paused time against anyone's speed.
- Back replays the previous question. Replaying rewinds every score and
  streak to what they were before that question, so nobody is paid twice.
- Jump to opens any question directly; skipped questions stay unanswered.
- "End question now" closes a question the class is clearly done with. It closes by
  itself once everyone whose phone is connected has answered, and not before.

*Checked by* game: "pausing tells players", "answers are refused while paused", "paused time is not deducted", "replaying does not award the question twice", "the host can jump to any question"; specs: "ScoreMatchesReport", "PauseHolds"; browser: "a focused button does its own job". *Not checked automatically:* the arrow keys and P.

### H3. Survive a dropped laptop — done
As a host, I want a closed lid or a wifi blip not to end the lesson, so that I
can trust the tool in a room I do not control.
- If the host's browser disconnects, the game pauses and is held open for
  three minutes (`HOST_GRACE_MS`), and players are told the host is away.
- Reopening the host page rejoins the same game automatically and puts the
  screen back on whichever question or result it was showing.

*Checked by* game: "players are told the host dropped", "the game resumes with the right token", "the current question is replayed to the host", "a wrong token cannot take over a game"; specs: "WaitsForHost".

### H4. Teach from the results, not just show them — done
As a host, I want each results screen to tell me what the class believes, so
that I can address the misconception rather than move on.
- Results show the distribution of answers with the correct one marked, and
  the explanation from the quiz file underneath.
- When a vote is split (roughly a third to four fifths correct), the screen
  offers "Discuss and re-vote". The second vote is charted beside the first,
  with the before-and-after correct count.
- A quiz can mark a question as worth discussing so the offer is always made.

*Checked by* game: "the host results carry an explanation", "a split vote suggests discussion", "the first vote is kept for comparison".

### H5. Ask without keeping score — done
As a host, I want to ask questions without points or a leaderboard, so that a
lecture can be polled without turning it into a competition.
- "No points, no leaderboard" is a checkbox on the setup screen and applies to the
  whole game. (It was called lecture mode until lectures from slides, H13.)
- Answers are still graded, charted and saved to the report.
- Nobody earns points, no leaderboard appears between questions, and the end
  screen is a thank-you rather than a podium. Phones show Correct or Wrong and
  the explanation, nothing about rank.
- The report says points were off.

*Checked by* game: "the host gets the chart but no leaderboard", "answers are still graded", "nobody earns points", "the phone is told there is no scoring", "the report says points were off".

### H6. Ask a question I did not plan — done
As a host, I want to fire off a question on the spot, so that a moment in the
discussion can be checked without having authored anything.
- "Quick question" opens a game with no quiz file.
- A composer offers lettered multiple choice, true or false, typed answer,
  typed number, word cloud or written answer, with a time limit. Leaving the
  correct answer blank makes it a poll.
- Each question is asked as soon as it is composed; results are shown as usual;
  the host asks another or presses Finish.
- The report records every question asked.

*Checked by* game: "a composed question is asked", "a composed question with no text still works", "another question follows", "the report has both composed questions".

### H7. Let latecomers in — done
As a host, I want somebody arriving ten minutes late to join anyway, so that
participation is not lost to a late bus.
- A player entering the PIN after the start joins on zero and plays from the
  next question. The join screen tells them the game is under way.
- A player the host has removed cannot come back in under that name or
  identity.
- Rewinding past a latecomer's first question zeroes them, so a replay cannot
  pay them twice.

*Checked by* game: "a player can join after the start", "the join screen is told the game is under way", "a removed player cannot rejoin"; specs: "RemovedStaysRemoved"; game: "a replay does not pay the latecomer twice".

### H8. Keep the room civil — done
As a host, I want rude nicknames kept out and the power to remove anyone, so
that a projector in front of thirty people is safe to leave on.
- Nicknames are screened against a word list, with disguises such as `sh1t`
  collapsed first and ordinary words such as `Scunthorpe` allowed through.
- The dice button suggests a nickname so nobody has to invent one.
- Clicking a name in the lobby removes that player, and a removed player's
  late answer does not count.

*Checked by* game: "a rude nickname is refused", "a disguised one is refused too", "an ordinary name containing a blocked run is allowed", "a nickname can be suggested", "a kicked player cannot answer"; browser: "nothing works only with a mouse".

### H9. Rehearse before the class sees it — done
As a host, I want to play the quiz alone, so that I read every question on the
projector before a class does.
- "Rehearse this quiz alone" runs the whole quiz with no players.
- Rehearsals produce no report.

*Checked by* game: "a rehearsal reaches the end", "a rehearsal produces no report".

### H10. Finish with a flourish — done
As a host, I want a podium and a "play again", so that the end of the game is
a moment and not a screen.
- The game ends by revealing third, second, then first, with sound, then the
  full standings. Players tied on score share a rank.
- "Play again, same players" restarts the quiz with everyone still in the room
  and scores at zero, recorded as a separate game.

*Checked by* game: "players on the same score share a rank", "replaying keeps the players", "replaying clears the scores"; sequences: "ReportKnowsTheGame", "UploadsReachThisGame". *Not checked automatically:* the order of the reveal and the sound.

### H11. Set homework — done
As a host, I want to leave a quiz open for students to do in their own time,
so that the same questions and the same report serve outside the lesson.
- "Set as homework" leaves a quiz open under a six-digit code, with an
  optional closing time, and shows the code with a QR for the projector.
- Open homework is listed on the setup screen with how many have started and
  finished, a link to its report, and a Close button.
- The quiz is copied when the homework is made, so later edits to the file do
  not change questions already being answered.
- Homework can be set without points too.

*Checked by* game: "an assignment is created with a code", "a due date in the past is refused", "the instructor sees one finished", "nobody can join a closed assignment"; browser: "homework: the setup screen shows who has finished". *Not checked automatically:* that editing the quiz leaves open homework alone.

### H12. Run it in teams — done
As a host, I want players grouped into teams with a team score, so that a
class can be split by table rather than ranked one against another.
- A teams dropdown on the setup screen, two to six. Players are shared out
  across the teams as they join, and the lobby chips wear the team colour.
- The leaderboard and the podium rank teams by the average score of their
  members, with the members listed under each team.
- Each phone shows its own team on the waiting screen and its team's score and
  rank after each question.
- The report records each player's team.

*Checked by* game: "teams are kept balanced", "the host leaderboard is the teams", "a team score is the average of its members", "the phone gets its team's standing", "the report records each player's team".

### H13. Ask from inside my own slides — done
As a host, I want to ask a question from the slide it belongs to, so that I
teach from one deck instead of switching between two programs.
- The slides open and close questions; the panel inside them has no controls and
  never takes the keyboard.
- The vote closes when I say so. The votes and the answer are separate steps, and
  no screen is sent the answer before the second.
- Leaving a slide and coming back never loses an answer, in any order.
- Losing the network leaves the slides working, and the question picks up where
  it was.

*Checked by* lecture: "the projector was not told the answer", "coming back to an open question keeps its answers", "the slides reconnect where they were", "the messages that run a game cannot disturb it"; specs: "NothingEarly", "NothingLost", "RevealIsFinal"; browser: "lecture: the votes do not give the answer away". *Not checked automatically:* the slide deck itself, which lives outside this repository.

### H14. Credit people for taking part — done
As a host, I want to know who answered, whether or not they were right, so that I
can give participation credit.
- Students are matched to the class list by id, and a shared name is settled by
  username rather than guessed.
- The download has everyone on the list, with the absent on zero.
- A crash, or forgetting to finish, does not lose the record.

*Checked by* lecture: "participation is keyed by the class list's id", "a shared name is asked for a username", "the absent are listed on zero", "a crash loses no lecture"; specs: "EveryVoteStored"; browser: "lecture: the report credits who answered".

### H15. Ask more kinds of question from my slides — open
As a host asking questions from inside my own slides (H13), I want
more than multiple choice, true/false and polls, so that the question fits the
material rather than the other way round.
- Numeric and select-all come first, then short text and word clouds.
- Each type keeps the two steps: the answers are shown first, and which of them
  are right only on the next click.
- A type the slides cannot ask is refused by name before the lecture starts.

### H16. Give one student more time — open
As a host, I want to set extra time for a particular student, so that an
accommodation does not mean slowing or removing the clock for everyone.
- A multiplier such as 1.5 or 2 is kept with the student on the class list and
  applies to every timed game they join.
- Their phone shows their own clock, and speed points are worked out against it.
- Nothing on the projector or on other phones says who has extra time.
- The question does not close on them when everyone else has finished.

### H17. Be sure who is who in a game — open
As a host, I want a game played with a class list to be as careful about names
as a lecture is, so that the report credits the right student.
- Two students with the same name are asked for a username or ID. Today a game
  takes the first match on the list; lectures already ask.
- One student cannot hold two places in a game by joining under two nicknames.
- Rejoining under a dropped player's nickname needs the same identity.

## Student

### S1. Join from a phone with nothing to install — done
As a student, I want to enter a PIN and a name in a browser, so that joining
takes seconds and leaves nothing on my phone.
- The join page is public: no account, no app, no password.
- Typing a full PIN looks the game up and shows its title, and whether it
  asks for a name or ID, before Join is pressed.
- A game that has started, or a homework code, says so on the join page.

*Checked by* game: "lobby lookup reports what to ask for", "the join screen is told the game is under way", "the join screen knows it is homework"; auth: "the join page is public"; browser: "a phone joins", "a PIN is only looked up once it is all there".

### S2. Answer every kind of question with a thumb — partly done
As a student, I want each question type to work on a small touchscreen, so
that answering is never the hard part.
- Choices are large coloured buttons with symbols, so they are tellable apart
  without reading and without colour.
- Typed answers, numbers, blanks, sliders, ordering, matching, tapping a
  picture and written answers each have a control that fits a phone, with a
  Submit button that stays off until the answer is complete.
- Fill-in-the-blank shows the sentence with the inputs sitting in the gaps.
- The question and its choices are mirrored to the phone unless the quiz
  turns that off, so a student who cannot read the projector still has
  everything they need. The answer itself never reaches the phone.
- **Missing:** Fill-in-the-blank turns Submit on once any one gap is filled, and a slider starts with it on, so an unfinished or untouched answer can be sent. Tapping a picture needs a pointer (X1).

*Checked by* game: "the phone receives the question text", "the phone still never receives the answer"; questions: "never leaks the answer to a phone"; browser: "homework: every type but picture-tap can be answered from the keyboard".

### S3. Know how I did, straight away — done
As a student, I want to see whether I was right and why, so that a wrong
answer teaches me something.
- After each question the phone shows Correct, Close or Wrong, what I
  answered, what the answer was if I was wrong, and the explanation.
- When points are on it also shows points gained, streak, rank, movement, and
  the gap to the person just ahead, or who I am level with.
- Not answering is reported as "No answer" when the host ended the question,
  and "Time's up" when the clock did, so nobody is blamed for a host moving on.

*Checked by* game: "a player is told what they themselves answered", "players receive the explanation too", "a question the host ended is marked as ended by the host", "the gap is to someone actually ahead, not someone level".

### S4. Not lose my place — partly done
As a student, I want a dropped connection or a refreshed page not to cost me
the game, so that a bad signal is an annoyance and not a disqualification.
- A refreshed or reconnected phone rejoins under the same nickname with its
  score intact, and lands on whichever screen the game is on.
- If I had already answered the open question, I see the waiting screen, not
  the question again.
- **Missing:** a phone refreshed while the results are up in a game waits for the
  next question instead of showing its result again. Lectures do show it.

*Checked by* browser: "a refreshed phone is still in the game", "homework: a refresh goes back to where it was", "a new join link beats the game before it"; lecture: "a phone that dropped comes back as the same student"; sequences: "PlaceIsKept", "PlaceIsTheirs". *Not checked automatically:* refreshing after answering, in a game.

### S5. Do homework at my own pace — done
As a student, I want to work through an assigned quiz whenever I like, one
question at a time, so that revision fits around the rest of my day.
- Entering a homework code gives one question at a time, with the answer and
  explanation after each and a Next button.
- No clock is enforced, though answering faster still earns more when points
  are on.
- Coming back later, from any device, picks up at the next unanswered question.
  I am recognised by my class-list entry or identifier.
- The end screen shows my score and, when points are on, my rank among those
  who have finished so far.

*Checked by* game: "an answer is graded on the spot", "coming back resumes where they were, by identity", "a finished student is ranked among finishers"; browser: "homework: joins from the keyboard", "homework: reaches the end".

### S6. Answer anonymously — partly done
As a student, I want some polls to be anonymous, so that I will answer a
sensitive question honestly.
- A question can be marked anonymous in the editor; the phone says so above
  the answer controls.
- Every answer is still counted and charted, but the report stores them
  shuffled and unnamed, so neither the per-player table nor the CSV can tie
  one to a person.
- Only polls, word clouds, written answers and files can be anonymous, since
  a scored answer has to belong to somebody.
- **Missing:** In a live game the stored answers are shuffled. In homework they are stored unnamed but in the order they arrived, with the time each took, so somebody who knows who finished when could work out whose is whose.

*Checked by* game: "an anonymous question keeps every answer", "but attributes none of them"; questions: "anonymity only sticks to questions with no right answer".

### S7. Ask a question without raising my hand — open
As a student, I want to send the instructor a question from my phone, so that I
can ask in a large room or when I would rather not speak up.
- Questions can be sent at any point in a game or lecture, and classmates can
  upvote one instead of asking it again.
- An "I'm lost" button sends a signal with nothing to type.
- The instructor sees the list and the count privately; nothing reaches the
  projector unless they put it there.
- The instructor can remove a question, mark it answered, or turn this off.

### S8. Say how sure I am — open
As a student, I want to say how confident I was in an answer, so that a lucky
guess and a firm misconception do not look the same.
- An instructor can switch it on for a question. It takes one tap after
  answering, and skipping it does not affect the answer.
- Confidence never changes the score.
- The results and the report separate confident wrong answers from unsure ones.

## Author

### A1. Write a quiz without touching JSON — done
As an author, I want to build a quiz in a form, so that I never have to learn
the file format.
- The editor offers every question type as a card with a one-line description
  and an example, not a dropdown of names.
- Each type has its own fields: choices with the correct one ticked, accepted
  spellings, slider range and tolerance, items in order, pairs, a picture with
  a box dragged over the target, and so on.
- The quiz saves itself a moment after every change and says so in one line.
  A half-finished quiz is reported as "things to fix", not as an error.
- Delete, change type and reorder can be undone, one step back.
- Preview shows a question the way a phone will show it.

*Checked by* game: "a draft can be checked without saving"; browser: "editor: every question type is offered with an example", "editor: it saves itself and says so", "editor: reordering can be undone", "editor: a delete can be undone", "editor: preview shows the question". *Not checked automatically:* each type's own fields.

### A2. Bring questions I already have — done
As an author, I want to paste a list of questions or a spreadsheet, so that an
existing bank becomes a quiz in one step.
- Pasted text with one option per line and `*` on the correct one becomes
  multiple choice, true or false, or multiple-answer questions.
- A CSV with question, choices, answer number, time and explanation columns
  imports the same way.
- "Duplicate" copies a whole quiz; "Duplicate" on a question copies one.

*Checked by* browser: "editor: pasted questions are recognised"; import: "our own CSV columns are recognised as rows too". *Not checked automatically:* the Duplicate buttons.

### A3. Catch mistakes before the lesson — done
As an author, I want a checker that reads every quiz and class list, so that a
wrong answer index fails on my laptop and not in front of a class.
- `npm run check` reports errors (a bad answer index, a missing image, blanks
  without answers) and warnings (no explanation, a very short timer, a choice
  too long to fit).
- The editor runs the same checks as I type.

*Checked by* game: "an invalid quiz is refused with reasons"; questions: "an answer pointing past the choices is rejected". *Not checked automatically:* the warnings from `npm run check`.

### A4. Keep a class list — done
As an author, I want a list of names and IDs, so that a game can insist on
real identities and tell me who was absent.
- A class list is typed as one student per line, with an optional ID after a
  comma, or dropped into the rosters folder by hand.
- When a game uses one, players must identify themselves as somebody on it, by
  name or ID, with case, spacing and punctuation ignored.
- The report names anyone on the list who never played.

*Checked by* game: "someone off the list is turned away", "roster names are canonicalised", "students who never played are named", "a class list saves and drops blank rows".

### A5. Own my work on a shared server — done
As an author on a campus install, I want my quizzes, class lists and reports
to be mine, so that colleagues cannot overwrite them and I cannot see theirs.
- With sign-in on, saving something new makes it mine. Unowned files that
  ship with the app or were dropped in by hand are visible to everyone and
  editable by nobody until claimed.
- Another instructor's quiz is reported as missing, not forbidden, so a
  listing cannot be used to enumerate other people's work.
- An unowned report is shared with nobody, since it holds students' names and
  answers.

*Checked by* auth: "the saver owns it", "reading it reports missing, not forbidden", "an unowned quiz cannot be edited", "any instructor may claim it".

### A6. Import from other tools' spreadsheets — done
As an author, I want to import the Excel template that Kahoot and similar tools
export, so that moving a question bank over is a drop, not a retype.
- The import dialog takes a `.xlsx` or `.csv` file. Kahoot's template, a
  Wayground export, and our own column layout are recognised by their header
  row; the sheet is read in the browser with nothing uploaded.
- Multiple choice, multiple answer, true or false and polls come through with
  their time limits and explanations. A file with no recognisable header says
  so rather than inventing questions.

*Checked by* import: "the template's rows come out as questions", "a Quizizz-style export with the answer written out works", "a sheet with no recognisable header yields nothing rather than nonsense".

### A7. Put video or audio in a question — partly done
As an author, I want to embed a short clip in a question, so that listening and
watching questions are possible, not only reading ones.
- A question or slide takes a YouTube link, a direct video or audio URL, or a
  file in the media folder. The editor says what it understood.
- The clip plays on the host screen when the question opens, with a start
  time if one was given, and stops when the results come up.
- Phones are told to watch or listen on the host screen rather than playing
  thirty copies; the clip's address never reaches them.
- The checker reports a media file that is missing.
- **Missing:** In homework there is no host screen, so nobody can play the clip. The phone says the question goes with a clip shown in class.

*Checked by* questions: "media references are understood"; game: "the host gets the clip to play", "a clip is announced to the phone by kind only". *Not checked automatically:* playback itself.

### A8. Weight a question — done
As an author, I want to mark one question as double points or no points, so
that the scoring reflects what matters.
- A "Worth" selector on every scored question: normal, double, half, or no
  points while still graded.
- The multiplier applies to what a right or partly right answer earns, live
  and in homework; streak bonuses are unchanged.
- The host screen shows a badge and the phone a note, so nobody is surprised.
- The report keeps the weight, so marking by hand pays the right amount.

*Checked by* questions: "a weight is one of the allowed multipliers, or one"; game: "a double-weight question pays double", "the weight is stored with the question".

### A9. Write math and code — open
As an author, I want formulas and formatted code in questions, choices and
explanations, so that a technical course does not have to describe them in words.
- LaTeX math and code blocks display on the host screen, on phones, in the
  result charts and in reports.
- Code keeps its line breaks and indentation, and scrolls rather than wraps on
  a narrow phone.
- Screen readers get the math as math, not as a picture.
- It works with no internet connection, like the rest of the app.
- The editor previews it, and the checker reports math that will not display.

### A10. Tie questions to learning objectives — open
As an author, I want to tag a question with the objectives it checks, so that
results say what a class has learned and not only which quiz it took.
- A question can carry several objectives, typed or picked from ones already used.
- A report gives the correct rate for each objective, and the Students tab gives
  the same across the term.
- Tags survive import, copying and review quizzes.

## Reviewer

### R1. See how a lesson went — done
As a reviewer, I want a report of every game, so that I know what landed and
what did not.
- Every finished game is listed. A game abandoned before the end is discarded; a
  lecture is kept as soon as anyone has answered, since it may be somebody's
  participation (H14).
- A report shows the class average, the questions fewer than half got right,
  each question's correct rate and average response time, and every player's
  score and identifier.
- Each question is broken down by what people actually chose, with the most
  common wrong answer named, so the misconception is visible and not just the
  difficulty.
- "Download CSV" gives one row per player per question.

*Checked by* game: "every answered question is stored", "hard questions are flagged for review", "the top wrong answer is named", "csv holds a row per player per question, minus the anonymous one", "an abandoned game leaves no report"; browser: "the report names who was absent".

### R2. Follow a student across the term — done
As a reviewer, I want one view of a student over every game, so that I can
tell whether someone is struggling before the exam does.
- The Students tab lists everyone who has played, keyed on identifier or
  class-list name rather than the nickname they picked that day, with games
  played, correct rate and last played.
- Clicking a student lists their games with score, rank and correct count.

*Checked by* game: "students are listed across games", "each student carries their game history"; browser: "a student opens from the keyboard".

### R3. Export a gradebook — done
As a reviewer, I want a spreadsheet with one row per student and one column
per game, so that marks go into the gradebook in one paste.
- Two downloads: percent correct, or points.
- A game a student did not play is left blank, not zero, so absence is not
  mistaken for a score of nothing.
- Homework and games without points are included like any other.

*Checked by* game: "the gradebook has a column per game", "one row per student", "points is the other metric". *Not checked automatically:* that a missed game is blank rather than zero.

### R4. Turn a bad result into the next lesson — done
As a reviewer, I want a review quiz built from what the class missed, so that
the next lesson can open with retrieval of exactly those questions.
- "Make a review quiz" writes a new quiz with the questions a class did worst
  on, worst first, explanations kept, and it appears in the host list.
- Questions are matched back to the original file by recorded position, so
  shuffling does not confuse it.

*Checked by* game: "it holds only the missed questions", "the review quiz is playable", "the source position is kept for review".

### R5. Send grades to the LMS — open
As a reviewer, I want scores pushed to Canvas, so that nothing has to be pasted
by hand. This is the largest remaining gap against Top Hat and iClicker.

### R6. Grade written answers — done
As a reviewer, I want to mark written answers right, partial or wrong after the
fact, so that a written question can count towards a score.
- The report lists every written answer and handed-in file with Right,
  Partial and Wrong buttons, and the model answer beside them.
- A mark earns full or half the points a right answer would, scaled by the
  question's weight; wrong earns nothing. Scores, ranks, correct rates and the
  gradebook follow at once. Clicking the current mark takes it back.
- In a game without points a mark changes the correct count and nothing else.

*Checked by* game: "a written answer can be marked right", "a partial mark earns half", "the mark can be taken back", "ranks are consistent after marking". *Not checked automatically:* marking in a game without points.

### R7. Collect files — done
As a reviewer, I want a question that takes a photo or PDF upload, so that
worked solutions can be handed in through the same tool.
- A "hand in a file" question type. The phone offers the camera or a file
  picker, uploads the file, and submits once it is there.
- Photos and PDFs up to 10 MB; anything else is refused with a reason.
- A player can only answer with their own upload; the host results show
  thumbnails; the report links each file and offers it for marking.
- Files live beside the database, are covered by the backup job, and go when
  the report is deleted.

*Checked by* game: "only photos and PDFs are accepted", "nobody can answer with an upload that is not theirs", "a handed-in file is in the report"; ops: "deleting a report deletes its files". *Not checked automatically:* the 10 MB limit.

### R8. Find the questions that need rewriting — open
As a reviewer, I want to know which questions are not doing their job, so that I
can fix them before using them again.
- Each scored question shows how hard it was and whether students who did well
  overall were the ones who got it right.
- Questions nearly everyone gets right, and ones strong students miss, are
  flagged with the reason in plain words.
- Results are combined over every time the question was used, and nothing is
  flagged on too few answers to mean anything.

## Operator

### O1. Run it with nothing but Node — done
As an operator, I want to clone, install and start, so that a classroom laptop
is a server in two commands.
- `npm install` and `npm start` are the whole setup. SQLite is a Node built-in,
  so nothing is compiled and no database is installed.
- A Dockerfile and compose example do the same in a container.
- `PORT` and `HOST` are the only settings most installs need.

*Checked by* browser: "a phone joins". *Not checked automatically:* the container. Every suite starts the server the documented way.

### O2. Put it behind the campus proxy — done
As an operator, I want to serve it under a sub-path with the teacher pages
behind a password or Shibboleth, so that students can reach the join page and
nobody else can reach anything else.
- Every page and asset works under a sub-path such as `/quiz/`.
- Protecting the whole of `/api/` and carving the nickname and identity
  endpoints back out covers every teacher endpoint, including ones added later.
- With Shibboleth, Apache passes one identity header and the app reads nothing
  else; a dev-only override exists and is ignored in production.

*Checked by* auth: "/api/me names the signed-in instructor". *Not checked automatically:* the sub-path, and the proxy settings themselves.

### O3. Not be knocked over by a class guessing PINs — done
As an operator, I want PIN guessing throttled, so that one bored student cannot
sweep the space or exhaust the server.
- Wrong guesses cost a token from a per-client budget; right ones do not.
- Behind a proxy the client address can be taken from the forwarded header,
  but only when explicitly switched on.

*Checked by* ratelimit: "lets a client through until the burst is spent", "a whole class joining correctly costs nothing", "a forwarded header is ignored unless a proxy is trusted"; browser: "a PIN is only looked up once it is all there".

### O4. Restart without losing reports — done
As an operator, I want a restart or a crash to be visible and tidy, so that an
upgrade is not a mystery to the people playing.
- Live games are told the server is going away rather than left hanging.
- Finished games and open homework survive a restart; half-played live rooms
  are swept.
- The database is checkpointed on the way out, and a backup job can read it
  while the server writes. A backup holds the handed-in files as well, and a script
  puts it back.
- A message no real page would send cannot stop the server.

*Checked by* lecture: "a crash loses no lecture"; ops: "a backup can be taken while the server runs", "the restored report opens with its file", "it has every column a new one has". *Not checked automatically:* the warning to players, and homework across a restart.

### O5. Trust the upgrades — done
As an operator, I want every push checked, so that weekly dependency bumps can
be merged on a glance.
- Lint, typecheck, unit tests, full websocket games and a real browser run in CI on every push.
- The code stays plain JavaScript with TypeScript as a checker only, so the
  deploy path has no build step.

*Not checked automatically:* it is the workflow in `.github/workflows/ci.yml`.

### O6. Let students sign in with their campus account — open
As an operator, I want joining to go through the campus sign-in when a class
needs it, so that nobody can answer under a classmate's name.
- It is chosen per game. Everything else keeps the open join page.
- The signed-in username is matched to the class list; someone who is not on it
  is told so.
- It uses the same proxy header as instructor sign-in, and signing in as a
  student gives no access to teacher pages.
- It proves who answered, not that they were in the room, and the documentation
  says so.

### O9. Know what is running — done
As an operator, I want to see which version is up and whether it is well, so
that I can tell an upgrade worked, and a monitor can tell me when it has not.
- `/health` gives the version and whether the database answers, without signing
  in, and says nothing about who is playing.
- The version is in the startup log and on the reports page.

*Checked by* ops: "it names the version and the commit", "it says nothing else", "health is 503 when the database does not answer".

### O7. Know what is kept about students — open
As an operator, I want a stated answer to what is stored, where, and for how
long, so that I can meet my institution's rules and answer a student who asks.
- The documentation lists everything kept: names, IDs, answers, uploaded files,
  and backups of all of them. (Written: [privacy.md](privacy.md).)
- Reports older than a chosen age can be removed on a schedule, with their
  files. Today everything is kept until somebody deletes a report by hand.
- One student's records can be exported or deleted across every game.
- Deleting says plainly that backups keep a copy until they are rotated out.

### O8. Hold a full-size class — done
As an operator, I want to know how many phones one server carries, so that the
first lecture of 200 is not the test.
- A load test joins 300 players from one address, as campus Wi-Fi may present
  them, and answers a question within a few seconds of each other.
- Nobody is refused for sharing an address, and results appear within a second.
- The tested size and the machine it was tested on are in the README.
- More than about twenty people mistyping the PIN at once can hold everybody up for
  ten seconds; `TIGERQUIZ_JOIN_BURST` raises that.

*Checked by* game: "a mistyped PIN is charged once, not twice". *Not checked automatically:* the size itself. Run `npm run load-test` by hand; real phones, Wi-Fi and a proxy are not in it.

## Everyone

### X1. Use it whatever my eyes, hands or device — partly done
As anyone using tigerquiz, I want every screen to work with a keyboard, a screen
reader, large text or reduced motion, so that nobody needs a separate
arrangement to take part. The rules are in [design.md](design.md).
- Text meets WCAG 2.1 AA contrast, and projector text is large enough for the
  back row.
- Every control has a name, and everything works from a keyboard.
- New questions and results are announced without moving the reader's place.
- Animation stops when the system asks for less motion.
- **Missing:** tapping a picture has no keyboard way to answer. "Jump to" moves
  as soon as an arrow key changes it, before a choice is confirmed. Nobody has
  yet tried the whole app with a real screen reader. More time for one student
  is H16.

*Checked by* browser: "text is readable against its background", "text is big enough", "every control has a name", "nothing works only with a mouse", "motion stops when the system asks", "homework: a picked answer says it is picked". *Not checked automatically:* what a screen reader says aloud.

## How to use this document

- A new feature starts as a story here, with criteria that can be checked
  against the app. Then write a test that fails, then the code.
  [CONTRIBUTING.md](../CONTRIBUTING.md) has the steps.
- When a story moves from open to done, name the checks that cover it under
  "Checked by", and say what they do not cover.
- If a criterion turns out to be false, mark the story partly done and say what
  is missing. Do not reword the criterion to fit.
- [journeys.md](journeys.md) strings these stories together in the order people
  meet them, and [design.md](design.md) says how the screens should look and behave.
- `docs/teaching-with-tigerquiz.md` is the narrative version of the Host and
  Student stories for one lesson; keep the two in step.
