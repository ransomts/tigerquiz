// The panel a lecture shows inside its slides: join screen, answer count,
// votes, answer. It has no controls. The slides own the keyboard and say what
// to do, and this says back what is on screen, so a clicker never gets stuck
// in here. See lib/lecture.js for the lecture itself.
/* global SUMMARY, fromLocalDeck */
/** @param {string} id @returns {any} */
const $ = (id) => document.getElementById(id);
const BASE = location.pathname.replace(/\/[^/]*$/, "");
const socket = io({ path: `${BASE}/socket.io` });

let deck = null;      // origin of the slides, once they have spoken
let session = null;   // { pin, hostToken }
let view = { phase: "idle" };
let joining = false;  // the join screen is up
let attached = false; // the server has accepted this panel as the lecture's screen

/** Tell the slides what is showing and how much room it needs. */
function report(extra = {}) {
  if (!deck) return;
  window.parent.postMessage({
    tq: "state", attached, phase: view.phase, id: view.id ?? null, size: document.body.dataset.size,
    answered: view.answered ?? 0, players: view.players ?? 0, canRevote: !!view.canRevote, more: view.more !== false, joining, ...extra,
  }, deck);
}

function render() {
  const open = view.phase === "question";
  const charted = view.phase === "votes" || view.phase === "results";
  const screen = joining ? "join" : open ? "badge" : charted ? "chart" : null;
  document.body.dataset.size = screen === "join" || screen === "chart" ? "full" : screen === "badge" ? "badge" : "none";
  document.body.classList.toggle("unmarked", !view.answer);
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === screen));
  $("joinCount").textContent = view.players ?? 0;
  if (open) $("badgeText").textContent = `${view.revote ? "Second vote: " : ""}${view.answered} / ${view.players} answered`;
  if (charted) {
    $("cText").textContent = view.text;
    const body = $("cBody");
    body.innerHTML = "";
    body.parentElement.querySelectorAll(".shiftnote").forEach((n) => n.remove());
    (SUMMARY[view.summary.kind] || SUMMARY.none)(view, body);
    // the before-and-after line counts right answers, so it waits for the reveal, and a poll never has one
    if (!view.answer) body.parentElement.querySelectorAll(".shiftnote").forEach((n) => n.remove());
    $("cExplain").hidden = !view.explanation;
    $("cExplain").textContent = view.explanation || "";
    const n = `${view.answered} ${view.answered === 1 ? "answer" : "answers"}`;
    $("cHint").textContent = n;
  }
}

socket.on("lecture:state", (v) => { view = v; render(); report(); });
socket.on("lecture:answered", ({ answered, players }) => {
  view = { ...view, answered, players };
  if (view.phase === "question") render();
  report();
});
socket.on("lobby:players", (players) => { view = { ...view, players: players.length }; render(); report(); });

function attach() {
  if (!session) return;
  socket.emit("host:resume-session", { pin: session.pin, token: session.hostToken }, (res) => {
    attached = !!res.ok;
    if (!res.ok) { view = { phase: "idle" }; joining = false; render(); report({ error: res.error }); return; }
    $("joinTitle").textContent = res.title;
    $("joinPin").textContent = res.pin;
    $("joinUrl").textContent = `${location.host}${BASE}`;
    socket.emit("lecture:qr", `${location.origin}${BASE}/?pin=${res.pin}`, (r) => { if (r.ok) $("joinQr").innerHTML = r.svg; });
    report();
  });
}
socket.on("connect", attach);
socket.on("disconnect", () => { attached = false; report(); });
socket.on("game:closed", () => { attached = false; session = null; view = { phase: "idle" }; render(); report({ error: "The TigerQuiz server restarted. The answers so far are saved." }); });

/** Send one instruction on; its error, if it has one, goes back to the slides. */
const send = (event, ...args) => socket.emit(event, ...args, (r) => {
  if (!r.ok) report({ error: r.error });
  else if (event === "lecture:finish") report({ reportId: r.reportId, finished: true });
});

const COMMANDS = {
  hello: (m) => { session = m.session; if (socket.connected) attach(); },
  join: (m) => { joining = !!m.on; render(); report(); },
  open: (m) => { joining = false; send("lecture:open", m.id); },
  close: () => send("lecture:close"),
  reveal: () => send("lecture:reveal"),
  revote: () => send("lecture:revote"),
  idle: () => { joining = false; send("lecture:idle"); },
  finish: () => send("lecture:finish"),
};

window.addEventListener("message", (e) => {
  if (e.source !== window.parent || !fromLocalDeck(e.origin)) return;
  const m = e.data;
  if (!m || typeof m.tq !== "string" || !Object.hasOwn(COMMANDS, m.tq)) return;
  deck = e.origin;
  COMMANDS[m.tq](m);
});
// the slides may have loaded first, and be waiting to hear that this is ready
if (window.parent !== window) window.parent.postMessage({ tq: "ready" }, "*");
