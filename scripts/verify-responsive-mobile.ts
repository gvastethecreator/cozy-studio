import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';

const DEFAULT_URL = 'http://localhost:3000';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_OUTPUT_DIR = 'output/playwright/responsive-mobile';

type ViewportName = 'ultrawide' | 'qhd' | 'full-hd' | 'laptop' | 'tablet-landscape';

interface ResponsiveScenario {
  name: string;
  hash: string;
  expectedRoute?: string;
  closeQueue?: boolean;
  openQueue?: boolean;
  openByLabel?: string;
  requiresComposer?: boolean;
  requiredSelectors: string[];
  requiredText?: string[];
  checkPopups?: boolean;
}

interface ResponsiveViewport {
  name: ViewportName;
  width: number;
  height: number;
}

interface ResponsiveObservation {
  scenario: string;
  viewport: ViewportName;
  hash: string;
  screenshot: string;
  activeRoute: string | null;
  scrollWidth: number;
  innerWidth: number;
  hasHorizontalOverflow: boolean;
  promptVisible: boolean;
  generateVisible: boolean;
  layout: LayoutAudit;
  violations: string[];
}

interface LayoutAudit {
  clippedWithoutTooltip: string[];
  pastRightEdge: string[];
  popupWidthMismatch: string[];
}

// Supported sizes: ultrawide down to tablet landscape (1024 wide is the smallest).
const VIEWPORTS: ResponsiveViewport[] = [
  { name: 'ultrawide', width: 3440, height: 1080 },
  { name: 'qhd', width: 2560, height: 1440 },
  { name: 'full-hd', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
];

// A select popup may be wider than its trigger for long options, but not by more than this.
const POPUP_EXTRA_WIDTH_PX = 48;

const SCENARIOS: ResponsiveScenario[] = [
  {
    name: 'studio',
    hash: '#studio',
    expectedRoute: 'studio',
    closeQueue: true,
    requiredSelectors: [],
  },
  {
    name: 'recipes',
    hash: '#recipes',
    expectedRoute: 'recipes-list',
    closeQueue: true,
    requiresComposer: true,
    requiredSelectors: ['[data-compact-style-selector]'],
    checkPopups: true,
  },
  {
    name: 'styles',
    hash: '#styles',
    expectedRoute: 'styles',
    closeQueue: true,
    requiredSelectors: [],
  },
  {
    name: 'style-recipe',
    hash: '#recipe-styles',
    expectedRoute: 'recipe-styles',
    closeQueue: true,
    requiresComposer: true,
    requiredSelectors: [],
  },
  {
    name: 'jobs',
    hash: '#jobs',
    expectedRoute: 'jobs',
    closeQueue: true,
    requiredSelectors: [],
  },
  {
    name: 'comfy',
    hash: '#comfy',
    expectedRoute: 'comfy',
    closeQueue: true,
    requiredSelectors: ['[data-comfy-view]'],
  },
  {
    name: 'queue-open',
    hash: '#studio',
    expectedRoute: 'studio',
    openQueue: true,
    requiredSelectors: ['[data-jobs-open] .jobs-rail-panel', '[aria-label="Close activity"]'],
    requiredText: ['Activity', 'Open Jobs'],
    checkPopups: true,
  },
  {
    name: 'settings',
    hash: '#studio',
    closeQueue: true,
    openByLabel: 'Open Studio Settings',
    requiredSelectors: ['[role="dialog"]'],
    requiredText: ['Studio Settings'],
    checkPopups: true,
  },
];

function argValue(name: string) {
  return process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.split('=')
    .slice(1)
    .join('=');
}

function numberArgValue(name: string) {
  const value = argValue(name);
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function usage() {
  return [
    'Usage:',
    '  bun run ui:responsive -- [--url=http://localhost:3000] [--output=output/playwright/responsive-mobile] [--timeout=30000] [--headed] [--verify] [--json]',
    '',
    'Checks the shell, create, styles, jobs, ComfyUI, queue, and settings from 3440x1080 down to 1024x768 for',
    'horizontal overflow, blocked primary controls, clipped text without a tooltip, content past the right',
    'edge, and select popups wider than their trigger.',
  ].join('\n');
}

function normalizeBaseUrl(url: string) {
  return url.replace(/\/$/, '');
}

function toFriendlyBrowserError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/Executable doesn't exist|Please run the following command/i.test(message)) {
    return `${message}\n[ui:responsive] Chromium for Playwright is missing. Run bunx playwright install chromium and try again.`;
  }
  if (/ERR_CONNECTION_REFUSED|net::ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(message)) {
    return `${message}\n[ui:responsive] UI is not reachable. Start it first, for example bun run dev:ui, or pass --url=<reachable URL>.`;
  }
  return message;
}

