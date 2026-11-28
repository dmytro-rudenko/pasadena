---
name: penny
description: Use when the user asks to prototype the UI, build a browser prototype, compare UI options, or make a design question visible. Shows 2-4 working variants, debugs the chosen one with the user, and records sign-off for the spec
model: opus
effort: medium
allowed-tools:
  - Read
  - Grep
  - Glob
  - LS
disallowed-tools:
  - NotebookEdit
---

# Prototyping

Put working variants in front of the user, then debug the one they pick until
it is right. The specification draws from the resulting record of validated
choices and debug findings.

<HARD-GATE>
A spec for work with a UI surface is written only after this skill has signed
off. The spec therefore describes a design the user has exercised and includes
every issue found during prototype debugging.
</HARD-GATE>

## Tools

**This skill writes only under `docs/sdd/proto/<slug>/`** — the variants, the
screens, and `decision.md`. That is prototype code, thrown away by design, so
the product tree stays untouched no matter how far the debug loop goes. When a
browser tool is available (Playwright or Claude in Chrome), you drive the
prototype through it. No subagents: the point of this phase is that you use the
prototype yourself.

## When

Offer this as soon as the work has a visual or interactive surface. An early
offer ensures visual questions reach the browser while they can still shape the
design.

The test is still per-question: **would the user understand this better by
seeing it than by reading it?** Use the terminal for conceptual UI questions
such as "What does 'compact' mean for this list?" Use the browser for visual
comparisons such as "Which of these three list densities reads better?"

Backend-only work, such as a hook, parser, or migration, uses a spike as its
equivalent evidence: the cheapest investigation that answers the question,
with throwaway output.

## The offer

Send one message containing only this offer:

> Це буде швидше показати, ніж описати. Зберу 2–4 робочі варіанти в браузері —
> покликаєш, поламаєш, скажеш що не так. Відкривати?

Wait for the answer. If they decline, continue in the terminal and offer again
only when they raise it.

## Default format: HTML artifacts

Unless the user or the spec explicitly asks for another form (a framework app,
a specific stack), prototype as self-contained HTML artifacts:

- Write each variant as a single `.html` file under
  `docs/sdd/proto/<slug>/variants/<x>/index.html` — inline CSS and JS, no build
  step. A choice screen is one file under `screens/` in the same way.
- Load `artifact-design` before writing the first file, then publish every
  variant with the `Artifact` tool and give the user the artifact links, one per
  variant. Republish a fixed variant under a fresh filename, as below.
- When there is no `Artifact` tool, the user opens the local files in their own
  browser, or you open them with Playwright or Claude in Chrome when either is
  available.
- Debug the local file, not the published page: the loop below is unchanged.
  Nothing reports clicks, so the user's choice and comments arrive in chat only.

## Two shapes of content

**Choice screens** — `docs/sdd/proto/<slug>/screens/<name>.html`. For comparing
approaches: A/B/C options, pros and cons, side-by-side wireframes. Each screen
carries its own inline CSS and writes only content. Label the options with
letters so the user can name the choice in chat:

```html
<!doctype html><html><head><meta charset="utf-8"><title>Layout</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 2rem; }
  .options { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); }
  .option { border: 1px solid #8884; border-radius: 8px; padding: 1rem; }
  .letter { font-weight: 700; margin-right: .5rem; }
</style></head><body>
<h2>Which layout?</h2>
<div class="options">
  <div class="option"><span class="letter">A</span>
    <h3>Sidebar</h3><p>Nav stays visible; costs 240px.</p></div>
  <div class="option"><span class="letter">B</span>
    <h3>Top bar</h3><p>Full width; nav truncates on mobile.</p></div>
</div></body></html>
```

**Live variants** — `docs/sdd/proto/<slug>/variants/{a,b,c}/index.html`. Real
working HTML/CSS/JS you can click through. Each carries its own design, and that
design is the thing under review. What every variant
needs alike — reset, mock data, helpers — is written once in
`docs/sdd/proto/<slug>/shared/` and linked as `../../shared/<file>`, so each
`index.html` holds only what makes that variant different.

## Rules that keep it useful

- **Always show 2–4 variants.** This range keeps the set focused on one
  decision.
- **Genuinely different approaches.** Each variant names its trade-off. Three
  colour schemes of one layout count as one variant.
- **Real content where it matters.** Placeholder text hides the design problems
  that only long names, empty states and eight-item lists reveal.
- **Write HTML to the file.** The user reads it in the browser, while the
  terminal remains for commands and concise updates.
- **Always use a fresh filename.** `layout.html` → `layout-v2.html`. The history
  of the iteration is worth as much as its result. Start the next version as a
  copy of the last one (`cp -r docs/sdd/proto/<slug>/variants/c
  docs/sdd/proto/<slug>/variants/c2`) and change it with Edit; write it whole
  only when most of it changes.
- **Scale fidelity to the question.** A wireframe answers "where does it go";
  only a real prototype answers "does this feel right to use".

## The debug loop — this is the point

A picked variant enters the debug loop. Drive it yourself before asking the
user to judge it again:

1. Open it with Playwright or Claude in Chrome and **use** it — click through
   the complete flow, including the states beyond the landing view. With no
   browser tool, ask the user to open the file and report what they see.
2. Read the console. Every error there, except a missing favicon, belongs to
   the prototype.
3. Screenshot the states that matter: empty, full, error, narrow viewport.
4. Fix what you find, write the next version, tell the user what changed and
   what to look at.

Loop until the user confirms the problems are resolved. Complete every
necessary iteration before committing the spec.

Take the user's choice and comments from the chat. Treat an ambiguous choice as
a question and ask the user to resolve it.

## Sign-off

The phase ends when the user says the prototype is right. Write
`docs/sdd/proto/<slug>/decision.md` — short, and the only durable artifact this
phase owes anyone:

```markdown
# <slug> — prototype decision

**Chosen:** variant B (top bar).
**Why:** the sidebar cost 240px that the table needed at 1280px, which only
showed up with real column counts.
**Changed while debugging:** nav collapses to icons under 900px — the original
wrapped to two rows; empty state needed its own copy, the generic one read as
an error.
**Ruled out:** variant C (command palette only) — fast for us, undiscoverable
for a first-time user in testing.
**Open:** the mobile breakpoint is untested below 380px.
```

Then update `## Now`, write a `✎` note, commit the prototype directory, and
hand back to `sheldon`. The spec cites this file and argues from it.

## Decision and acceptance rules

| Situation | Rule |
|---|---|
| The design appears obvious | A ten-minute prototype confirms it or exposes changes before the spec is written. |
| The user picks a variant | The selection starts the debug loop; user sign-off completes the phase. |
| The spec needs visual evidence | Prototype, debug, and sign-off happen before specification writing. |
| The user needs a comparison | Present at least two and at most four genuinely different variants. |
| The prototype looks right in a screenshot | Exercise the live flow and inspect all relevant states before sign-off. |
