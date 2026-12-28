# Changelog

What changed for the people who use tigerquiz and the people who run it. The
format is [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions
follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - Unreleased

The first numbered version, so this lists what it can do rather than what
changed.

### Added

For teaching:

- Live games: a host screen on the projector, phones joining with a PIN, and
  pause, back and jump while playing.
- Fifteen question types, from multiple choice to written answers and
  handed-in photos, with pictures, clips, explanations and point weights.
- Games without points, team games, quick questions with no quiz file, and
  homework that students do in their own time.
- Lectures: questions asked from inside your own slides, with a participation
  file afterwards.
- A quiz editor that saves as you go, with undo, previews and spreadsheet import.
- Class lists that say who may join and who was absent.
- Reports with the wrong answers a class settled on, review quizzes, marking by
  hand, CSV downloads and a gradebook.

For running it:

- Node 26 and nothing else to install, or a Docker image.
- Sign-in through Shibboleth, with quizzes, class lists and reports belonging to
  whoever made them. Off unless you turn it on.
- Limits on guessing PINs and on how many games can be open.
- `/health` gives the version and whether the database answers. The startup log
  and the reports page show the version too, and the Docker image checks itself.
- `deploy/restore.sh` puts a backup back and keeps what was there.

### Changed

- "Lecture mode", a game without points, is now called "no points". A lecture is
  now one run from your slides.

### Fixed

- Backups now include the files students handed in. Earlier ones hold only the
  database, whatever the README said, so take a new one.
- A second backup on the same day no longer fails.
- Handed-in files are found again when a backup is restored to a different
  directory.

### Security

- `lecture.html` is a new teacher page. If your proxy lists the pages that need
  a password, add it.
- Updated packages with known vulnerabilities.
