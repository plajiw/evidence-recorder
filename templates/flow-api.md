# Flow API

A flow is an ES module in `.evrec/flows/<name>.flow.mjs`. Everything is optional except `title` and `run`.

```js
/** @type {import('evidence-recorder').Flow} */
export default {
  title: 'Saving an order shows a confirmation',
  login: 'admin',            // user alias from config | false (no login) | { email, password, totp }
  network: true,             // or { filter: /\/api\/orders/ }
  // mode: 'video' | 'screenshots' | 'both', viewport: 'mobile' | '1440x900', theme: 'dark', appLocale: 'en-US', pace: 'fast', gif: true,
  // blur: ['cpf', 'email', '.secret-field'], detectors: { ignore: [/known noise/] } | false,
  async setup({ page }) { /* runs after login, before recording: go near the point, create data */ },
  async run({ page, step, click, type, check, chapter, caption, highlight, problem, net }) {
    await step('Open orders', async () => {
      await page.goto('/orders');
      await page.getByRole('heading', { name: 'Orders' }).waitFor();
    });
    await step('Save a new order', async () => {
      await type(page.getByLabel('Customer'), 'ACME');
      await click(page.getByRole('button', { name: 'Save' }));
    });
    const r = await net.wait(/\/api\/orders$/, (x) => x.method === 'POST' && x.status !== null);
    if (r.status >= 500) await problem(`API answered ${r.status} on save`);
    await check('The API created the order (201)', async () => r.status === 201);
    await check('The confirmation is visible', page.getByText('Order saved'));
  },
  async cleanup({ page }) { /* remove test data; failures become warnings */ },
};
```

## Functions

| Function | Does |
|---|---|
| `step(title, fn, { pause })` | Titled step on the strip; with screenshots, captures its end |
| `click(locator)`, `type(locator, text)` | Human-paced actions with a visible cursor |
| `check(description, proof)` | The proof. `proof` = locator that must become visible, or function returning **true/false** (anything else is an error) |
| `chapter(text, { detail })` | Full-screen card opening a phase (1 to 4 per video) |
| `caption(text)` | Bottom caption until replaced; `caption()` removes it |
| `highlight(locator, text, { when, tone, zoom })` | Frames an element with a label. `when` must return true or the run stops instead of lying. `tone`: info, error, ok |
| `problem(text)` | Marks the reproduced bug and holds 3 s |
| `screenshot(label, { fullPage, target })` | Extra screenshot (modes screenshots/both) |
| `speedUp(fn, { after, factor })` | Long wait shown faster, labeled on screen |
| `throttle('slow' \| 'offline' \| 'normal')` | Real network made worse, labeled on screen |
| `resize('mobile' \| '1440x900')` | Changes the size mid-recording; the video and the strip follow. Touch and user agent stay as at the start |
| `responsive(sizes, fn)` | One step per size (default desktop, tablet, mobile): resizes, checks horizontal scroll and broken text, captures, returns to the start size. Returns `[{ size, overflow, broken, extra }]` |
| `net.wait(regex, cond, { timeout, since })` | Waits for a real request of the current step (or an open stream). Returns `{ url, method, status, ms, payload, response, messages }` |
| `net.focus(regex)`, `net.all()` | Pin the request shown in the panel; everything captured |
| `shortcuts.<name>(...)` | Project helpers defined in the config |
| `page`, `context`, `label`, `dryRun` | Playwright page and context; current label; dry-run flag |

## Recipes

- **Bug then fix:** same flow; the check describes the correct behaviour. Record `--label before` (status failed is expected), fix, record `--label after`, then `evrec compare <name>`. Texts that differ per side: branch on `label`.
- **Permissions:** one flow per user (`login: 'viewer'`); prove both sides: the button is hidden **and** the API refuses.
- **API without UI:** call it from a same-origin page: `page.evaluate(() => fetch('/api/x').then((r) => r.status))`. `page.request` bypasses the browser and is not captured.
- **WebSocket:** `net.wait(/\/ws/, (r) => r.messages.some((m) => m.direction === 'in' && m.data.includes('updated')))`.
- **SSE / streaming:** `net.wait(/\/events/, (x) => x.messages.length >= 3, { timeout: 30000 })`.
- **Responsiveness:** `const r = await responsive(['desktop', 'tablet', 'mobile']); await check('No size scrolls horizontally', async () => r.every((s) => !s.overflow));`
- **Many scenarios, one flow:** `evrec record x --viewport desktop,mobile --theme light,dark` records each combination; `evrec scan --viewport desktop,mobile` does it without a flow.
- **Missing element:** highlight where it should be (the form, the row, the dialog), with `when` checking it is absent after the screen loaded.

## Limits

Viewports: desktop 1280x720, laptop 1366x768, wide 1920x1080, tablet 820x1180, tablet-landscape 1180x820, mobile 390x844, mobile-landscape 844x390, mobile-small 360x640, or any WxH.

Only the main tab is recorded. Native dialogs (alert, file picker) are not shown; use `setInputFiles` for uploads. Responses over 6000 characters are truncated. Secrets are masked in network data and reports, not on screen: use `blur`.