async function clickIfPresent(page: Page, selector: string) {
  return clickFirstVisible(page.locator(selector), 2_000);
}

async function isVisible(locator: Locator, timeout = 1_000) {
  await locator.waitFor({ state: 'visible', timeout });
  return true;
}

async function clickFirstVisible(locator: Locator, timeoutMs: number) {
  const count = await locator.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = locator.nth(index);
    if (await isVisible(candidate).catch(() => false)) {
      await candidate.click({ timeout: timeoutMs });
      return true;
    }
  }
  return false;
}

async function clickByLabelOrMobileCommand(page: Page, label: string, timeoutMs: number) {
  const direct = page.locator(`[aria-label=${JSON.stringify(label)}]:visible`);
  if (await clickFirstVisible(direct, timeoutMs)) {
    return;
  }

  const mobileCommands = page.locator('[aria-label="Open mobile commands"]:visible');
  if (await clickFirstVisible(mobileCommands, timeoutMs)) {
    const openedTarget = page.locator(`[aria-label=${JSON.stringify(label)}]:visible`);
    await openedTarget.first().waitFor({ state: 'visible', timeout: timeoutMs });
    await openedTarget.first().click({ timeout: timeoutMs });
    return;
  }

  throw new Error(`Could not find a visible command labeled ${JSON.stringify(label)}.`);
}

async function prepareScenario(page: Page, scenario: ResponsiveScenario, timeoutMs: number) {
  await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs });
  await page
    .locator('[data-active-route], [data-route-key], [data-comfy-view]')
    .first()
    .waitFor({ timeout: timeoutMs })
    .catch(() => {});
  await page.waitForTimeout(1_200);

  if (scenario.closeQueue) {
    await clickIfPresent(page, '[data-jobs-trigger][aria-pressed="true"]');
    await page.waitForTimeout(150);
  }

  if (scenario.openQueue) {
    if (!(await page.locator('.jobs-rail-panel').isVisible())) {
      const opened = await clickIfPresent(page, '[data-jobs-trigger]');
      if (!opened) throw new Error('Could not find a visible jobs command.');
    }
    await page.waitForTimeout(700);
  }

  if (scenario.openByLabel) {
    await clickByLabelOrMobileCommand(page, scenario.openByLabel, timeoutMs);
    await page
      .getByText('Loading settings')
      .waitFor({ state: 'hidden', timeout: timeoutMs })
      .catch(() => {});
    await page.waitForTimeout(800);
  }

  for (const selector of scenario.requiredSelectors) {
    await page
      .locator(`${selector}:visible`)
      .first()
      .waitFor({ timeout: timeoutMs })
      .catch(() => {});
  }

  for (const text of scenario.requiredText ?? []) {
    await page
      .getByText(text, { exact: false })
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: timeoutMs })
      .catch(() => {});
  }
}

async function auditLayout(page: Page): Promise<Omit<LayoutAudit, 'popupWidthMismatch'>> {
  return page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const clippedWithoutTooltip = new Set<string>();
    const pastRightEdge = new Set<string>();
    // No named helpers in here: tsx wraps them in a __name() call the page does not have.
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      if (element.offsetParent === null || element.closest('[inert], [aria-hidden="true"]'))
        continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4 || rect.bottom < 0 || rect.top > viewportHeight)
        continue;
      const style = getComputedStyle(element);
      const label = `${element.tagName.toLowerCase()} "${(
        element.getAttribute('aria-label') ||
        element.textContent ||
        ''
      )
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 40)}"`;
      const ownText = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 1,
      );
      if (
        ownText &&
        element.scrollWidth > element.clientWidth + 1 &&
        !['visible', 'auto', 'scroll'].includes(style.overflowX) &&
        !element.closest('[title]:not([title=""]), [data-tooltip], [aria-describedby]')
      ) {
        clippedWithoutTooltip.add(`${label} ${element.clientWidth}/${element.scrollWidth}px`);
      }
      if (rect.right <= viewportWidth + 1 || rect.left >= viewportWidth) continue;
      if (style.position === 'fixed') continue;
      // Content inside a scroller or a clipping box that ends on screen is not past the edge.
      let clippedByAncestor = false;
      for (
        let node = element.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        if (getComputedStyle(node).overflowX === 'visible') continue;
        if (node.getBoundingClientRect().right <= viewportWidth + 1) {
          clippedByAncestor = true;
          break;
        }
      }
      if (!clippedByAncestor) pastRightEdge.add(`${label} right=${Math.round(rect.right)}`);
    }
    return {
      clippedWithoutTooltip: [...clippedWithoutTooltip].slice(0, 20),
      pastRightEdge: [...pastRightEdge].slice(0, 20),
    };
  });
}

