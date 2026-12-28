// Turning a stored game into something a teacher reads: absentees folded in
// from the class list, and the CSV export.
import * as Q from "./questions.js";
import { loadRoster } from "./content.js";

/** Add absentees to a report when the game was played against a roster. */
export async function withRoster(report) {
  if (!report.game.roster_id) return report;
  try {
    const roster = await loadRoster(report.game.roster_id);
    // players are stored under their canonical roster name, but match on id too
    // in case the roster file was edited between the game and the report
    const played = new Set(report.players.map((p) => Q.normText(p.identifier || p.name)));
    const didPlay = (s) => played.has(Q.normText(s.name)) || (s.id && played.has(Q.normText(s.id)));
    report.roster = {
      title: roster.title,
      total: roster.students.length,
      absent: roster.students.filter((s) => !didPlay(s)).map((s) => s.name),
    };
  } catch {
    /* roster file has gone away; report is still valid without it */
  }
  return report;
}

export const csvName = (g) => `${g.title.replace(/[^\w-]+/g, "_")}_${new Date(g.started_at).toISOString().slice(0, 10)}.csv`;

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const formatResponse = (r) => {
  if (Array.isArray(r)) return r.join(" | ");
  if (r == null) return "";
  // a tapped point on a picture, as percentages across and down
  if (typeof r === "object") return "x" in r ? `${Math.round(r.x * 100)}%, ${Math.round(r.y * 100)}%` : JSON.stringify(r);
  return String(r);
};

export function toCsv(report) {
  const head = ["player", "identifier", "rank", "total_score", "question", "type", "question_text", "correct_answer", "response", "correct", "points", "seconds"];
  const lines = [head.join(",")];
  const qByIdx = new Map(report.questions.map((q) => [q.idx, q]));
  for (const p of report.players) {
    for (const a of p.answers) {
      const q = qByIdx.get(a.idx) || {};
      lines.push([
        p.name, p.identifier, p.rank, p.score,
        a.idx + 1, q.type, q.text, q.answer,
        formatResponse(a.response), a.correct == null ? "" : a.correct ? "yes" : "no",
        a.points, a.ms == null ? "" : (a.ms / 1000).toFixed(1),
      ].map(csvCell).join(","));
    }
  }
  return lines.join("\n") + "\n";
}

/**
 * Participation in one lecture: one row per student with how many of its
 * questions they answered, right or wrong. With a class list everybody on it is
 * here, absentees on zero, keyed by the list's own id so a gradebook can match
 * them without comparing names. The counts are left raw; what they are worth is
 * the course's business.
 */
export function participationCsv({ asked, players }, roster) {
  const byKey = new Map(players.filter((p) => p.roster_key).map((p) => [p.roster_key, p]));
  const byName = new Map(players.filter((p) => !p.roster_key).map((p) => [p.identifier ?? p.name, p]));
  const lines = ["id,name,answered,asked"];
  const row = (id, name, n) => lines.push([id, name, n, asked].map(csvCell).join(","));
  for (const s of roster?.students ?? []) {
    const p = s.id ? byKey.get(s.id) : byName.get(s.name);
    if (p) { byKey.delete(s.id); byName.delete(s.name); }
    row(s.id, s.name, p?.answered ?? 0);
  }
  // no class list, or somebody taken off it since
  for (const p of [...byKey.values(), ...byName.values()]) row(p.roster_key, p.identifier ?? p.name, p.answered);
  return lines.join("\n") + "\n";
}

/**
 * The gradebook as a spreadsheet: one row per student, one column per game.
 * `percent` puts the share of scored questions they got right in each cell,
 * which is what a grade usually is; `points` puts the game score, speed
 * bonuses and all. A game they did not play is left blank, not zero, so
 * absence stays distinguishable from a score of nothing.
 */
export function gradebookCsv({ games, rows }, metric = "percent") {
  const when = (g) => new Date(g.started_at).toISOString().slice(0, 10);
  const head = ["student", "nicknames", ...games.map((g) => `${g.title} (${when(g)})`), "games_played", "correct", "scored", "percent"];
  const cell = (c) => {
    if (!c) return "";
    if (metric === "points") return c.score;
    return c.scored ? Math.round((c.correct / c.scored) * 100) : "";
  };
  const lines = [head.map(csvCell).join(",")];
  for (const r of rows) {
    const played = r.cells.filter(Boolean).length;
    lines.push([
      r.who, r.nicknames.join(" | "), ...r.cells.map(cell),
      played, r.correct, r.scored, r.scored ? Math.round((r.correct / r.scored) * 100) : "",
    ].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
