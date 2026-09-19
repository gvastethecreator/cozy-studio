import { chromium, type Page } from 'playwright';

import { projectStyleSearchResultsFromManifestCatalog } from '../components/recipes/styleSearchProjection';
import {
  createStylesBrowserGateExpectation,
  evaluateStylesBrowserGate,
  findMatchingStyleCatalogResources,
  type StylesBrowserGateDomState,
  type StylesBrowserGateObservation,
} from '../lib/stylesBrowserGate';
import { createStyleRenderBudgetReport } from './report-style-render-budget';
import { loadStyleManifestGraph } from './style-manifest-files';

const DEFAULT_URL = 'http://localhost:17222/#recipe-styles';
const DEFAULT_PACK_ID = 'fixture_pack';
const DEFAULT_COLLECTION_ID = 'analog_film_process';
const DEFAULT_CATALOG_QUERY = 'boudoir';
const STYLE_RECIPE_HASH_PREFIX = '#recipe-styles';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_VIEWPORT = {
  width: 1600,
  height: 1200,
};

interface BrowserLogEntry {
  observedAt: number;
  text: string;
}

export interface VerifyStylesBrowserGateOptions {
  url?: string;
  packId?: string;
  collectionId?: string;
  catalogQuery?: string;
  timeoutMs?: number;
  headed?: boolean;
  fixture?: boolean;
}

export interface VerifyStylesBrowserGateReport {
  url: string;
  packId: string;
  expectation: ReturnType<typeof createStylesBrowserGateExpectation>;
  observation: StylesBrowserGateObservation;
  sortDropdown: {
    optionCount: number;
    selectedOptionCount: number;
    nativeSelectCount: number;
  };
  fadeImageCount: number;
  violations: string[];
}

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
    '  bun run styles:browser -- [--url=http://localhost:17222/#recipe-styles] [--pack=fixture_pack] [--collection=analog_film_process] [--query=boudoir] [--timeout=30000] [--headed] [--fixture] [--verify] [--json]',
    '  bun run scripts/verify-styles-browser-gate.ts --measure --url=http://127.0.0.1:17228/#recipe-styles/fixture_pack [--comparison-url=http://127.0.0.1:17229/#recipe-styles/fixture_pack] [--output=.scratch/workflow-performance/styles/comparison.json]',
    '  bun run scripts/verify-styles-browser-gate.ts --workflow --url=http://127.0.0.1:17229/#recipe-styles/user_styles [--output=.scratch/workflow-performance/styles/editing.json]',
    '  bun run scripts/verify-styles-browser-gate.ts --jobs-workflow --url=http://127.0.0.1:17229/ [--output=.scratch/workflow-performance/jobs.json]',
    '',
    'Notes:',
    '  - --fixture uses Chrome at 1440x1000 with fail-closed local API fixtures for the parity gate. Workflow modes use that same browser and viewport.',
    '  - Measurement requires production previews. It uses fixed API fixtures, five fresh-context entries and twenty warm samples after three warmups. Paired mode alternates variant order. No real provider calls are made.',
    '  - Start the UI first (for example `bun run dev:ui`) and keep this gate optional until it is stable enough for wider release use.',
    '  - The script verifies collection navigation, pack DOM budgets with all categories visible, confirms the Style Catalog surface is demand-mounted, checks the catalog query result count, and fails on fresh console warnings/errors.',
  ].join('\n');
}

async function collectStyleBrowserDomState(page: Page): Promise<StylesBrowserGateDomState> {
  return page.evaluate(() => {
    const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-style-group]'));
    const eagerGroups = groups.filter((group) =>
      group.querySelector('[data-style-group-grid]'),
    ).length;
    const hiddenButton = document.querySelector<HTMLElement>('[data-style-show-all-categories]');

    return {
      groups: groups.length,
      eagerGroups,
      placeholderGroups: groups.length - eagerGroups,
      placeholderCards: document.querySelectorAll('[data-style-grid-placeholder-card]').length,
      renderedCards: document.querySelectorAll('[data-style-preset-card]').length,
      plannedCards: groups.reduce(
        (total, group) =>
          total + Number(group.getAttribute('data-style-group-planned-cards') ?? '0'),
        0,
      ),
      hiddenGroups: Number(hiddenButton?.getAttribute('data-style-hidden-groups') ?? '0'),
      hiddenPresets: Number(hiddenButton?.getAttribute('data-style-hidden-presets') ?? '0'),
    } satisfies StylesBrowserGateDomState;
  });
}

async function getResourceNames(page: Page) {
  return page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name));
}

function filterLogs(entries: BrowserLogEntry[], captureStart: number) {
  return entries.reduce<string[]>((acc, entry) => {
    if (entry.observedAt >= captureStart) acc.push(entry.text);
    return acc;
  }, []);
}

