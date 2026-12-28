------------------------------ MODULE Lecture ------------------------------
(* A lecture run from somebody's slides: questions opened in any order, the *)
(* votes and the answer as separate steps, and nothing ever lost.           *)
(*                                                                          *)
(* This describes lib/lecture.js and the lecture messages in lib/sockets.js.*)
(* What an answer says and whether it is right are left out; what matters   *)
(* here is who has answered, who has been told, and what is stored.         *)
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Students, Questions, None

VARIABLES
  phase,       \* idle | question | votes | results | end | crashed
  q,           \* the question the slides last opened
  stage,       \* for each question: new | question | votes | results
  votes,       \* for each question: who has answered this time round
  first,       \* for each question: who answered before the discussion
  again,       \* questions that have had their second vote
  report,      \* for each question: whose answer is stored
  joined, here,
  slidesHere,
  toldPhones,  \* for each student: questions whose answer their phone was sent
  toldSlides   \* questions whose answer the projector was sent

vars == <<phase, q, stage, votes, first, again, report, joined, here, slidesHere, toldPhones, toldSlides>>

Init ==
  /\ phase = "idle" /\ q = None
  /\ stage = [i \in Questions |-> "new"]
  /\ votes = [i \in Questions |-> {}] /\ first = [i \in Questions |-> {}] /\ again = {}
  /\ report = [i \in Questions |-> {}]
  /\ joined = {} /\ here = {} /\ slidesHere = TRUE
  /\ toldPhones = [s \in Students |-> {}] /\ toldSlides = {}

\* Every change is sent as a whole picture of the new state. The answer is in
\* that picture only when the phase is "results".
Publish(newPhase, i) ==
  /\ toldSlides' = IF newPhase = "results" /\ slidesHere THEN toldSlides \cup {i} ELSE toldSlides
  /\ toldPhones' = [s \in Students |->
       IF newPhase = "results" /\ s \in here THEN toldPhones[s] \cup {i} ELSE toldPhones[s]]

Running == phase \notin {"end", "crashed"}

(* ---------- the slides ---------- *)

Open(i) ==
  /\ slidesHere /\ Running /\ q' = i
  /\ LET now == IF stage[i] = "new" THEN "question" ELSE stage[i] IN
     /\ stage' = [stage EXCEPT ![i] = now] /\ phase' = now /\ Publish(now, i)
  /\ UNCHANGED <<votes, first, again, report, joined, here, slidesHere>>

Move(from, to) ==
  /\ slidesHere /\ phase = from /\ phase' = to
  /\ stage' = [stage EXCEPT ![q] = to] /\ Publish(to, q)

CloseVote == Move("question", "votes") /\ UNCHANGED <<q, votes, first, again, report, joined, here, slidesHere>>
Reveal    == Move("votes", "results")  /\ UNCHANGED <<q, votes, first, again, report, joined, here, slidesHere>>

VoteAgain ==
  /\ q \notin again /\ Move("votes", "question")
  /\ again' = again \cup {q}
  /\ first' = [first EXCEPT ![q] = votes[q]] /\ votes' = [votes EXCEPT ![q] = {}]
  /\ UNCHANGED <<q, report, joined, here, slidesHere>>

\* Back to an ordinary slide, with the question left as it is.
PutAway ==
  /\ slidesHere /\ Running /\ phase' = "idle"
  /\ UNCHANGED <<q, stage, votes, first, again, report, joined, here, slidesHere, toldPhones, toldSlides>>

\* Pressed, or because the slides never came back.
Finish ==
  /\ Running /\ phase' = "end"
  /\ UNCHANGED <<q, stage, votes, first, again, report, joined, here, slidesHere, toldPhones, toldSlides>>

(* ---------- the students ---------- *)

\* An answer is stored in the same step as it is accepted.
Vote(s) ==
  /\ phase = "question" /\ s \in joined \cap here /\ s \notin votes[q]
  /\ votes' = [votes EXCEPT ![q] = @ \cup {s}]
  /\ report' = [report EXCEPT ![q] = @ \cup {s}]
  /\ UNCHANGED <<phase, q, stage, first, again, joined, here, slidesHere, toldPhones, toldSlides>>

\* Joining, or coming back: the phone is shown the present state.
Join(s) ==
  /\ Running /\ s \notin here
  /\ joined' = joined \cup {s} /\ here' = here \cup {s}
  /\ toldPhones' = [toldPhones EXCEPT ![s] = IF phase = "results" THEN @ \cup {q} ELSE @]
  /\ UNCHANGED <<phase, q, stage, votes, first, again, report, slidesHere, toldSlides>>

Drop(s) ==
  /\ s \in here /\ here' = here \ {s}
  /\ UNCHANGED <<phase, q, stage, votes, first, again, report, joined, slidesHere, toldPhones, toldSlides>>

(* ---------- things going wrong ---------- *)

SlidesDrop ==
  /\ slidesHere /\ slidesHere' = FALSE
  /\ UNCHANGED <<phase, q, stage, votes, first, again, report, joined, here, toldPhones, toldSlides>>

SlidesBack ==
  /\ ~slidesHere /\ slidesHere' = TRUE
  /\ toldSlides' = IF phase = "results" THEN toldSlides \cup {q} ELSE toldSlides
  /\ UNCHANGED <<phase, q, stage, votes, first, again, report, joined, here, toldPhones>>

\* The server dies. Memory is gone; only the report is left.
Crash ==
  /\ Running /\ phase' = "crashed"
  /\ votes' = [i \in Questions |-> {}] /\ first' = [i \in Questions |-> {}]
  /\ UNCHANGED <<q, stage, again, report, joined, here, slidesHere, toldPhones, toldSlides>>

Step ==
  \/ CloseVote \/ Reveal \/ VoteAgain \/ PutAway \/ Finish \/ SlidesDrop \/ SlidesBack \/ Crash
  \/ \E i \in Questions : Open(i)
  \/ \E s \in Students : Vote(s) \/ Join(s) \/ Drop(s)

Spec == Init /\ [][Step]_vars

\* Who is who makes no difference, so the checker need not try every swap.
Anyone == Permutations(Students)

(* ---------- what must always be true ---------- *)

TypeOK ==
  /\ phase \in {"idle", "question", "votes", "results", "end", "crashed"}
  /\ stage \in [Questions -> {"new", "question", "votes", "results"}]
  /\ here \subseteq joined /\ joined \subseteq Students

\* No phone and no projector has an answer the instructor has not revealed.
NothingEarly ==
  \A i \in Questions : stage[i] # "results" =>
    /\ i \notin toldSlides
    /\ \A s \in Students : i \notin toldPhones[s]

\* Whatever was accepted is in the report, whichever vote it was in.
EveryVoteStored == \A i \in Questions : votes[i] \cup first[i] \subseteq report[i]

\* Nothing ever leaves the report: not going back, not a crash.
NothingLost == [][\A i \in Questions : report[i] \subseteq report'[i]]_vars

\* Once an answer is out, that question takes no more votes and stays revealed.
RevealIsFinal ==
  [][\A i \in Questions : stage[i] = "results" => stage'[i] = "results" /\ report'[i] = report[i]]_vars
=============================================================================
