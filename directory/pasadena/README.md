# pasadena

Skills-only edition of Pasadena for the Claude plugin directory. Pasadena is a Claude Code plugin for spec-driven development: it agrees a spec, turns it into a plan, builds independent plan tasks in parallel, and keeps a task journal in the branch.

## Skills

| Skill | Job |
| --- | --- |
| `sheldon` | Scopes the request, asks focused questions, and writes an agreed spec. |
| `penny` | Builds two to four browser prototypes for a UI decision, tests the chosen version with you, and records the decision. |
| `leonard` | Uses Claude Code plan mode to split the spec into executable tasks and safe parallel waves. |
| `wolowitz` | Runs each wave, verifies it, commits every task, reviews the branch, and records progress on the PR. |
| `amy` | Writes failing tests before production code and demands proof from a fresh run before anything is called done. |
| `leslie` | Finds the root cause of a bug or unexpected failure in four phases before any fix, then fixes it through amy. |
| `bernie` | Checks a feature end-to-end in the browser with evidence, or adds a lasting Playwright e2e test. |
| `stuart` | Screenshots a page at several breakpoints, reports layout defects, and fixes them after your approval. |
| `raj` | Starts, updates, resumes, hands off, and closes the session journal. |
| `journal` | The `/journal` entry point to the session journal: start, note, pause, finish. |
| `pasadena` | Reads the journal and routes to the next workflow skill. |

## Commands

- `/pasadena:bazinga` is an alias for `/pasadena:pasadena`.
- `/pasadena:issue <number>` reads that GitHub issue with `gh` and starts the workflow from it.

## Differences from the full plugin

- No automatic journal updates and no session-start digest: `## Now` is updated at phase boundaries and before a deliberate stop, so a session that ends abruptly resumes from the last update.
- No Codex delegation: Claude does all the reading, writing and reviewing.
- No quality-gate tools: the dryer, crapper and mutator checks are not part of this edition.
- No live prototype server: `penny` shows variants as artifacts or opens the files for you, with no hot reload.
- Tools are not pre-approved, so expect permission prompts for `git`, `gh` and similar commands.

The full plugin, with hooks, Codex delegation and quality gates, lives at <https://github.com/dmytro-rudenko/pasadena>.

## License

Pasadena is MIT-licensed. Parts of the skill text derive from other open-source projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
