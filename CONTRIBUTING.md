# Changing tigerquiz

Say what it should do, prove it does not yet, then make it.

1. **Story.** Add one to [docs/user-stories.md](docs/user-stories.md), or find the
   one this belongs to. Its criteria must be things you could check in the app. A
   bug usually has a story already: the criterion that turned out to be false.
2. **Spec, if it changes the rules.** Who may do what, and when: joining,
   answering, closing, going back, reconnecting. Change [specs/](specs/README.md)
   first and run `npm run specs`.
3. **A test that fails.** Run it and see it fail for the reason you expect. A test
   that has never failed has not shown it can.
4. **The code**, until it passes.
5. **The story again.** Name the test under "Checked by", and say what no test
   covers. `npm run test:unit` fails if a named test does not exist.
6. **The rest.** A choice somebody might question later goes in
   [docs/decisions.md](docs/decisions.md). Something users or operators will notice
   goes in [CHANGELOG.md](CHANGELOG.md).

All in one pull request, so the reason and the proof stay with the change.

Skip steps 1 to 3 for wording, comments and package updates.

## Which test

| To check | Use |
| --- | --- |
| Grading, parsing, anything with no network | `test/questions.test.mjs` and the other unit tests |
| What the server says to a host, phone or slide deck | `test/game.test.mjs`, `test/lecture.test.mjs`, `test/auth.test.mjs` |
| That it holds in any order of events | `test/sequences.test.mjs` |
| What somebody sees, reads, or does with a keyboard | `test/browser.test.mjs` |
| Backups, restores, upgrades | `test/ops.test.mjs` |
| That it holds a full class | `npm run load-test`, by hand |

## Looking after it

- Merge the weekly package updates when their checks pass. GitHub opens a separate
  pull request for a security fix; do those the same day.
- Before the start of a term, restore a backup onto a spare copy and open a report,
  and run the load test on the machine you will use.
- Report a security problem privately to the maintainer rather than in an issue.
