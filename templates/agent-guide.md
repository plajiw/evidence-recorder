Use `evrec` (evidence-recorder) to prove, debug or demonstrate behaviour of a web app with real browser evidence: video, screenshots, network panel and automatic findings. It runs headless in the background; the user's screen is never used.

**When:** reproduce a bug, prove a fix, demo a feature for a PR/MR, before/after, check permissions per user, look for visible defects. Not for a single screenshot or for writing automated tests.

**Workflow (cheapest path first):**
1. `evrec knowledge [route]` - what is already known (notes, screens, flows). Reuse an existing flow when one fits.
2. `evrec inspect <route> [--user u] [--click "Text"]` - only if the screen is unknown. Never invent selectors.
3. Write `.evrec/flows/<name>.flow.mjs` (API: `node_modules/evidence-recorder/templates/flow-api.md`, or `evrec help record`).
4. `evrec record <name> --dry-run` until it passes, then `evrec record <name>` (add `--network` for API/HTTP/WebSocket/SSE issues; `--mode both` for screenshots too; `--label before|after` + `evrec compare <name>` for fixes).
5. No flow yet and you want to find problems: `evrec scan [--users a,b] [--viewport desktop,mobile] [--theme light,dark]`.
6. Fix already in the code and no "before" recorded: run in the background (it takes minutes) `evrec before-after <name> --files "a,b"` (run without `--files` to list candidates; use only the fix files). To record the "before" of a ready fix, use this command. Do not start a copy of the project, do not use stash or checkout, and do not edit files while it runs.
7. The user wants another version of a finished video (no info strip, faster, one single before/after video): `evrec export <folder|flow> [--speed 1.5] [--cut-waits] [--joined]`. Never record again or edit the video by hand for that.

**Decide by the request, do not ask:** video by default; screenshots when asked for steps; `--network` for any bug or API change; `--lang` = the language the user writes in, for on-screen texts and the report; `--viewport` (desktop, laptop, wide, tablet, mobile or 1440x900) and `--theme light|dark` when the request names a device, size or theme; comma lists record every combination; `--pace fast` when nobody will watch the video at normal speed; `--app-locale en-US` to check the app in another language. Layout or responsiveness in question: call `responsive()` inside the flow instead of recording one video per size.

**Read the output, not the files:** the command prints a few lines (status, failed checks, findings, folder). On failure it already lists the elements on screen: fix the selector from that list instead of inspecting again. Exit code: 0 passed, 1 failed or incomplete, 2 usage error.

**Rules:**
- End every flow with `check(...)` that would fail if the feature were broken; every on-screen claim in `highlight` has `when`.
- A failure caused by the app is a finding: report it, do not work around it. Do not mock responses or alter the page.
- Before delivering, open `contact-sheet.png` (or the screenshots) and confirm it shows what was asked and no sensitive data.
- Flows act for real (create, edit, delete). Outside localhost, ask before any write.
- Save what you learn about access or quirks: `evrec knowledge add "text" [--route /x]`.
- Do not commit evidence, publish it to Issues/PRs, or edit `.gitignore` unless asked.

**Reply with:** one line on what was proven and the status, then paths, duration/size, findings, and the Markdown from `evidence.md` adapted to the reader.
