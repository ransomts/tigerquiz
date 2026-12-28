# Formal specs

`Game.tla` and `Lecture.tla` describe how a game and a lecture behave: every
step anybody can take, and the rules that must hold whatever order they happen
in. They are written in [TLA+](https://lamport.azurewebsites.net/tla/tla.html).
A program, the model checker, then tries every possible order for a small class
and a few questions, and prints the shortest way to break a rule if there is one.

```sh
npm run specs            # the design: every order, a small class. Needs Java
npm run test:sequences   # the code: thousands of random lessons, same rules
```

| Rule | In words | Spec |
| --- | --- | --- |
| `ScoreMatchesReport` | A score is exactly the points in the report, so nothing is paid twice | Game |
| `NobodyCutOff` | A question that closes because everyone has answered waited for everyone connected | Game |
| `OnlyPlayersCounted` | Answers belong to people still in the game | Game |
| `RemovedStaysRemoved` | Somebody the host removed does not come back | Game |
| `WaitsForHost`, `PauseHolds`, `ClockStops` | Nothing moves while the game is paused or the host is away | Game |
| `NothingEarly` | No phone and no projector is sent an answer before the reveal | Lecture |
| `EveryVoteStored`, `NothingLost` | An accepted answer is stored, and nothing removes it, not even a crash | Lecture |
| `RevealIsFinal` | After the reveal there are no more votes | Lecture |

## What they prove, and what they do not

They prove the *design*, for up to three players and three questions, or two
students and two questions. Faults in this kind of logic nearly always show up
that small, but it is not a proof for every size.

They say nothing about the *code*. A spec can be right and `lib/room.js` wrong.
`test/sequences.test.mjs` closes most of that gap by checking the same rules, by
the same names, on the real message handlers. It tries random orders rather than
all of them, so neither one replaces the other.

Left out on purpose: how answers are graded, points for speed, teams, wording,
and the screens. Other tests cover those.

## When to touch them

Before changing who can do what, and when: joining, answering, closing, going
back, pausing, reconnecting. Change the spec, run it, then change the code. A new
question type or a new page does not need it.

The first run found three faults that had been in the game for months: points
paid twice after jumping ahead and back, a question closing early because a phone
that had answered went to sleep, and a removed player's answer still counting.
