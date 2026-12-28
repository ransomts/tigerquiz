// Lectures: questions asked from inside slides, end to end over websockets.
//   npm run test:lecture
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { io } from "socket.io-client";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deckQuiz } from "../lib/lecture.js";
import { participationCsv } from "../lib/reports.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = await freePort();
const URL = `http://localhost:${PORT}`;
const DATA = await mkdtemp(path.join(tmpdir(), "tq-lecture-"));
const ROSTER = `test-lecture-${process.pid}`;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
      probe.close(() => resolve(port));
    });
  });
}
let count = 0;
const fail = [];
function check(name, cond, extra = "") {
  count += 1;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  (${extra})` : ""}`);
  if (!cond) fail.push(name);
}
const throws = (fn) => { try { fn(); return ""; } catch (e) { return e.message; } };

let server;
async function start(grace) {
  server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server.js"], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), TIGERQUIZ_DATA: DATA, LECTURE_GRACE_MS: String(grace) }, stdio: ["ignore", "pipe", "pipe"],
  });
  server.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));
  await /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server did not start")), 15000);
    server.stdout.on("data", (d) => { if (String(d).includes("listening")) { clearTimeout(t); resolve(); } });
  }));
}
const stop = (signal) => new Promise((r) => { server.once("exit", r); server.kill(signal); });

const sockets = [];
/** A socket that remembers everything it was ever sent, so a leak can be looked for. */
async function connect() {
  const s = io(URL, { forceNew: true });
  const c = { s, log: [], last: {} };
  s.onAny((ev, data) => { c.log.push([ev, data]); c.last[ev] = data; });
  sockets.push(s);
  await new Promise((r) => s.once("connect", () => r(null)));
  return c;
}
const ask = (c, ev, ...a) => new Promise((r) => c.s.emit(ev, ...a, r));
/** Everything already sent to these sockets has arrived once each has answered a round trip. */
const settle = (...cs) => Promise.all(cs.map((c) => ask(c, "player:lobby", { pin: c.pin })));
const api = (p, opts) => fetch(`${URL}/api/${p}`, opts);
const reports = () => api("reports").then((r) => r.json());
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (await fn()) return true;
  return false;
};

