# Decisions

Choices somebody may question later, and why they were made. Add one when the
other option was reasonable. To change one, add a new entry that says so and mark
the old one replaced; do not rewrite it.

**1. Live games stay in memory, in one process.** A second process would serve
PINs the first has never heard of, and sharing state would need another service
to run. The cost: a restart ends the games being played. Finished games, homework
and lecture answers are on disk.

**2. No framework, no build step, and as few packages as possible.** What is in
the repository is what runs, so an instructor can install it and read it. The
cost: some repetition in the pages.

**3. Only wrong PINs are counted against a client.** A class usually shares one
network address, so counting every attempt would lock out the room and not the
person guessing.

**4. In a game, going back rewinds.** Opening an earlier question puts every
score back to what it was before it, and forgets that question and every later one
that was asked, including ones the host had jumped ahead to. Keeping the later
ones would pay for them twice when the quiz reaches them again. The cost: jumping
ahead and then back loses the answers from the question jumped to. *(Settled
2026-12-27; before that, jumping back past a question never asked kept them, and
did pay twice.)*

**5. In a lecture, going back never erases.** A lecture is not a race, and the
answers may be somebody's participation. Turning back a slide should not cost a
student credit. *(2026-12-27)*

**6. In a lecture, the votes come before the answer.** Two separate steps, and
nothing says which is right until the second, so there is something to discuss and
a second vote means something. *(2026-12-27)*

**7. A lecture question closes only when the instructor closes it.** No clock,
and not when the last answer arrives: the room may still be talking.
*(2026-12-27)*

**8. In a game, a question closes once nobody connected is still thinking.** A
phone that has dropped is not waited for, since it may never come back; the clock
still gives it a chance. A phone that answered and went to sleep does not count
towards anybody else. *(2026-12-27)*

**9. Participation is for answering, not for being right.** It is matched to the
class list by ID. A typed name is not proof of who typed it, or that they were in
the room; story O6 would settle the first and nothing here settles the second.
*(2026-12-27)*

**10. "No points", not "lecture mode".** Once lectures from slides existed, the
old name described the wrong thing. Stored reports still use the old internal
flag. *(2026-12-27)*

**11. Formal specs for the order of events, and nothing else.** That is where
trying cases by hand fails. Requirements stay as short stories with named tests;
a separate requirements and design document per feature would soon be out of date
with one maintainer. *(2026-12-27)*
