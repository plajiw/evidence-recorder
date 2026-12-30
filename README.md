# evidence-recorder (`evrec`)

Record proof that a web app works, or that it is broken: MP4 video or screenshots, a network panel built from real DevTools traffic, automatic problem detection, and a Markdown report ready for an Issue, PR or MR.

Runs headless in the background, so your screen, mouse and browser stay free. It works from any terminal, from any AI agent (CLI or MCP), and with any web stack.

## Install

```bash
npm install            # inside this folder; Chromium-compatible browser + FFmpeg are bundled or detected
npm link               # optional: makes `evrec` available everywhere
evrec doctor           # checks Node, browser, FFmpeg, config, output folder
```

If the browser is missing, run `npx playwright-core install chromium` or install Google Chrome. Requires Node 20+.

## Quick start

```bash
cd my-web-project
evrec init                       # creates .evrec/ and detects the dev URL and login provider
# add local dev accounts to .evrec/config.local.mjs (ignored by git)
evrec inspect /orders            # elements as ready locators, API calls, visible defects
# write .evrec/flows/orders.flow.mjs (see "Flows")
evrec record orders --dry-run    # fast, no video: validates selectors
evrec record orders --network    # the real recording
evrec studio --open              # review it
```

Each run prints a few lines: the status, the failed checks, the findings and the evidence folder. The exit code is `0` for passed, `1` for failed or incomplete, `2` for a usage error, and `3` when a before-after restore failed (the output shows the backup). Add `--json` to get the full result instead.

## Commands

| Command | What it does |
|---|---|
| `evrec init` | Creates `.evrec/` (config, local secrets file, an example flow) |
| `evrec doctor` | Environment check with fixes |
| `evrec inspect <route>` | Screen summary for writing flows. `--user`, `--click "Text"`, `--within dialog`, `--full` |
| `evrec record <flow>...` | Records evidence. `--mode video\|screenshots\|both`, `--network`, `--viewport desktop,mobile\|1440x900`, `--theme light,dark`, `--app-locale en-US`, `--pace fast`, `--label before\|after`, `--gif`, `--dry-run`, `--quality high`, `--lang pt-BR` |
| `evrec before-after <flow> --files "a,b"` | Fix already in the code: records the after, swaps only the fix files back to git for the before, restores and verifies, compares |
| `evrec restore` | Undoes a pending before-after swap (normally automatic) |
| `evrec scan` | Opens every route with every user and reports problems. `--viewport`, `--theme`. Needs no flow and never clicks |
| `evrec compare <flow>` | Side-by-side video and per-step diff of the latest before/after pair |
| `evrec export <folder\|flow>` | Another version of a finished video: no info strip, `--speed 1.25` to `2`, `--cut-waits`, `--joined`. Nothing is recorded again |
| `evrec codegen <name>` | You click through the app once and get a draft flow |
| `evrec login` | Manual login for SSO, captcha or phone MFA; the session is saved outside the repo |
| `evrec knowledge [route]` | What is known about the project. `add "text" --route /x`, `remove <id>` |
| `evrec studio` | Local review page. `--open` launches the browser (off by default), `--port N`, `--stop` |
| `evrec agents` | Instructions for AI agents. `--write agents\|claude\|cursor\|all` |
| `evrec mcp` | MCP server on stdio |
| `evrec config set k=v` | Machine-wide settings: `output`, `locale`, `studioPort`, `browser` |
| `evrec help <command>` | All options of a command |

## Scenarios: size, theme, language, pace

```bash
evrec record checkout --viewport desktop,mobile --theme light,dark   # 4 recordings, one per combination
evrec record checkout --viewport 1440x900 --app-locale en-US         # any WxH; app shown in English
evrec scan --viewport desktop,tablet,mobile                          # every route at every size, no flow needed
```

Presets: `desktop` 1280x720, `laptop` 1366x768, `wide` 1920x1080, `tablet` 820x1180, `tablet-landscape`, `mobile` 390x844, `mobile-landscape`, `mobile-small` 360x640. Inside a flow, `resize('mobile')` changes the size while recording, and `responsive()` walks through sizes as steps, checking horizontal scroll and broken text at each. `--pace fast` shortens the human pauses when nobody will watch at normal speed.

## Before and after, when the fix is already in the code

```bash
evrec before-after orders --files "src/orders/save.ts"    # without --files it lists what differs from HEAD
evrec before-after orders --files "src/a.ts" --ref abc123  # fix already committed: the before comes from abc123
```

The command:
1. Records the after with the current code. If it does not pass, it stops without touching anything.
2. Copies the fix files to `~/.evrec/backups` and verifies the copy by SHA-256.
3. Writes the git version of those files and waits for the dev server to reload.
4. Records the before.
5. Restores the fixed files, verifies them by hash and builds the comparison.

The before must fail. If it passes too, the output says the evidence is invalid.

