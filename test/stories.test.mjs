// The stories say which checks prove them. This keeps that true: every check
// named in docs/user-stories.md has to exist, and every finished story has to
// name one or say that nothing covers it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const doc = await readFile(new URL("../docs/user-stories.md", import.meta.url), "utf8");
const stories = [...doc.matchAll(/^### ([A-Z]\d+)\. (.+?) — (.+)\n([\s\S]*?)(?=^##)/gm)].map(([, id, title, status, body]) => ({ id, title, status, body }));

test("every story has a known status and its own number", () => {
  assert.ok(stories.length >= 50, `only ${stories.length} stories found`);
  assert.equal(stories.length, doc.match(/^### /gm)?.length);
  assert.equal(new Set(stories.map((s) => s.id)).size, stories.length);
  for (const s of stories) assert.match(s.status, /^(done|partly done|open)$/, s.id);
});

test("a finished story says how it is checked, and an unfinished one what is missing", () => {
  for (const s of stories) {
    if (s.status !== "open") assert.match(s.body, /\*(Checked by|Not checked automatically:)\*/, s.id);
    assert.equal(/\*\*Missing:\*\*/.test(s.body), s.status === "partly done", s.id);
  }
});

test("every check a story names exists", async () => {
  for (const s of stories) {
    const line = s.body.match(/\*Checked by\* (.*?)(?: \*Not checked|\n|$)/)?.[1] ?? "";
    for (const part of line.split("; ").filter(Boolean)) {
      const suite = part.slice(0, part.indexOf(":"));
      const files = suite === "specs" ? ["../specs/Game.tla", "../specs/Lecture.tla"] : [`${suite}.test.mjs`];
      const source = (await Promise.all(files.map((f) => readFile(new URL(f, import.meta.url), "utf8")))).join("\n");
      const names = [...part.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      assert.ok(names.length, `${s.id}: ${part}`);
      for (const name of names) assert.ok(source.includes(name), `${s.id} names a check ${suite} does not have: ${name}`);
    }
  }
});