const DECK = {
  id: "15-thresholds", title: "Classification thresholds",
  questions: [
    { id: "recall", type: "choice", text: "Which catches more?", choices: ["0.7", "0.3"], answer: 1, explanation: "ZEBRA lower flags more" },
    { id: "true-one", type: "truefalse", text: "Accuracy is enough", answer: false, explanation: "ZEBRA not with imbalance" },
    { id: "feel", type: "poll", text: "How sure are you?", choices: ["Very", "Fairly", "Not"] },
    { id: "never", type: "poll", text: "Skipped", choices: ["a", "b"] },
  ],
};
async function open(rosterId = null, deck = DECK) {
  const h = await connect();
  const { key } = await (await api("host-key")).json();
  const res = await ask(h, "host:create", { deck, rosterId, key });
  h.pin = res.pin;
  h.res = res;
  return h;
}
async function join(h, who, field = "identifier") {
  const c = await connect();
  c.pin = h.pin;
  c.res = await ask(c, "player:join", { pin: h.pin, [field]: who });
  return c;
}
const leaks = (c, from = 0) => /ZEBRA|"answer":\{|"correct":(true|false)/.test(JSON.stringify(c.log.slice(from)));

try {
  // ---------- the deck itself ----------
  const q = (o) => ({ title: "t", questions: [{ id: "a", type: "poll", text: "t", choices: ["1", "2"], ...o }] });
  check("a deck without questions is refused", /no questions/.test(throws(() => deckQuiz({ title: "x", questions: [] }))));
  check("a missing id is refused", /needs an id/.test(throws(() => deckQuiz(q({ id: undefined })))));
  check("a repeated id is refused", /used twice/.test(throws(() => deckQuiz({ questions: [...q({}).questions, ...q({}).questions] }))));
  check("an unknown type is refused, not guessed at", /a lecture can ask/.test(throws(() => deckQuiz(q({ type: "hotspot" })))));
  check("anonymous is refused rather than ignored", /anonymous/.test(throws(() => deckQuiz(q({ anonymous: true })))));
  check("an answer outside the choices is refused", /answer must be/.test(throws(() => deckQuiz(q({ type: "choice", answer: 7 })))));

  await start(60000);
  const put = await api(`roster/${ROSTER}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Test class", students: [
      { name: "Ada Lovelace", id: "9001", login: "ada" }, { name: "Sam Smith", id: "9002", login: "sams" },
      { name: "Sam Smith", id: "9003", login: "samuel" }, { name: "Absent Annie", id: "9004", login: "annie" },
      { name: "Bartholomew Featherstonehaugh", id: "9005", login: "bart" },
    ] }),
  }).then((r) => r.json());
  check("the class list is saved", put.ok, JSON.stringify(put));

  // ---------- joining ----------
  const h = await open(ROSTER);
  check("a lecture opens from the slides' own questions", h.res.ok && h.res.lecture === true, JSON.stringify(h.res));
  check("the key to start one is still needed", (await ask(h, "host:create", { deck: DECK, key: "nope" })).ok === false);
  const ada = await join(h, "ada lovelace");
  check("a name is enough to join", ada.res.ok && ada.res.name === "Ada Lovelace", JSON.stringify(ada.res));
  check("a new arrival is told to look at the screen", ada.res.lecture?.phase === "idle");
  const amb = await join(h, "Sam Smith");
  check("a shared name is asked for a username", !amb.res.ok && /username/.test(amb.res.error));
  const sam2 = await join(h, "samuel");
  check("the username settles which one", sam2.res.ok && sam2.res.name === "Sam Smith (samuel)", JSON.stringify(sam2.res));
  const bart = await join(h, "9005");
  check("a long name is not cut short", bart.res.name === "Bartholomew Featherstonehaugh");
  check("a stranger is refused", !(await join(h, "Mallory")).res.ok);
  const lobby = await ask(ada, "player:lobby", { pin: h.pin });
  check("the join screen knows it is a lecture with a class list", lobby.lecture === true && lobby.roster === true);

  // ---------- question, votes, answer ----------
  check("a question that is not in the deck is an error", (await ask(h, "lecture:open", "nope")).ok === false);
  check("a student cannot drive the lecture", (await ask(ada, "lecture:open", "recall")).ok === false && (await ask(ada, "lecture:reveal")).ok === false);
  await ask(h, "lecture:open", "true-one"); // out of order on purpose
  await settle(ada, bart, sam2);
  check("phones get the question with its choices", ada.last["lecture:phone"].question?.labels?.join() === "True,False");
  check("there is no clock", ada.last["lecture:phone"].question.endsAt === null);
  await Promise.all([ask(ada, "player:answer", 1), ask(bart, "player:answer", 0), ask(sam2, "player:answer", 1)]);
  await settle(h);
  check("everyone answering does not close the vote", h.last["lecture:state"].phase === "question");
  check("the count goes to the slides", h.last["lecture:answered"].answered === 3 && h.last["lecture:answered"].players === 3);
  check("nobody answers twice", (await ask(ada, "player:answer", 0)).ok === false);
  await ask(h, "lecture:close");
  await settle(ada, h);
  check("closing shows the votes", h.last["lecture:state"].phase === "votes" && h.last["lecture:state"].summary.counts.join() === "1,2");
  check("phones hear that voting closed", ada.last["lecture:phone"].phase === "votes");
  check("a late answer is refused", (await ask(ada, "player:answer", 0)).ok === false);
  check("the projector was not told the answer", !leaks(h));
  check("no phone was told the answer", ![ada, bart, sam2].some((c) => leaks(c)));

  // ---------- second vote ----------
  await ask(h, "lecture:revote");
  await settle(ada, bart);
  check("a second vote opens for everyone", ada.last["lecture:phone"].phase === "question" && ada.last["lecture:phone"].question.revote === true && !ada.last["lecture:phone"].answered);
  await ask(bart, "player:answer", 1);
  await ask(h, "lecture:close");
  check("both votes are shown side by side", h.last["lecture:state"].priorSummary?.counts.join() === "1,2" && h.last["lecture:state"].summary.counts.join() === "0,1");
  check("still no answer anywhere", ![h, ada, bart, sam2].some((c) => leaks(c)));
  await ask(h, "lecture:revote");
  check("there is no third vote", h.last["lecture:state"].phase === "votes");
  await ask(h, "lecture:reveal");
  await settle(ada, bart);
  check("the reveal marks the answer", h.last["lecture:state"].answer?.index === 1 && /ZEBRA/.test(h.last["lecture:state"].explanation));
  const br = bart.last["lecture:phone"].result;
  check("a phone is told how it did, from the second vote", br.correct === true && br.yourAnswer === "False" && br.scoring === false);
  check("somebody who voted once is not told they never answered", ada.last["lecture:phone"].result.answered === true);
  await ask(h, "lecture:revote");
  check("no second vote after the answer is out", h.last["lecture:state"].phase === "results");

  // ---------- moving about ----------
  await ask(h, "lecture:idle");
  await settle(ada);
  check("leaving the slide clears the phones", ada.last["lecture:phone"].phase === "idle");
  await ask(h, "lecture:open", "recall"); // an earlier question than the one just asked
  await ask(ada, "player:answer", 1);
  await ask(h, "lecture:idle");
  check("no answers while the slides have moved on", (await ask(bart, "player:answer", 1)).ok === false);
  await ask(h, "lecture:open", "recall");
  check("coming back to an open question keeps its answers", h.last["lecture:state"].phase === "question" && h.last["lecture:state"].answered === 1);
  await ask(h, "lecture:open", "true-one");
  check("going back to a finished one shows it as it was", h.last["lecture:state"].phase === "results" && h.last["lecture:state"].priorSummary?.counts.join() === "1,2");
  await ask(h, "lecture:open", "recall");
  for (const ev of ["host:start", "host:next", "host:prev", "host:skip", "host:replay", "host:revote"]) h.s.emit(ev);
  h.s.emit("host:goto", 0);
  h.s.emit("host:pause", true);
  await settle(h);
  await ask(h, "lecture:open", "recall");
  check("the messages that run a game cannot disturb it", h.last["lecture:state"].phase === "question" && h.last["lecture:state"].answered === 1);

  // ---------- dropping out ----------
  ada.s.close();
  await until(async () => { await settle(h); return h.last["lobby:players"]?.some((p) => p.name === "Ada Lovelace" && !p.connected); });
  const ada2 = await join(h, "ada");
  check("a phone that dropped comes back as the same student", ada2.res.ok && ada2.res.name === "Ada Lovelace", ada2.res.error);
  check("and is not asked again", ada2.res.lecture.phase === "question" && ada2.res.lecture.answered === true);
  h.s.close();
  check("students can answer while the slides reconnect", (await ask(bart, "player:answer", 0)).ok === true);
  const h2 = await connect();
  h2.pin = h.pin;
  check("the wrong token does not get the lecture", (await ask(h2, "host:resume-session", { pin: h.pin, token: "x" })).ok === false);
  const back = await ask(h2, "host:resume-session", { pin: h.pin, token: h.res.hostToken });
  check("the slides reconnect where they were", back.ok && h2.last["lecture:state"].id === "recall" && h2.last["lecture:state"].answered === 2);
  const qr = await ask(h2, "lecture:qr", `${URL}/?pin=${h.pin}`);
  check("the join code is drawn", qr.ok && qr.svg.startsWith("<svg"));

  // ---------- the report ----------
  await ask(h2, "lecture:open", "never"); // opened, and nobody answers
  const fin = await ask(h2, "lecture:finish");
  check("finishing saves the report", fin.ok && typeof fin.reportId === "string");
  await settle(bart);
  check("phones are thanked", bart.last["lecture:phone"].phase === "end");
  const csv = await (await api(`reports/${fin.reportId}/participation`)).text();
  const rows = Object.fromEntries(csv.trim().split("\n").slice(1).map((l) => [l.split(",")[0], l]));
  check("participation is keyed by the class list's id", rows["9001"] === "9001,Ada Lovelace,2,2", csv);
  check("one vote of the two still counts as taking part", rows["9003"] === "9003,Sam Smith,1,2", csv);
  check("the other person of that name is not credited", rows["9002"] === "9002,Sam Smith,0,2", csv);
  check("the absent are listed on zero", rows["9004"] === "9004,Absent Annie,0,2", csv);
  check("everyone on the list is there once", Object.keys(rows).length === 5 && csv.trim().split("\n").length === 6, csv);
  const rep = await (await api(`reports/${fin.reportId}`)).json();
  check("the report has the questions that were asked, and only those", rep.questions.map((x) => x.text).sort().join() === "Accuracy is enough,Which catches more?");
  check("a game's report has no participation", (await api(`reports/nope/participation`)).status === 404);

  // ---------- nicknames, when there is no class list ----------
  const n = await open();
  const nick = await join(n, "quiet otter", "name");
  check("without a class list a nickname will do", nick.res.ok && nick.res.name === "quiet otter");
  await ask(n, "lecture:open", "feel");
  await ask(nick, "player:answer", 2);
  await ask(n, "lecture:close");
  check("a plain poll says a reveal would add nothing", n.last["lecture:state"].more === false && n.last["lecture:state"].id === "feel");
  await ask(n, "lecture:reveal");
  await settle(nick);
  check("a poll has no right answer to show", n.last["lecture:state"].answer === null && nick.last["lecture:phone"].result.unscored === true);

  // ---------- nobody pressed finish ----------
  const before = (await reports()).length;
  await stop("SIGKILL"); // as abrupt as it gets, with a question still open
  await start(300);
  const saved = await reports();
  check("a crash loses no lecture", saved.length === before + 1 && saved.some((g) => g.kind === "lecture" && g.question_count === 1 && g.player_count === 1), JSON.stringify(saved));
  const w = await open();
  const wp = await join(w, "patient heron", "name");
  await ask(w, "lecture:open", "feel");
  await ask(wp, "player:answer", 0);
  w.s.close();
  check("a lecture walked away from is saved", await until(async () => (await reports()).length === before + 2));
  const e = await open();
  e.s.close();
  await new Promise((r) => setTimeout(r, 600));
  check("a lecture nobody answered leaves no report", (await reports()).length === before + 2);

  check("a name with a comma survives the file", participationCsv({ asked: 1, players: [] }, { students: [{ name: "Smith, Al", id: "1" }] }).includes('1,"Smith, Al",0,1'));
} catch (e) {
  console.error("threw:", e);
  fail.push(e.message);
} finally {
  for (const s of sockets) s.close();
  await api(`roster/${ROSTER}`, { method: "DELETE" }).catch(() => {});
  await stop("SIGTERM");
  await rm(DATA, { recursive: true, force: true });
}
console.log(`\n${count - fail.length}/${count} passed`);
if (fail.length) { console.error(`FAILED: ${fail.join(", ")}`); process.exit(1); }
process.exit(0);
