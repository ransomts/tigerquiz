# Design spec

How tigerquiz looks and behaves, so that a new screen matches the old ones
without anybody having to guess. The values live at the top of
`public/style.css`; `npm run test:browser` measures the rules marked ✓ on every
screen it visits.

## Principles

1. **Never send an answer before its reveal.** Not hidden, not in a message
   nobody looks at: not sent. Phones and projector alike.
2. **Never lose an answer.** A refresh, a dropped connection, or going back a
   slide leaves what was answered as it was.
3. **Never rely on colour alone.** Choices have a symbol, right answers a ✓,
   results a word.
4. **The room comes first.** The projector is for the back row. The person
   hosting is standing up and talking, so anything they need is one key or one
   large button.
5. **Say what happened and what to do.** "Not on the class list" beats "Error".
6. **Nothing to install, nothing to build.** Plain pages, no framework, no fonts
   or scripts from elsewhere.

## Three settings

| | Projector | Phone | Desk |
| --- | --- | --- | --- |
| Pages | `host.html` once a game exists, `stage.html` | `index.html` | `edit.html`, `reports.html`, `lecture.html`, the setup screen, dialogs |
| Read from | The back of a room | A hand | A chair |
| Smallest text ✓ | 24 px on a 1920 px wide screen; the host's own buttons and footer may be smaller | 13.6 px | 13.6 px |
| Sized by | The width of the screen, so 1280, 1920 and 4K look the same | The reader's own setting | The reader's own setting |
| Main input | Keyboard | Thumb | Mouse and keyboard |

Projector pages carry `class="projector"` on the body. That sets the size
everything else is measured from, so do not write separate projector sizes.
Nothing may need sideways scrolling, apart from wide tables inside their own box. ✓

## Colour

| Name | Use |
| --- | --- |
| `--bg`, `--panel` | The page, and anything raised off it. `--panel-hover` and `--panel-picked` for its states |
| `--text`, `--muted` | Words, and words that matter less. `--muted` only on `--bg` or `--panel` |
| `--accent` with `--on-accent` | The one main action on a screen, first place, the current thing. Text on it is dark purple; white is too faint (3.1) |
| `--link` | Links in text and titles that open something. Never on a white button (1.8) |
| `--c0` ▲ `--c1` ◆ `--c2` ● `--c3` ■ | The four choices, always in this order and always with the symbol |
| `--ok`, `--bad` | Right and wrong panels, under white text. `--ok-text` for right words on a dark page |
| `--error` | Something went wrong |

Contrast is at least 4.5 to 1, or 3 to 1 for text of 24 px (bold: 18.7 px) and up. ✓
Dimming counts: text at 60% opacity has 60% of the contrast you picked. Switched-off
buttons are exempt. Chart bars get a light inner edge, because the colours
themselves are too close to the panel.

## Size, corners, spacing

- **Text:** `--text-xs` to `--text-4xl` for fixed sizes; `--fluid-label` to
  `--fluid-huge` for text that should grow with the window. Two places set a size
  by hand: words in a word cloud, sized by how many people wrote them, and
  code, slightly smaller than the text around it.
- **Corners:** `--round-sm` for small parts, `--round-md` for controls,
  `--round-lg` for panels, `--round-pill` for chips and badges, and circles.
- **Spacing:** `--gap-xs` to `--gap-xl` between things. Padding inside a part is
  still written by hand; use the same steps for anything new.
- **Motion:** short, and only to show what changed. All of it stops when the
  system asks for less. ✓

## Parts

| Part | Rules |
| --- | --- |
| Button | White. `.primary` for the one main action. `.small` inside a row. A button that waits for something says what: "Tap 2 more" |
| Link that acts like a button | `.btnlink`, for going to another page or downloading |
| Choice button | Colour, symbol and words. When several can be picked, each says whether it is |
| Bar chart | One bar per choice in the choice's colour, the count above, the words below. After the reveal the right one has a white edge and a ✓, and the others dim a little |
| Banner | One line across the top for something that affects everyone: paused, host away, reconnecting |
| Panel and callout | A callout is a panel with an orange edge, for something to act on |
| Table | For the desk only. If a row opens something, its first cell is a button |
| Dialog | One task, with Cancel. The main button says what will happen: "Add questions", not "OK" |

## Words

- Short, plain sentences. No exclamation marks except "Correct!".
- **Game**: played live with a host screen. **Lecture**: questions asked from
  slides. **Homework**: done alone. **No points**: a game or homework without
  scores. Do not call that lecture mode; it used to be, and it confused people.
- **Player** in a game, **student** when it is about a class list or a grade.
- **PIN** for something live, **code** for homework.
- Never blame: "No answer" when the host moved on, "Time's up" only when it was.
- Never mention a screen the reader may not have. Homework has no host screen.

## Accessibility

The target is WCAG 2.1 AA. What is left to do is in story X1.

- Every control has a name that does not disappear when something is typed; a
  placeholder is not a name. ✓
- Everything works from a keyboard, and focus is visible. If a click does it, it
  is a button or a link. ✓ (tapping a picture is the exception, for now)
- On the host screen, Space and Enter belong to a button somebody tabbed to, and
  to the game otherwise.
- New questions and results are announced through `#announce`. Do not move focus
  to announce something; the student may be typing.

## Games and lectures

They share the server, the phone page and the charts, and differ on purpose:

| | Game | Lecture | Why |
| --- | --- | --- | --- |
| Clock | Yes, and speed earns points | None | A game is a race. A lecture waits for thinking |
| A question closes | When time is up or everyone has answered | Only when the instructor closes it | Discussion does not end when the last phone does |
| The answer | With the votes | A separate step | The votes are what there is to discuss |
| Going back | Asks again, rewinds the scores, and forgets every later question | Shows what was there | One is a replay, the other is turning a page |
| Names | A nickname, plus an identity if asked | The class list, no nickname | A nickname is fun; credit needs a name |
| Abandoned | Thrown away | Kept | It may be somebody's participation |
| Who drives | The host screen | The slides; the panel has no controls | Two things to drive is one too many |

When a change suits one and hurts the other, decide it here and add a row. Why
each was chosen is in [decisions.md](decisions.md), and exactly how both behave,
step by step, is in [specs/](../specs/README.md).

## Changing this

Change the value in `style.css` and the reason here together. Then run
`npm run test:browser -- --shots DIR` and look at the pictures: the measurements
catch text that is too faint or too small, not a screen that looks wrong.