function toFriendlyBrowserError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/Executable doesn't exist|Please run the following command/i.test(message)) {
    return `${message}\n[styles:browser] Chromium for Playwright is missing. Run bunx playwright install chromium and try again.`;
  }
  if (/ERR_CONNECTION_REFUSED|net::ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(message)) {
    return `${message}\n[styles:browser] The Styles page is not reachable. Start the UI first (for example bun run dev:ui) or pass --url=<reachable URL>.`;
  }
  return message;
}

async function clickViaDom(page: Page, selector: string, timeoutMs: number) {
  await page.waitForSelector(selector, { timeout: timeoutMs });
  await page.locator(selector).click();
}

export async function verifyStylesBrowserGate({
  url = DEFAULT_URL,
  packId = DEFAULT_PACK_ID,
  collectionId = DEFAULT_COLLECTION_ID,
  catalogQuery = DEFAULT_CATALOG_QUERY,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  headed = false,
  fixture = false,
}: VerifyStylesBrowserGateOptions = {}): Promise<VerifyStylesBrowserGateReport> {
  const [renderReport, manifestGraph] = await Promise.all([
    createStyleRenderBudgetReport(),
    loadStyleManifestGraph(),
  ]);
  const packBudget = renderReport.packs.find((pack) => pack.packId === packId);

  if (!packBudget) {
    throw new Error(`Missing render budget for pack ${packId}`);
  }

  const catalogResultCount = projectStyleSearchResultsFromManifestCatalog({
    catalog: manifestGraph.catalog,
    filters: {
      query: catalogQuery,
      limit: 80,
    },
  }).length;
  const expectation = createStylesBrowserGateExpectation({
    packBudget,
    catalogQuery,
    catalogResultCount,
  });

  const consoleErrors: BrowserLogEntry[] = [];
  const consoleWarnings: BrowserLogEntry[] = [];
  const pageErrors: BrowserLogEntry[] = [];

  const browser = await chromium.launch({
    headless: !headed,
    ...(fixture ? { channel: 'chrome' } : {}),
  });

  try {
    const context = await browser.newContext({
      viewport: fixture ? { width: 1440, height: 1000 } : DEFAULT_VIEWPORT,
    });
    const unmatched = new Set<string>();
    if (fixture) {
      const { installStyleBrowserFixture } = await import('./measure-style-workflow');
      await installStyleBrowserFixture(context, unmatched);
    }
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.localStorage.setItem('studio-onboarding-complete', 'true');
    });

    page.on('console', (message) => {
      const entry = {
        observedAt: Date.now(),
        text: message.text(),
      } satisfies BrowserLogEntry;
      if (message.type() === 'error') consoleErrors.push(entry);
      if (message.type() === 'warning') consoleWarnings.push(entry);
    });
    page.on('pageerror', (error) => {
      pageErrors.push({
        observedAt: Date.now(),
        text: error.message,
      });
    });

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForSelector('[data-compact-style-selector]', { timeout: timeoutMs });
    await clickViaDom(page, '[data-open-style-catalog]', timeoutMs);
    await page.waitForSelector('[data-style-browser-root]', { timeout: timeoutMs });

    const captureStart = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForSelector('[data-compact-style-selector]', { timeout: timeoutMs });
    await clickViaDom(page, '[data-open-style-catalog]', timeoutMs);
    await page.waitForSelector('[data-style-browser-root]', { timeout: timeoutMs });

    await page.waitForSelector(`[data-style-collection-card="${collectionId}"]`, {
      timeout: timeoutMs,
    });
    await clickViaDom(page, `[data-style-collection-card="${collectionId}"]`, timeoutMs);
    await page.waitForSelector(`[data-style-folder="collection/${collectionId}"]`, {
      timeout: timeoutMs,
    });
    await page.waitForFunction(
      () => document.querySelectorAll('[data-style-group]').length > 0,
      undefined,
      {
        timeout: timeoutMs,
      },
    );
    await page.waitForSelector('[data-style-source-provenance]', { timeout: timeoutMs });
    const collectionSourcePackIds = await page.evaluate(() => [
      ...new Set(
        Array.from(document.querySelectorAll<HTMLElement>('[data-style-source-provenance]'))
          .map((node) => node.getAttribute('data-style-source-pack-id'))
          .filter(Boolean),
      ),
    ]);
    for (const expectedSourcePackId of ['fixture_pack', 'fixture_pack']) {
      if (!collectionSourcePackIds.includes(expectedSourcePackId)) {
        throw new Error(
          `Collection provenance missing ${expectedSourcePackId}; saw ${collectionSourcePackIds.join(', ')}`,
        );
      }
    }

    await clickViaDom(page, '[data-style-pack-id="user_styles"]', timeoutMs);
    await page.waitForSelector('[data-style-folder="user_styles"]', { timeout: timeoutMs });
    await page.waitForSelector('[data-style-create-user-style]', { timeout: timeoutMs });

    await clickViaDom(page, `[data-style-tab-url="${STYLE_RECIPE_HASH_PREFIX}/packs"]`, timeoutMs);
    await page.waitForSelector('[data-style-source-packs-summary]', { timeout: timeoutMs });
    await clickViaDom(page, '[data-style-source-packs-summary]', timeoutMs);
    await clickViaDom(page, `[data-style-pack-card="${packId}"]`, timeoutMs);
    await page.waitForSelector(`[data-style-folder="${packId}"]`, {
      timeout: timeoutMs,
    });
    await page.waitForFunction(
      () => document.querySelectorAll('[data-style-group]').length > 0,
      undefined,
      {
        timeout: timeoutMs,
      },
    );
    await page.waitForTimeout(200);

    const fadeImageCount = await page.locator('[data-style-fade-image]').count();
    if (fadeImageCount <= 0) {
      throw new Error('Styles browser rendered no GSAP fade image elements.');
    }

    const collapsed = await collectStyleBrowserDomState(page);
    const showMoreCategoriesButton = page.locator('[data-style-show-all-categories]');
    if ((await showMoreCategoriesButton.count()) > 0) {
      throw new Error('Styles browser still renders a show-more categories button.');
    }
    const expanded = { ...collapsed };

    await clickViaDom(page, '[data-style-sort-dropdown] button', timeoutMs);
    await page.waitForSelector(
      '[data-gsap-dropdown][role="listbox"][aria-label="Sort style cards"]',
      {
        timeout: timeoutMs,
      },
    );
    const sortDropdown = await page.evaluate(() => {
      const root = document.querySelector('[data-style-sort-dropdown]');
      const listbox = document.querySelector(
        '[data-gsap-dropdown][role="listbox"][aria-label="Sort style cards"]',
      );

      return {
        optionCount: listbox?.querySelectorAll('[role="option"]').length ?? 0,
        selectedOptionCount:
          listbox?.querySelectorAll('[role="option"][aria-selected="true"]').length ?? 0,
        nativeSelectCount: root?.querySelectorAll('select').length ?? 0,
      };
    });
    if (sortDropdown.nativeSelectCount > 0) {
      throw new Error('Styles sort control still contains a native select.');
    }
    if (sortDropdown.optionCount < 7) {
      throw new Error(`Styles sort dropdown option count too low: ${sortDropdown.optionCount}`);
    }
    if (sortDropdown.selectedOptionCount !== 1) {
      throw new Error(
        `Styles sort dropdown selected option count ${sortDropdown.selectedOptionCount} !== 1`,
      );
    }
    await page.keyboard.press('Escape');

    const mountedBefore = (await page.locator('[data-style-catalog-root]').count()) > 0;
    const matchedResourceNamesBefore = findMatchingStyleCatalogResources(
      await getResourceNames(page),
    );

    await clickViaDom(page, '[data-style-open-catalog]', timeoutMs);
    await page.waitForSelector('[data-style-catalog-root]', { timeout: timeoutMs });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-style-catalog-root]')
          ?.getAttribute('data-style-catalog-state') === 'ready',
      undefined,
      { timeout: timeoutMs },
    );

    const matchedResourceNamesAfter = findMatchingStyleCatalogResources(
      await getResourceNames(page),
    );
    const catalogSearchInput = page.locator('[data-style-catalog-search-input]');
    await catalogSearchInput.fill(catalogQuery);
    await page.waitForFunction(
      (expectedResultCount) =>
        Number(
          document
            .querySelector('[data-style-catalog-root]')
            ?.getAttribute('data-style-catalog-results-count') ?? '-1',
        ) === expectedResultCount,
      catalogResultCount,
      { timeout: timeoutMs },
    );
    const catalogResultCountInDom = await page.locator('[data-style-catalog-result]').count();
    const mountedAfter = (await page.locator('[data-style-catalog-root]').count()) > 0;

    const observation: StylesBrowserGateObservation = {
      packId,
      collapsed,
      expanded,
      catalog: {
        mountedBefore,
        mountedAfter,
        matchedResourceNamesBefore,
        matchedResourceNamesAfter,
        resultCount: catalogResultCountInDom,
      },
      consoleErrors: filterLogs(consoleErrors, captureStart),
      consoleWarnings: filterLogs(consoleWarnings, captureStart),
      pageErrors: filterLogs(pageErrors, captureStart),
    };
    const violations = evaluateStylesBrowserGate(expectation, observation);
    if (unmatched.size)
      violations.push(`Unmatched fixture endpoints: ${[...unmatched].join(', ')}`);

    return {
      url,
      packId,
      expectation,
      observation,
      sortDropdown,
      fadeImageCount,
      violations,
    };
  } catch (error) {
    throw new Error(toFriendlyBrowserError(error));
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  if (process.argv.includes('--jobs-workflow')) {
    const { verifyJobWorkflow } = await import('./verify-job-workflow');
    await verifyJobWorkflow(
      argValue('url') ?? DEFAULT_URL,
      argValue('output') ?? '.scratch/workflow-performance/jobs.json',
    );
  } else if (process.argv.includes('--workflow')) {
    const { verifyStyleEditing } = await import('./verify-style-editing');
    await verifyStyleEditing(
      argValue('url') ?? DEFAULT_URL,
      argValue('output') ?? '.scratch/workflow-performance/styles/editing.json',
    );
  } else if (process.argv.includes('--measure')) {
    const { measureStyleWorkflow } = await import('./measure-style-workflow');
    await measureStyleWorkflow({
      url: argValue('url') ?? DEFAULT_URL,
      comparisonUrl: argValue('comparison-url'),
      output: argValue('output') ?? '.scratch/workflow-performance/styles/baseline.json',
    });
  } else if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(usage());
  } else {
    const verify = process.argv.includes('--verify');
    const asJson = process.argv.includes('--json');

    try {
      const report = await verifyStylesBrowserGate({
        url: argValue('url') ?? DEFAULT_URL,
        packId: argValue('pack') ?? DEFAULT_PACK_ID,
        collectionId: argValue('collection') ?? DEFAULT_COLLECTION_ID,
        catalogQuery: argValue('query') ?? DEFAULT_CATALOG_QUERY,
        timeoutMs: numberArgValue('timeout') ?? DEFAULT_TIMEOUT_MS,
        headed: process.argv.includes('--headed'),
        fixture: process.argv.includes('--fixture'),
      });

      if (asJson) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `[styles:browser] url=${report.url} pack=${report.packId} query=${JSON.stringify(report.expectation.catalog.query)} violations=${report.violations.length}`,
        );
        console.log(
          `[styles:browser] collapsed groups=${report.observation.collapsed.groups} eager=${report.observation.collapsed.eagerGroups} placeholders=${report.observation.collapsed.placeholderGroups} placeholderCards=${report.observation.collapsed.placeholderCards} renderedCards=${report.observation.collapsed.renderedCards} plannedCards=${report.observation.collapsed.plannedCards} hiddenGroups=${report.observation.collapsed.hiddenGroups} hiddenPresets=${report.observation.collapsed.hiddenPresets}`,
        );
        console.log(
          `[styles:browser] expanded groups=${report.observation.expanded.groups} eager=${report.observation.expanded.eagerGroups} placeholders=${report.observation.expanded.placeholderGroups} placeholderCards=${report.observation.expanded.placeholderCards} renderedCards=${report.observation.expanded.renderedCards} plannedCards=${report.observation.expanded.plannedCards}`,
        );
        console.log(
          `[styles:browser] sortDropdown options=${report.sortDropdown.optionCount} selected=${report.sortDropdown.selectedOptionCount} nativeSelects=${report.sortDropdown.nativeSelectCount}`,
        );
        console.log(`[styles:browser] imageFade images=${report.fadeImageCount}`);
        console.log(
          `[styles:browser] catalog mountedBefore=${report.observation.catalog.mountedBefore} mountedAfter=${report.observation.catalog.mountedAfter} resourcesAfter=${report.observation.catalog.matchedResourceNamesAfter.length} results=${report.observation.catalog.resultCount}`,
        );
        if (report.observation.consoleWarnings.length > 0) {
          console.log(
            `[styles:browser] consoleWarnings=${report.observation.consoleWarnings.join(' | ')}`,
          );
        }
        if (report.observation.consoleErrors.length > 0) {
          console.log(
            `[styles:browser] consoleErrors=${report.observation.consoleErrors.join(' | ')}`,
          );
        }
        if (report.observation.pageErrors.length > 0) {
          console.log(`[styles:browser] pageErrors=${report.observation.pageErrors.join(' | ')}`);
        }
      }

      if (report.violations.length > 0) {
        for (const violation of report.violations) {
          console.error(`- ${violation}`);
        }
        if (verify) process.exitCode = 1;
      } else if (verify && !asJson) {
        console.log('[styles:browser] ok');
      }
    } catch (error) {
      console.error(`[styles:browser] ${error instanceof Error ? error.message : String(error)}`);
      console.error(usage());
      process.exitCode = 1;
    }
  }
}
