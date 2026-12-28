------------------------------- MODULE Game -------------------------------
(* A live game: who may do what, in any order, and what must stay true.     *)
(*                                                                          *)
(* This describes lib/room.js and the game messages in lib/sockets.js. It   *)
(* leaves out what cannot change the rules below: how answers are graded    *)
(* (a right one is worth 1 here), speed, streaks, teams, slides, wording.   *)
(* The checker tries every order of every action for a small class and a    *)
(* short quiz. See specs/README.md.                                         *)
EXTENDS Naturals, Integers, FiniteSets, TLC

CONSTANTS Players, N

Questions == 1..N
Nobody    == [p \in Players |-> 0]
NoAnswers == [p \in Players |-> "none"]
NoRows    == [p \in Players |-> -1]
NoMark    == [taken |-> FALSE, was |-> Nobody]

VARIABLES
  phase,      \* lobby | question | results | end
  q,          \* the question on screen, 0 before the first
  joined,     \* players the game knows, connected or not
  here,       \* players whose phone is connected
  removed,    \* players the host has removed
  answers,    \* this question's answers so far
  score,
  marks,      \* for each question: the scores just before it was asked
  report,     \* for each question and player: points stored, -1 for no row
  paused,
  hostHere

vars == <<phase, q, joined, here, removed, answers, score, marks, report, paused, hostHere>>

Min(S) == CHOOSE x \in S : \A y \in S : x <= y

RECURSIVE Total(_, _)
Total(p, i) == IF i = 0 THEN 0
               ELSE Total(p, i - 1) + (IF report[i][p] > 0 THEN report[i][p] ELSE 0)

Init ==
  /\ phase = "lobby" /\ q = 0
  /\ joined = {} /\ here = {} /\ removed = {}
  /\ answers = NoAnswers /\ score = Nobody
  /\ marks = [i \in Questions |-> NoMark]
  /\ report = [i \in Questions |-> NoRows]
  /\ paused = FALSE /\ hostHere = TRUE

(* ---------- asking ---------- *)

\* Open question t, forwards or back. Everything from t onward is forgotten and
\* every score goes back to what it was before the first of those was asked.
\* That is not always t itself: the host may have jumped over it.
AskedFrom(t) == {i \in t..N : marks[i].taken}
Before(t)    == IF AskedFrom(t) = {} THEN score ELSE marks[Min(AskedFrom(t))].was

GoTo(t) ==
  /\ phase' = "question" /\ q' = t
  /\ score' = Before(t)
  /\ report' = [i \in Questions |-> IF i >= t THEN NoRows ELSE report[i]]
  /\ marks' = [i \in Questions |->
       IF i > t THEN NoMark ELSE IF i = t THEN [taken |-> TRUE, was |-> Before(t)] ELSE marks[i]]
  /\ answers' = NoAnswers /\ paused' = FALSE
  /\ UNCHANGED <<joined, here, removed, hostHere>>

End ==
  /\ phase' = "end" /\ paused' = FALSE
  /\ UNCHANGED <<q, joined, here, removed, answers, score, marks, report, hostHere>>

Start == hostHere /\ phase = "lobby" /\ joined # {} /\ GoTo(1)
Next  == hostHere /\ phase = "results" /\ (IF q = N THEN End ELSE GoTo(q + 1))
Jump  == hostHere /\ phase \in {"question", "results"} /\ \E t \in Questions : GoTo(t)

(* ---------- answering ---------- *)

Points(a) == IF a = "right" THEN 1 ELSE 0

\* Close the question with these answers: award, and write the report.
CloseWith(a) ==
  /\ phase' = "results" /\ paused' = FALSE /\ answers' = a
  /\ score' = [p \in Players |-> IF p \in joined THEN score[p] + Points(a[p]) ELSE score[p]]
  /\ report' = [report EXCEPT ![q] = [p \in Players |-> IF p \in joined THEN Points(a[p]) ELSE -1]]

\* Nobody connected is still thinking.
AllIn(a) == \A p \in joined \cap here : a[p] # "none"

Answer(p) ==
  /\ phase = "question" /\ ~paused /\ p \in joined \cap here /\ answers[p] = "none"
  /\ \E r \in {"right", "wrong"} :
       LET a == [answers EXCEPT ![p] = r] IN
       IF AllIn(a) THEN CloseWith(a)
       ELSE answers' = a /\ UNCHANGED <<phase, paused, score, report>>
  /\ UNCHANGED <<q, joined, here, removed, marks, hostHere>>

\* The clock runs out, or the host presses "End question now".
Close ==
  /\ phase = "question" /\ (~paused \/ hostHere)
  /\ CloseWith(answers)
  /\ UNCHANGED <<q, joined, here, removed, marks, hostHere>>

