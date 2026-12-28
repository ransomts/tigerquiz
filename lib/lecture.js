// A lecture: questions asked from inside somebody else's slides.
//
// The slides live on the instructor's laptop. They open a question when they
// reach its slide and put it away when they leave, in whatever order the
// lecture goes, so this is a Room without the game: no clock, no points, no
// leaderboard, and no "next question".
//
// Three rules it keeps that Room does not:
//
//   1. Closing the vote and revealing the answer are separate steps. Until the
//      reveal, nothing sent to a phone or to the projector says which choice is
//      right, so a class can discuss the split and vote again honestly.
//   2. Going back never erases. A question that has been asked is shown again
//      as it was left. Room.goTo() rewinds instead, which is right for a game.
//   3. Every answer is written down as it arrives, and a lecture nobody
//      pressed Finish on is still a report. It may be somebody's participation.
import QRCode from "qrcode";
import * as Q from "./questions.js";
import * as store from "./db.js";
import { Room } from "./room.js";
import { rooms } from "./registry.js";
import { LECTURE_GRACE_MS } from "./config.js";

/** What a slide can ask. The rest need a screen the slides do not have. */
export const LECTURE_TYPES = ["choice", "truefalse", "poll"];

/** Check the questions a deck sends, and turn them into a quiz a Room can hold. */
export function deckQuiz(deck) {
  if (!deck || typeof deck !== "object") throw new Error("The slides sent no questions");
  if (!Array.isArray(deck.questions) || !deck.questions.length) throw new Error("These slides have no questions in them");
  if (deck.questions.length > 100) throw new Error("Too many questions for one lecture");
  const seen = new Set();
  const questions = deck.questions.map((raw, i) => {
    const id = String(raw?.id ?? "");
    if (!/^[\w-]{1,60}$/.test(id)) throw new Error(`question ${i + 1}: needs an id of letters, digits, dash or underscore`);
    if (seen.has(id)) throw new Error(`question ${i + 1}: the id "${id}" is used twice`);
    seen.add(id);
    // an unknown type would quietly become multiple choice; say so instead
    if (!LECTURE_TYPES.includes(raw.type)) throw new Error(`question ${i + 1}: a lecture can ask ${LECTURE_TYPES.join(", ")}`);
    // answers are written down by name as they come in, so a promise not to is one this cannot keep
    if (raw.anonymous) throw new Error(`question ${i + 1}: anonymous questions are not available in a lecture`);
    return { ...Q.normalizeQuestion(raw, i), id, time: 0 };
  });
  return {
    id: /^[\w-]{1,60}$/.test(String(deck.id ?? "")) ? String(deck.id) : "lecture",
    title: String(deck.title || "Lecture").slice(0, 200),
    questions,
    identifier: null,
    phoneText: true,
  };
}

/**
 * @typedef {object} Asked
 * @property {"question" | "votes" | "results"} phase
 * @property {Map<string, { response: any, ms: number }>} votes
 * @property {{ votes: Map<string, { response: any, ms: number }>, summary: any } | null} first  the vote before the discussion
 * @property {number} openedAt
 */

export class LectureRoom extends Room {
  constructor(io, pin, hostId, quiz, roster, owner = null) {
    super(io, pin, hostId, quiz, roster, owner, { scoring: false, kind: "lecture" });
    this.state = "idle"; // idle | question | votes | results | end
    /** @type {Map<number, Asked>} */
    this.asked = new Map();
  }

  describe() {
    return { ...super.describe(), lecture: true, questions: this.quiz.questions.map((q) => ({ id: q.id, type: q.type })) };
  }

  /** @returns {Asked | null} */
  get now() {
    return this.asked.get(this.qIndex) ?? null;
  }

  // ---------- driven by the slides ----------
  /** Show a question: a new one opens for answers, an old one comes back as it was left. */
  open(id) {
    if (this.state === "end") throw new Error("This lecture has finished");
    const index = this.quiz.questions.findIndex((q) => q.id === id);
    if (index < 0) throw new Error("These slides and this lecture do not match. Start the lecture again.");
    this.qIndex = index;
    if (!this.asked.has(index)) {
      this.asked.set(index, { phase: "question", votes: new Map(), first: null, openedAt: Date.now() });
      this.recordCurrent();
    }
    this.answers = this.now.votes;
    this.state = this.now.phase;
    this.publish();
  }

  closeVote() {
    if (this.state !== "question") return;
    this.setPhase("votes");
  }

  reveal() {
    if (this.state !== "votes") return;
    this.setPhase("results");
  }

  /**
   * Ask again after a discussion. Only before the reveal, and once: a second
   * vote taken after seeing the answer measures nothing.
   */
  revote() {
    if (this.state !== "votes" || this.now.first) return;
    const a = this.now;
    a.first = { votes: a.votes, summary: this.summary(a.votes) };
    a.votes = new Map();
    a.openedAt = Date.now();
    this.answers = a.votes;
    this.setPhase("question");
  }

  /** Back to ordinary slides. An open question keeps its answers and can be returned to. */
  idle() {
    if (this.state === "end") return;
    this.state = "idle";
    this.publish();
  }

  setPhase(phase) {
    this.now.phase = phase;
    this.state = phase;
    this.publish();
  }

