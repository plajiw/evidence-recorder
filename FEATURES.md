# Features and roadmap

What evidence-recorder does, what is being built, and what is planned. Every item serves the same principles:

- **Honest proof.** Evidence must fail when the feature is broken. The tool refuses to show claims it cannot verify.
- **Low token cost.** The tool does the deterministic work (detection, masking, diagnosis); the agent only writes the flow and reads a few lines.
- **Any agent, any project.** CLI, MCP and plain files. No dependency on one AI, framework, language or port.
- **Never lose the user's work.** Anything that touches the user's files or data must restore it, whatever happens.
- **Serious, practical output.** Evidence that explains itself to a reviewer without the tool.

Status: `done` · `next` (being built) · `planned` · `idea`. Source: who raised it.

## Done

| Feature | Notes |
|---|---|
| Headless recording, video + screenshots + network panel | `evrec record` |
| Automatic findings | HTTP errors, slow requests, exceptions, console, error toasts, raw i18n keys, broken text, broken images, overflow, endless loading |
| Failure diagnosis | `failure.md` + elements on screen as locators |
| Knowledge per project | `evrec knowledge`, written only on change |
| Scan without flow | users x routes x viewports x themes |
| Before/after with safe swap | `evrec before-after`, watchdog, recovery on next command, `evrec restore` |
| Scenarios | `--viewport` presets or WxH, `--theme`, `--app-locale`, `--pace`, combinations, `resize()`, `responsive()` |
| Studio | live view, timeline, findings, network, compare, scan matrix, notes; EN/PT-BR; auto port |
| Video export | `evrec export` and the studio's Download video: no info strip, 1x to 2x, shorter waits, before and after in one video; nothing is recorded again |
| Agents | `evrec agents --write`, MCP server, compact output, exit codes |

## Next (block 1, approved)

| Feature | Why | Source |
|---|---|---|
| `evrec lint` for flows | Blocks weak proofs before recording: no `check`, a check that cannot fail, `highlight` without `when`, fixed sleeps | roadmap |
| Ready-made proofs (`expect`) | `expect.api(re).status(201)`, `expect.text(loc, 'x')`, `expect.noFindings()`: shorter flows, standard failure messages | roadmap |
| Known issues | `.evrec/known.json`; known findings are labeled, the summary highlights only new ones | roadmap |
| Trace and repro on failure | `trace.zip` (Playwright Trace Viewer) and `repro.md` (steps, failing request as masked cURL, version) only when it fails | roadmap |
| Watchdog survives a process-tree kill | Interrupting from an agent kills the whole process tree, watchdog included, so the original code stayed in place until the next run. The watchdog must be detached from the tree. **Highest risk: a commit without the fix** | feedback (Hub) |
| `cleanup` may be sync | A non-async `cleanup` crashed the run with a confusing error that hid the result | feedback (Hub) |
| Guide: run before-after in the background | It takes minutes; agents should not block on it | feedback (Hub) |

## Planned

| Feature | Why | Source |
|---|---|---|
| Pending cleanup survives interruption | An interrupted run left test data (and a changed theme) in the database. Register the pending `cleanup` and run it together with the restore (signal, watchdog or next command) | feedback (Hub) |
| "Safe to save" status | The user could not tell when it was safe to save. `evrec status` and a studio banner: "code swapped, do not save" / "clear" | feedback (Hub) |
| Side-by-side aligned per step | Before and after drift apart (one side on step 2, the other on step 1). Cut both videos per step and pad the shorter segment | feedback (Hub) |
| Several flows in one before-after | Two flows swapped the code twice. Record all afters, swap once, record all befores, restore once | feedback (Hub) |
| Comparison summary image | One frame per step, before and after side by side, labeled; no need to build it by hand | feedback (Hub) |
| Last-run diff in the summary | New findings, checks that started failing, requests that got slower | roadmap |
| Visual baseline | `evrec baseline` stores approved screenshots; later runs report visual changes as findings | roadmap |
| One-line flow | `evrec record --url /x --click "Save" --expect-api "POST /x 201"` without a file | roadmap |
| `evrec watch <flow>` | Re-run (or dry-run) on save: implement, validate, repeat | roadmap |
| `--repeat N` flakiness | The same proof passing and failing is reported as flaky, not as pass or fail | roadmap |
| Web vitals per step | LCP, CLS, INP and long tasks as numbers; slowness becomes a finding | roadmap |
| HAR export | Network in the standard format (DevTools, Postman, Charles) | roadmap |
| `evrec pr` | One Markdown for an MR from several evidences, size-aware; never posts | roadmap |
| Single-file HTML report | Send the evidence to someone without the tool | roadmap |
| Visible personal data warning | Warn when CPF or e-mail is visible on screen without `blur` | roadmap |

## Ideas

| Feature | Note |
|---|---|
| Full mobile emulation on `resize()` | Today only the size changes; touch and user agent stay as at the start. At least warn in the summary |
| Accessibility audit | Needs axe-core: new dependency, requires approval |
| Two users in one video | Split screen, e.g. admin invites, invitee receives |
| Real Chrome mode polish | `--browser http://host:9222` already attaches; document and test it |

## Project-specific (not the tool)

| Item | Project | Note |
|---|---|---|
| Theme shortcut (dark, NetSuite, YonBIP) | invent.hub | A `shortcuts.setTheme(name)` in the Hub config instead of SQL inside flows. The tool already supports `shortcuts` |
| Error toast selectors and i18n key pattern | invent.hub | Add to `detectors` in the Hub config |