Pause(on) ==
  /\ hostHere /\ phase = "question" /\ paused # on /\ paused' = on
  /\ UNCHANGED <<phase, q, joined, here, removed, answers, score, marks, report, hostHere>>

(* ---------- coming and going ---------- *)

Join(p) ==
  /\ p \notin here /\ p \notin removed /\ (phase # "end" \/ p \in joined)
  /\ joined' = joined \cup {p} /\ here' = here \cup {p}
  /\ score' = IF p \in joined THEN score ELSE [score EXCEPT ![p] = 0]
  /\ UNCHANGED <<phase, q, removed, answers, marks, report, paused, hostHere>>

\* A phone that drops keeps its place, except in the lobby, where it has none yet.
Drop(p) ==
  /\ p \in here /\ here' = here \ {p}
  /\ joined' = IF phase = "lobby" THEN joined \ {p} ELSE joined
  /\ UNCHANGED <<phase, q, removed, answers, score, marks, report, paused, hostHere>>

\* Whoever is removed takes an answer to the open question with them, and the
\* question closes if they were the last one it was waiting for.
Remove(p) ==
  /\ hostHere /\ p \in joined
  /\ joined' = joined \ {p} /\ here' = here \ {p} /\ removed' = removed \cup {p}
  /\ LET a == [answers EXCEPT ![p] = "none"]
         left == (joined \cap here) \ {p} IN
     IF phase = "question" /\ ~paused /\ left # {} /\ \A o \in left : a[o] # "none"
     THEN /\ phase' = "results" /\ answers' = a /\ paused' = FALSE
          /\ score' = [o \in Players |-> IF o \in joined \ {p} THEN score[o] + Points(a[o]) ELSE score[o]]
          /\ report' = [report EXCEPT ![q] = [o \in Players |-> IF o \in joined \ {p} THEN Points(a[o]) ELSE -1]]
     ELSE answers' = a /\ UNCHANGED <<phase, score, report, paused>>
  /\ UNCHANGED <<q, marks, hostHere>>

HostDrop ==
  /\ hostHere /\ hostHere' = FALSE
  /\ paused' = (phase = "question")
  /\ UNCHANGED <<phase, q, joined, here, removed, answers, score, marks, report>>

HostBack ==
  /\ ~hostHere /\ hostHere' = TRUE
  /\ UNCHANGED <<phase, q, joined, here, removed, answers, score, marks, report, paused>>

\* The same quiz again, as a new report.
PlayAgain ==
  /\ hostHere /\ phase = "end" /\ phase' = "lobby" /\ q' = 0
  /\ answers' = NoAnswers /\ score' = Nobody /\ paused' = FALSE
  /\ marks' = [i \in Questions |-> NoMark] /\ report' = [i \in Questions |-> NoRows]
  /\ UNCHANGED <<joined, here, removed, hostHere>>

Step ==
  \/ Start \/ Next \/ Jump \/ Close \/ HostDrop \/ HostBack \/ PlayAgain
  \/ \E on \in BOOLEAN : Pause(on)
  \/ \E p \in Players : Answer(p) \/ Join(p) \/ Drop(p) \/ Remove(p)

Spec == Init /\ [][Step]_vars

\* Who is who makes no difference, so the checker need not try every swap.
Anyone == Permutations(Players)

(* ---------- what must always be true ---------- *)

TypeOK ==
  /\ phase \in {"lobby", "question", "results", "end"} /\ q \in 0..N
  /\ joined \subseteq Players /\ here \subseteq joined /\ removed \subseteq Players
  /\ answers \in [Players -> {"none", "right", "wrong"}]
  /\ paused \in BOOLEAN /\ hostHere \in BOOLEAN

\* A score is exactly the points in the report, so nothing is paid twice, and
\* nothing is lost, however the host moves about.
ScoreMatchesReport == \A p \in joined : score[p] = Total(p, N)

\* The answers on screen belong to people who are in the game.
OnlyPlayersCounted ==
  phase = "question" => \A p \in Players : answers[p] # "none" => p \in joined

RemovedStaysRemoved == removed \cap joined = {}

\* The game does not run on while the host is away.
WaitsForHost == (phase = "question" /\ ~hostHere) => paused

\* A question that closes because everyone has answered waited for everyone.
NobodyCutOff ==
  [][(phase = "question" /\ phase' = "results" /\ answers' # answers)
      => \A p \in joined' \cap here' : answers'[p] # "none"]_vars

\* Nothing is accepted, and no clock runs out, while the game is paused.
PauseHolds ==
  [][(paused /\ paused') => \A p \in joined' : answers'[p] = answers[p]]_vars
ClockStops == [][(paused /\ phase' = "results") => hostHere]_vars
=============================================================================
