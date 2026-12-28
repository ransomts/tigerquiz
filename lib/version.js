// Which build this is, so a page, a log line or a monitor can say.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";

export const VERSION = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version;

/**
 * The commit, when it is cheap to know: handed in at build time, since the
 * Docker image has no .git, or read straight out of a checkout's .git. Null is
 * a fine answer; the version is what counts.
 */
function findCommit() {
  const git = (name) => readFileSync(path.join(ROOT, ".git", name), "utf8").trim();
  let sha = process.env.TIGERQUIZ_COMMIT || "";
  if (!sha) {
    try {
      sha = git("HEAD");
      if (sha.startsWith("ref: ")) {
        const ref = sha.slice(5);
        try {
          sha = git(ref);
        } catch {
          sha = git("packed-refs").split("\n").find((l) => l.endsWith(` ${ref}`)) ?? "";
        }
      }
    } catch { /* not a checkout, or a worktree */ }
  }
  return sha.match(/^[0-9a-f]{7,40}\b/)?.[0].slice(0, 7) ?? null;
}

// Read once at startup, so it names the code that is running even after a pull.
export const COMMIT = findCommit();
