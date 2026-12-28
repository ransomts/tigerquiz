// Who may talk to the two lecture pages. Slides are served by the instructor's
// own laptop, so only a page on this same machine is listened to or handed the
// key to a lecture. Everything else is ignored.
/* exported fromLocalDeck */
const fromLocalDeck = (origin) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