async function auditPopupWidths(page: Page) {
  const mismatches: string[] = [];
  const scope =
    (await page.locator('[role="dialog"]:visible').count()) > 0
      ? page.locator('[role="dialog"]:visible').last()
      : page;
  const triggers = scope.locator('[role="combobox"]:visible');
  const count = await triggers.count();
  for (let index = 0; index < count; index += 1) {
    const trigger = triggers.nth(index);
    if (!(await trigger.isEnabled().catch(() => false))) continue;
    await trigger.scrollIntoViewIfNeeded().catch(() => {});
    await trigger.click({ timeout: 2_000 }).catch(() => {});
    await page.waitForTimeout(250);
    const result = await trigger.evaluate((element) => {
      if (element.getAttribute('aria-expanded') !== 'true') return null;
      const popupId = element.getAttribute('aria-controls');
      const popup = popupId
        ? document.getElementById(popupId)
        : document.querySelector<HTMLElement>(
            '[role="listbox"]:popover-open, [data-slot="select-content"]:popover-open',
          );
      if (!popup) return null;
      return {
        label: element.getAttribute('aria-label') || element.textContent?.trim().slice(0, 40) || '',
        trigger: Math.round(element.getBoundingClientRect().width),
        popup: Math.round(popup.getBoundingClientRect().width),
      };
    });
    if (result) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      if (result.popup > result.trigger + POPUP_EXTRA_WIDTH_PX) {
        mismatches.push(`"${result.label}" trigger=${result.trigger}px popup=${result.popup}px`);
      }
    }
  }
  return mismatches;
}

async function observeScenario(
  page: Page,
  scenario: ResponsiveScenario,
  viewport: ResponsiveViewport,
  screenshot: string,
) {
  const state = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const activeRoute =
      document.querySelector('[data-active-route]')?.getAttribute('data-active-route') ??
      document.querySelector('[data-route-key]')?.getAttribute('data-route-key') ??
      (document.querySelector('[data-comfy-view]') ? 'comfy' : null);
    const scrollWidth = Math.max(doc.scrollWidth, body.scrollWidth);

    return {
      activeRoute,
      scrollWidth,
      innerWidth: window.innerWidth,
      hasHorizontalOverflow: scrollWidth > window.innerWidth + 2,
    };
  });
  const layout: LayoutAudit = {
    ...(await auditLayout(page)),
    popupWidthMismatch: scenario.checkPopups ? await auditPopupWidths(page) : [],
  };

  let promptVisible = await page
    .locator('[aria-label="Prompt input"]')
    .first()
    .isVisible()
    .catch(() => false);
  let generateVisible = await page
    .getByRole('button', { name: /generate/i })
    .first()
    .isVisible()
    .catch(() => false);

  if (scenario.requiresComposer && (!promptVisible || !generateVisible)) {
    const promptTab = page.locator('[data-pane="prompt"]:visible').first();
    if (await promptTab.isVisible().catch(() => false)) {
      await promptTab.click({ timeout: 2_000 }).catch(() => {});
      await page.waitForTimeout(250);
      promptVisible = await page
        .locator('[aria-label="Prompt input"]')
        .first()
        .isVisible()
        .catch(() => false);
      generateVisible = await page
        .getByRole('button', { name: /generate/i })
        .first()
        .isVisible()
        .catch(() => false);
    }
  }

  const violations: string[] = [];
  for (const item of layout.clippedWithoutTooltip) {
    violations.push(`clipped text without a tooltip: ${item}`);
  }
  for (const item of layout.pastRightEdge) violations.push(`past the right edge: ${item}`);
  for (const item of layout.popupWidthMismatch) violations.push(`popup width: ${item}`);
  if (scenario.expectedRoute && state.activeRoute !== scenario.expectedRoute) {
    violations.push(`expected route ${scenario.expectedRoute}, got ${state.activeRoute ?? 'none'}`);
  }
  if (state.hasHorizontalOverflow) {
    violations.push(
      `horizontal overflow: scrollWidth=${state.scrollWidth} viewport=${state.innerWidth}`,
    );
  }

  for (const selector of scenario.requiredSelectors) {
    if ((await page.locator(`${selector}:visible`).count()) === 0) {
      violations.push(`missing selector: ${selector}`);
    }
  }

  for (const text of scenario.requiredText ?? []) {
    if ((await page.getByText(text, { exact: false }).filter({ visible: true }).count()) === 0) {
      violations.push(`missing text: ${text}`);
    }
  }

  if (scenario.requiresComposer && !promptVisible) {
    violations.push('prompt input not visible');
  }
  if (scenario.requiresComposer && !generateVisible) {
    violations.push('generate button not visible');
  }

  return {
    scenario: scenario.name,
    viewport: viewport.name,
    hash: scenario.hash,
    screenshot,
    ...state,
    promptVisible,
    generateVisible,
    layout,
    violations,
  } satisfies ResponsiveObservation;
}

