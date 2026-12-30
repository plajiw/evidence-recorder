// Types for flows and config: `/** @type {import('evidence-recorder').Flow} */` gives autocomplete without TypeScript.
import type { BrowserContext, Locator, Page } from 'playwright-core';

export type Viewport = 'desktop' | 'laptop' | 'wide' | 'tablet' | 'tablet-landscape' | 'mobile' | 'mobile-landscape' | 'mobile-small' | `${number}x${number}`;

export interface Credential { email: string; password: string; totp?: string }

export interface NetworkItem {
  n: number; t: number; url: string; method: string; type: string; status: number | null; ms: number | null; size: number;
  payload: string; response: string; failure?: string; open?: boolean;
  messages: { t: number; direction: 'in' | 'out'; event?: string; data: string }[];
}

export interface FlowApi {
  page: Page; context: BrowserContext; baseURL: string; label: 'before' | 'after' | null; dryRun: boolean; viewport: string; theme: 'light' | 'dark' | null;
  step(title: string, fn?: () => unknown | Promise<unknown>, options?: { pause?: number }): Promise<void>;
  click(target: Locator): Promise<void>;
  type(target: Locator, text: string): Promise<void>;
  /** Proof: a locator that must become visible, or a function returning exactly true or false. */
  check(description: string, proof: Locator | (() => boolean | Promise<boolean>)): Promise<boolean>;
  chapter(text: string, options?: { detail?: string; ms?: number }): Promise<void>;
  caption(text?: string | null): Promise<void>;
  /** `when` must return true, otherwise the run stops instead of showing a false claim. */
  highlight(target: Locator, text: string, options?: { when?: () => boolean | Promise<boolean>; tone?: 'info' | 'error' | 'ok'; ms?: number; zoom?: boolean }): Promise<void>;
  problem(text: string): Promise<void>;
  screenshot(label: string, options?: { fullPage?: boolean; target?: Locator }): Promise<void> | undefined;
  speedUp<T>(fn: () => Promise<T>, options?: { after?: number; factor?: number }): Promise<T>;
  throttle(kind?: 'normal' | 'slow' | 'offline'): Promise<void>;
  pause(ms: number): Promise<void>;
  /** Changes the size mid-recording (preset or 'WxH'); touch and user agent stay as at the start. */
  resize(viewport: Viewport): Promise<{ name: string; width: number; height: number; mobile: boolean }>;
  /** One step per size: resizes, checks layout (horizontal scroll, broken text), captures; returns to the start size. */
  responsive(sizes?: Viewport[], fn?: (v: { name: string; width: number; height: number }) => unknown): Promise<{ size: string; width: number; height: number; overflow: boolean; broken: number; extra?: unknown }[]>;
  net: {
    wait(re: RegExp, cond?: (r: NetworkItem) => boolean, options?: { timeout?: number; since?: number }): Promise<NetworkItem>;
    focus(re: RegExp): Promise<void>;
    all(): NetworkItem[];
  };
  shortcuts: Record<string, (...args: any[]) => Promise<unknown>>;
}

export interface Flow {
  title: string;
  /** User alias from the config, explicit credentials, or false for no login. */
  login?: string | false | Credential;
  app?: string;
  baseURL?: string;
  mode?: 'video' | 'screenshots' | 'both';
  network?: boolean | { filter: RegExp };
  viewport?: Viewport;
  theme?: 'light' | 'dark';
  /** Language of the recorded app (browser locale + Accept-Language), e.g. 'en-US'. */
  appLocale?: string;
  /** Human pauses between actions. */
  pace?: 'fast' | 'normal' | 'slow';
  gif?: boolean;
  /** Personal data kinds (cpf, cnpj, email, phone, card) or CSS selectors to blur. */
  blur?: string[];
  detectors?: false | DetectorConfig;
  setup?(api: FlowApi): Promise<void>;
  run(api: FlowApi): Promise<void>;
  cleanup?(api: FlowApi): Promise<void>;
}

export interface DetectorConfig { slowMs?: number; loadingS?: number; errorSelectors?: string; loadingSelectors?: string; ignore?: RegExp[]; unlabeled?: boolean }

export interface AppConfig {
  baseURL?: string;
  users?: Record<string, Credential>;
  defaultUser?: string;
  /** Free text for humans and agents: what must be running, access quirks. Never executed. */
  notes?: string;
  loginUrl?: string;
  /** Replaces the generic login for non-standard screens. */
  login?(page: Page, cred: Credential, helpers: { totp(secret: string): string }): Promise<void>;
  afterLogin?(page: Page, info: { user: string | null; base: string }): Promise<void>;
  /** Use the session saved by `evrec login` (SSO, captcha, phone MFA). */
  manualSession?: boolean;
  cacheLogin?: boolean;
  ignoreNetwork?: RegExp;
  context?: Record<string, unknown>;
  routes?: string[];
  blur?: string[];
  shortcuts?: Record<string, (api: FlowApi, ...args: any[]) => Promise<unknown>>;
  versionUrl?: string;
  detectors?: false | DetectorConfig;
  browser?: string;
  quality?: 'standard' | 'high';
  locale?: 'en' | 'pt-BR';
}

export interface Config extends AppConfig { defaultApp?: string; apps?: Record<string, AppConfig> }

export interface Finding { type: string; severity: 'error' | 'warning'; text: string; t: number; step: string | null; image?: string }

export interface Evidence {
  schema: 'evrec/evidence@1'; kind: 'flow'; status: 'passed' | 'failed' | 'incomplete';
  title: string; label: string | null; viewport: string; user: string | null; baseURL: string; date: string; lang: string;
  version: { branch?: string; commit?: string; dirty?: boolean; api?: string | null; short: string };
  failure: { step: string; reason: string } | null; dir: string;
  video: { file: string; mb: number; duration: number; resolution: string; appHeight?: number; fps: number } | null; gif: string | null; contactSheet: string | null;
  prints: { file: string; label: string; t: number }[]; steps: { n: number; title: string; t: number; ok: boolean }[];
  notes: { kind: string; text: string; tone?: string; t: number }[]; checks: { description: string; ok: boolean; reason: string | null; t: number }[];
  problems: { text: string; t: number }[]; findings: Finding[]; warnings: string[]; requests: number; consoleErrors: number;
}

export function record(flowFile: string, options?: Record<string, unknown>): Promise<{ result: Evidence; text: string }>;
export function resolveFlow(ref: string, root?: string): string;
export function inspect(route: string, options?: Record<string, unknown>): Promise<{ text: string; elements: string[]; api: string[]; defects: string[]; url: string; screenshot: string }>;
export function scan(options?: Record<string, unknown>): Promise<{ result: object; text: string }>;
export function compare(before: string, after?: string, options?: { root?: string }): Promise<{ result: object; text: string }>;