It never uses stash, checkout, reset, branch or commit, and never touches the git index. If the process dies, a watchdog restores the files, and if that fails too, the next `evrec` command does it. An edit made during the swap is saved apart. Migrations, symbolic links and paths outside the repo are refused. Backups are never deleted automatically. Do not start a copy of the project, do not use stash or checkout, and do not edit the listed files while it runs.

## Project layout

```
.evrec/
  config.mjs          base URL, users (aliases), access notes, routes, blur, detectors   (commit it)
  config.local.mjs    passwords and TOTP secrets, local accounts only                   (ignored)
  flows/*.flow.mjs    what to record                                                     (commit it)
  knowledge.json      notes, inspected screens, flow index; saves AI tokens next time    (your call)
  evidence/           recordings                                                         (ignored)
  .gitignore          created by init; the root .gitignore is never touched
```

The old `.claude/devtools-recorder.config.mjs` profile is still read, and its Portuguese field names are mapped.

## Flows

```js
/** @type {import('evidence-recorder').Flow} */
export default {
  title: 'Saving an order shows a confirmation',
  login: 'admin',
  network: true,
  async run({ page, step, click, type, check, net }) {
    await step('Open orders', () => page.goto('/orders'));
    await step('Save an order', async () => {
      await type(page.getByLabel('Customer'), 'ACME');
      await click(page.getByRole('button', { name: 'Save' }));
    });
    const r = await net.wait(/\/api\/orders$/, (x) => x.method === 'POST' && x.status !== null);
    await check('The API created the order', async () => r.status === 201);
  },
};
```

Full API and recipes (bug then fix, permissions, WebSocket, SSE): [templates/flow-api.md](templates/flow-api.md).

## What gets detected automatically

Every recording watches for problems that no `check` covers:
- HTTP 4xx and 5xx responses, failed requests and slow responses;
- uncaught exceptions and `console.error`;
- error toasts (sonner, MUI, Ant, Chakra, PrimeReact, Toastify, Bootstrap);
- raw translation keys and broken text (`undefined`, `NaN`, `[object Object]`, `Invalid Date`, `{{var}}`);
- broken images, horizontal overflow, and loading that never ends.

Each finding gets a timestamp, the step it happened in and a frame.

## Output

```
evidence/<flow>/<date>[-viewport][-label]/
  video.mp4  contact-sheet.png  key-moment.gif  screenshots/  findings/
  evidence.md  result.json  network.json  flow.mjs  failure.md (when it stopped)
```

`result.json` follows [schema/evidence.schema.json](schema/evidence.schema.json). The video carries the branch, the commit, the API version, the user and the time. Secrets are masked in network data and reports; to hide personal data on screen, use `blur: ['cpf', 'email', '.selector']`.

## Studio

`evrec studio` serves on `127.0.0.1` only. It never opens a browser unless you pass `--open`.

The port comes from `--port`, then `EVREC_STUDIO_PORT`, then `evrec config set studioPort=N`, then `4777`. If that port is taken, the next free one is used and reported. A running studio is reused, and it stops by itself after 4 h idle.

### Other versions of a video

The player hides the info strip and changes the speed at once, and remembers both choices. **Download video** generates a file with the options you pick:

- **Without the strip and faster** (1.25x to 2x): takes seconds. The image is copied, not compressed again, so there is no quality loss.
- **Shorten waits** and **before and after in one video**: re-encoded, about a minute. Waits are found by counting the pixels that changed, so small changes on screen are kept.

Files go to `exports/` inside the recording; the original video is never changed.

## AI agents

- **Any agent with a shell:** run `evrec agents --write agents`. This adds a short section to `AGENTS.md`, which Codex, Cursor, Copilot, Gemini CLI and others read.
- **Claude Code:** run `evrec agents --write claude`, which writes the `.claude/skills/evrec/SKILL.md` skill.
- **Cursor:** run `evrec agents --write cursor`, which writes the `.cursor/rules/evrec.mdc` rule.
- **MCP clients:** add a stdio server with command `evrec` and args `["mcp"]`. It exposes the tools `evrec_knowledge`, `evrec_config`, `evrec_inspect`, `evrec_write_flow`, `evrec_record`, `evrec_scan`, `evrec_compare`, `evrec_export`, `evrec_note` and `evrec_studio`.

```json
{ "mcpServers": { "evrec": { "command": "evrec", "args": ["mcp"] } } }
```

## CI

There are examples in [ci/](ci/) for GitLab and GitHub. They record on merge and pull requests and keep the evidence as a job artifact; nothing is posted anywhere. The `Dockerfile` builds an image with everything included.

## Safety

- **Flows act for real.** Keep them on local or test environments; outside localhost, config passwords are refused, so use `EVREC_EMAIL` and `EVREC_PASSWORD`.
- **Where secrets live:** sessions are stored in `~/.evrec/sessions` with restricted permissions. Evidence is never committed or published by the tool.
- **Bundled FFmpeg:** it comes through `ffmpeg-static` and is a GPL build. That is fine for internal use; review the license before redistributing.