async function runResponsiveGate({
  url,
  outputDir,
  timeoutMs,
  headed,
}: {
  url: string;
  outputDir: string;
  timeoutMs: number;
  headed: boolean;
}) {
  const browser: Browser = await chromium.launch({ headless: !headed });
  const baseUrl = normalizeBaseUrl(url);
  const observations: ResponsiveObservation[] = [];

  try {
    for (const viewport of VIEWPORTS) {
      for (const scenario of SCENARIOS) {
        const page = await browser.newPage({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
        });
        await page.addInitScript(() => {
          localStorage.setItem('studio-onboarding-complete', 'true');
        });
        await page.goto(`${baseUrl}/${scenario.hash}`, {
          waitUntil: 'domcontentloaded',
          timeout: timeoutMs,
        });
        await prepareScenario(page, scenario, timeoutMs);
        const screenshot = `${outputDir}/${viewport.name}-${scenario.name}.png`;
        await page.screenshot({ path: screenshot, fullPage: false });
        observations.push(await observeScenario(page, scenario, viewport, screenshot));
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  return observations;
}

if (import.meta.main) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(usage());
  } else {
    const verify = process.argv.includes('--verify');
    const asJson = process.argv.includes('--json');
    const outputDir = argValue('output') ?? DEFAULT_OUTPUT_DIR;
    mkdirSync(outputDir, { recursive: true });

    try {
      const observations = await runResponsiveGate({
        url: argValue('url') ?? DEFAULT_URL,
        outputDir,
        timeoutMs: numberArgValue('timeout') ?? DEFAULT_TIMEOUT_MS,
        headed: process.argv.includes('--headed'),
      });
      const violations = observations.flatMap((observation) =>
        observation.violations.map(
          (violation) => `${observation.viewport}/${observation.scenario}: ${violation}`,
        ),
      );

      if (asJson) {
        console.log(JSON.stringify({ observations, violations }, null, 2));
      } else {
        console.log(
          `[ui:responsive] screenshots=${outputDir} scenarios=${observations.length} violations=${violations.length}`,
        );
        for (const observation of observations) {
          console.log(
            `[ui:responsive] ${observation.viewport}/${observation.scenario} route=${observation.activeRoute} overflow=${observation.hasHorizontalOverflow ? 'yes' : 'no'} prompt=${observation.promptVisible ? 'yes' : 'no'} generate=${observation.generateVisible ? 'yes' : 'no'} violations=${observation.violations.length}`,
          );
        }
      }

      if (violations.length > 0) {
        for (const violation of violations) console.error(`- ${violation}`);
        if (verify) process.exitCode = 1;
      } else if (verify && !asJson) {
        console.log('[ui:responsive] ok');
      }
    } catch (error) {
      console.error(`[ui:responsive] ${toFriendlyBrowserError(error)}`);
      console.error(usage());
      process.exitCode = 1;
    }
  }
}