  // ---------- answers ----------
  recordAnswer(name, response) {
    if (this.state !== "question") return { ok: false, error: "Voting is closed" };
    if (this.answers.has(name)) return { ok: false, error: "Already answered" };
    const q = this.question;
    let value;
    try {
      value = Q.parseResponse(q, response);
    } catch (e) {
      return { ok: false, error: e.message };
    }
    const ms = Date.now() - this.now.openedAt;
    this.answers.set(name, { response: value, ms });
    // A second vote replaces that student's first. Somebody who only voted the
    // first time keeps that answer, and so still took part.
    store.recordAnswers(this.id, this.qIndex, [
      { player: name, response: value, ms, correct: Q.grade(q, value, null).correct, points: 0 },
    ]);
    this.io.to(this.hostRoom).emit("lecture:answered", { answered: this.answers.size, players: this.players.size });
    // no closing by itself when everyone is in: the instructor decides
    return { ok: true };
  }

  recordCurrent() {
    const q = this.question;
    store.recordQuestion(this.id, this.qIndex, {
      type: q.type, text: q.text, answerLabel: Q.answerView(q)?.label ?? null, choices: Q.choiceLabels(q),
      explanation: q.explanation, sourceIndex: q.sourceIndex, correctAnswer: q.answer, weight: q.weight,
    });
  }

  summary(votes) {
    return Q.summarize(this.question, null, [...votes.values()].map((a) => a.response));
  }

  // ---------- what each screen shows ----------
  // Whole snapshots rather than steps, so a screen that reconnects is put right
  // by the same message everybody else gets.

  /** The panel in the slides. */
  stageView() {
    const base = { phase: this.state, players: this.players.size, pin: this.pin };
    if (this.state === "idle" || this.state === "end") return base;
    const q = this.question;
    const a = this.now;
    const v = {
      ...base, id: q.id, type: q.type, text: q.text, choices: q.choices,
      answered: a.votes.size, revote: !!a.first,
      // the answer belongs to the reveal, and is not sent before it
      answer: null, explanation: null, summary: null, priorSummary: null, canRevote: false,
      // whether a reveal would add anything; a plain poll is finished once its votes are up
      more: q.type !== "poll" || !!q.explanation,
    };
    if (this.state === "question") return v;
    v.summary = this.summary(a.votes);
    v.priorSummary = a.first?.summary ?? null;
    v.canRevote = this.state === "votes" && !a.first;
    if (this.state === "results") {
      v.answer = Q.answerView(q);
      v.explanation = q.explanation;
    }
    return v;
  }

  /** One student's phone. */
  phoneView(name) {
    if (this.state === "idle" || this.state === "end") return { phase: this.state };
    const q = this.question;
    const a = this.now;
    if (this.state === "votes") return { phase: "votes", answered: a.votes.has(name) };
    if (this.state === "question") {
      return {
        phase: "question", answered: a.votes.has(name),
        question: {
          index: this.qIndex, endsAt: null, totalMs: 0, remainingMs: 0, paused: false,
          revote: !!a.first, ...Q.playerView(q, null, { showText: true }),
        },
      };
    }
    const mine = a.votes.get(name) ?? a.first?.votes.get(name) ?? null;
    const graded = mine ? Q.grade(q, mine.response, null) : { correct: null, ratio: 0 };
    return {
      phase: "results",
      result: {
        type: q.type, unscored: Q.isUnscored(q.type), scoring: false,
        correct: graded.correct, ratio: graded.ratio, gained: 0, bonus: 0, streak: 0,
        answer: Q.answerView(q), yourAnswer: Q.responseLabel(q, mine?.response ?? null, null),
        explanation: q.explanation, answered: !!mine, endedBy: "host",
      },
    };
  }

  publish() {
    this.io.to(this.hostRoom).emit("lecture:state", this.stageView());
    for (const p of this.players.values()) {
      if (p.socketId) this.io.to(p.socketId).emit("lecture:phone", this.phoneView(p.name));
    }
  }

  addPlayer(name, socketId, identity, rosterKey = null) {
    const p = { name, socketId, score: 0, connected: true, streak: 0, identity, team: null, uploadToken: null };
    this.players.set(name, p);
    store.upsertPlayer(this.id, name, identity, null, rosterKey);
    return p;
  }

  joinQr(url) {
    return QRCode.toString(String(url).slice(0, 300), { type: "svg", margin: 1, color: { dark: "#111111", light: "#ffffff" } });
  }

  // ---------- ending ----------
  /** Save the report. Safe to call twice. A lecture nobody answered leaves none. */
  finish() {
    if (this.state === "end") return;
    this.state = "end";
    this.reportId = store.finishLecture(this.id, Date.now()) ? this.id : null;
    this.publish();
  }

  /** The slides went away. Students keep answering; the room waits much longer than a game. */
  hostDropped() {
    clearTimeout(this.hostGrace);
    this.hostGrace = setTimeout(() => this.destroy(), LECTURE_GRACE_MS);
  }

  hostReturned(socket) {
    clearTimeout(this.hostGrace);
    this.hostGrace = null;
    this.hostId = socket.id;
    socket.join(this.hostRoom);
    socket.emit("lecture:state", this.stageView());
  }

  destroy() {
    clearTimeout(this.hostGrace);
    this.finish();
    rooms.delete(this.pin);
  }

  // The messages that run a game do nothing here. A stray one must not reach
  // Room's versions, which rewind, delete and award.
  startQuestion() {}
  goTo() {}
  endQuestion() {}
  setPaused() {}
  restart() {}
  removePlayer() { return null; }
}
