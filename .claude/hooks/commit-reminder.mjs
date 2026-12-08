// PostToolUse hook: reminds the agent to commit and push when work has sat uncommitted too long.
// Silent unless the working tree has been dirty for 20 minutes; then at most once every 10.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const LIMIT_MIN = 20, REPEAT_MIN = 10;
const run = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
try {
  process.chdir(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  const state = join(run('git rev-parse --git-dir'), 'commit-reminder.json');
  if (run('git status --porcelain') === '') {
    if (existsSync(state)) rmSync(state);
  } else {
    const head = run('git rev-parse HEAD'), now = Date.now();
    let s = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')) : null;
    if (!s || s.head !== head) s = { head, since: now, reminded: 0 };
    const mins = Math.floor((now - s.since) / 60000);
    const due = mins >= LIMIT_MIN && now - s.reminded >= REPEAT_MIN * 60000;
    if (due) s.reminded = now;
    writeFileSync(state, JSON.stringify(s));
    if (due) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext:
        `Reminder from the repository's commit hook: there has been uncommitted work here for ${mins} minutes. ` +
        'Commit and push what works now, even if the larger change is unfinished, so it is saved and deployed.' } }));
    }
  }
} catch { /* never get in the agent's way because the reminder failed */ }
