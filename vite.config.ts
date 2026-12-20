import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

function preloadPrimaryFonts() {
  return {
    name: 'preload-primary-fonts',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, ctx: { bundle?: Record<string, unknown> }) {
        if (!ctx.bundle) return html;
        const targets = Object.keys(ctx.bundle).filter((file) =>
          /(?:^|\/)SurcoUI-(?:Regular|Semibold)-[^/]+\.woff2$/.test(file),
        );
        if (targets.length === 0) return html;
        const tags = targets
          .sort()
          .map(
            (file) =>
              `    <link rel="preload" as="font" type="font/woff2" crossorigin href="./${file}" />`,
          )
          .join('\n');
        return html.replace('</head>', `${tags}\n  </head>`);
      },
    },
  };
}

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./', import.meta.url)) } },
  base: './',
  server: {
    port: 17222,
    host: '0.0.0.0',
    watch: {
      // Local runtime state, logs and agent worktrees are not app source. Watching them pinned
      // the dev server during extension builds and agent worktree checkouts.
      ignored: [
        '**/.claude/**',
        '**/.local/**',
        '**/.scratch/**',
        '**/.tmp/**',
        '**/tmp/**',
        '**/logs/**',
      ],
    },
  },
  preview: {
    port: 17222,
    host: '0.0.0.0',
  },
  build: {
    emptyOutDir: true,
    // The page carries code and fonts of packages that the portable ZIP does not install, so
    // their licence texts travel inside dist/.
    license: { fileName: 'third-party-licenses.md' },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-runtime',
              test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
            },
            // The model viewer is the sole consumer. Keep its renderer and core on demand
            // and separate from the scene and GLB loader.
            {
              name: 'three.core',
              includeDependenciesRecursively: false,
              test: /[\\/]three[\\/]build[\\/]three\.core\.js$/,
            },
            {
              name: 'three.module',
              includeDependenciesRecursively: false,
              test: /[\\/]three[\\/]build[\\/]three\.module\.js$/,
            },
            // These viewer controls also appear on other surfaces. Share one file across them.
            {
              name: 'viewer-icons',
              includeDependenciesRecursively: false,
              test: /[\\/]@tabler[\\/]icons-react[\\/]dist[\\/]esm[\\/]icons[\\/]Icon(?:Cube|Viewfinder|DownloadFilled)\.mjs$/,
            },
            // Keep shared filled icons together with their factory to avoid a cycle with the shell.
            {
              name: 'filled-icons',
              priority: 1,
              includeDependenciesRecursively: false,
              test: /[\\/]@tabler[\\/]icons-react[\\/]dist[\\/]esm[\\/](?:createReactComponent|defaultAttributes|icons[\\/]Icon\w+Filled)\.mjs$/,
            },
            // Each language's messages in its own chunk. Shell modules use t(), so without these
            // groups shell-shared takes both dictionaries in with them.
            { name: 'i18n-en', test: /[\\/]lib[\\/]i18n[\\/]en\.ts(?:\?.*)?$/, priority: 1 },
            { name: 'i18n-es', test: /[\\/]lib[\\/]i18n[\\/]es\.ts(?:\?.*)?$/, priority: 1 },
            {
              // Shell code shared by the entry and lazy surfaces. Keeping it in one chunk keeps
              // the entry small however the lazy recipe graph changes.
              name: 'shell-shared',
              test: /[\\/](?:node_modules[\\/](?:tailwind-merge|clsx)[\\/]|lib[\\/](?:utils|gsapMotion|imagePanZoom)\.tsx?|contexts[\\/](?:GlobalContext|ToastUiContext|toastStore|RuntimeLogContext|runtimeLogStore)\.tsx?|hooks[\\/](?:useTheme|useImagePresentation)\.ts|components[\\/]CozyMascot\.tsx|components[\\/]recipes[\\/][^\\/]+[\\/]i18n[\\/]register\.ts|services[\\/]studio-api[\\/]depthModel\.ts|packages[\\/]shared[\\/]src[\\/]antigravityUsage\.ts)(?:\?.*)?$/,
            },
            {
              // UI SDK's swipe math, shared by the sheet and the message stack. Apart, the
              // projection part would be one more tiny chunk.
              name: 'gesture-motion',
              test: /[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]motion[\\/](?:velocity|projection)\.js$/,
            },
            {
              // Keep the prompt editor independently cacheable when the generation dock changes.
              name: 'prompt-editor',
              includeDependenciesRecursively: false,
              test: /[\\/]components[\\/]prompt[\\/](?:PromptEditor|promptDom|promptHistory)\.tsx?(?:\?.*)?$/,
            },
            {
              name: 'styles-browser-support',
              test: (id: string) =>
                /[\\/]components[\\/]recipes[\\/](?:stylePresetManifests|styleLayerComposer|styleBrowserRenderPlan|useStyleComposition|styleCategoryIdentity|styleGridVirtualization|useStyleBrowserNavigation|useUserStyleLibrary)\.tsx?(?:\?.*)?$/.test(
                  id,
                ),
            },
          ],
        },
      },
    },
  },
  plugins: [...react(), ...tailwindcss(), preloadPrimaryFonts()] as never,
  fmt: {
    semi: true,
    singleQuote: true,
    // Built by `bun run release:showcase`; the release check compares it byte for byte.
    ignorePatterns: ['release/showcase/showcase.json'],
  },
  lint: {
    plugins: ['oxc', 'typescript', 'react'],
    categories: {
      correctness: 'error',
    },
    env: {
      builtin: true,
    },
    rules: {
      'no-console': 'error',
      'no-debugger': 'error',
      'no-control-regex': 'off',
      'no-unused-vars': 'off',
      'no-useless-escape': 'off',
    },
    ignorePatterns: [
      'dist/**',
      'landing/**',
      'generated/**',
      'logs/**',
      'output/**',
      'outputs/**',
      'tmp/**',
      '.tmp/**',
      '.tmp-*',
    ],
    overrides: [
      {
        files: ['**/*.{ts,tsx}'],
        rules: {
          'typescript/no-explicit-any': 'off',
          'typescript/no-unused-vars': 'off',
          'react/rules-of-hooks': 'error',
          'react/exhaustive-deps': 'off',
          'react/only-export-components': 'off',
          // The React Compiler diagnostics introduced by newer Oxlint are a separate
          // component migration; keep this upgrade on the existing lint contract.
          'react/set-state-in-effect': 'off',
          'react/refs': 'off',
          'react/immutability': 'off',
          'react/preserve-manual-memoization': 'off',
          'react/purity': 'off',
          'react/globals': 'off',
          'react/static-components': 'off',
        },
        env: {
          es2022: true,
          browser: true,
        },
      },
      {
        files: ['apps/local-server/src/**/*.ts', 'scripts/**/*.ts', 'utils/runtimeLogger.ts'],
        rules: {
          'no-console': 'off',
        },
        env: {
          es2022: true,
          node: true,
        },
      },
      // Import boundaries. scripts/architecture-source-rules.ts holds the text rules that
      // import linting cannot express.
      {
        files: ['apps/local-server/src/**/*.{ts,tsx}'],
        excludeFiles: ['apps/local-server/src/providers/**', '**/*.test.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '(^|/)(providerInputCompiler|externalProviderResults|(google|fal|openaiImages|replicate|comfy|grokImagine|grokImagineHttp|grokRuntime|antigravityImage|chatgptResponsesImage)Executor)(\.[cm]?[jt]sx?)?$',
                  message:
                    'Keep provider compilers and concrete executors behind apps/local-server/src/providers/.',
                },
              ],
            },
          ],
        },
      },
      {
        files: [
          'components/recipes/**/*.{ts,tsx}',
          'components/RecipesView.tsx',
          'components/RecipeRouter.tsx',
        ],
        excludeFiles: ['components/recipes/recipeModuleUi.ts', '**/*.test.{ts,tsx}'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex: '(^|/)providerInputCompiler(\.[cm]?[jt]sx?)?$',
                  message: 'Recipe surfaces collect UI params only; providers compile inputs.',
                },
                {
                  regex:
                    '(^|/)(lib/recipeModules(/index|/taskSpec)?|packages/shared/src(/index|/generationContracts)?)(\.[cm]?[jt]sx?)?$',
                  importNames: [
                    'buildGenerationTaskSpecFromRecipe',
                    'createGenerationTaskSpec',
                    'buildRecipeProviderDirectives',
                  ],
                  message:
                    'Recipe surfaces collect UI params only; Recipe Modules build task specs and provider directives.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['lib/studioCatalogView.ts', 'hooks/useCatalog.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '(^|/)(catalogImageGenerationConfig|useIndexedDBStorage|GlobalContext)(\.[cm]?[jt]sx?)?$',
                  message:
                    'Catalog View and useCatalog query Catalog Entries directly, not export adapters or retired browser batch state.',
                },
              ],
            },
          ],
        },
      },
      {
        // Startup surfaces: heavy vendors, route pages and GSAP dropdowns load on demand.
        files: [
          'utils/fileUtils.ts',
          'hooks/cameraStage.ts',
          'hooks/useCameraViewport.ts',
          'lib/gsapMotion.tsx',
          'components/shell/StudioViewport.tsx',
          'components/Toolbar.tsx',
          'components/HeaderToolbar.tsx',
          'components/ImageGrid.tsx',
          'components/ImageCarousel.tsx',
          'components/model/ModelViewer.tsx',
          'components/header/WorkspaceStrip.tsx',
          'components/studio/StudioOperationsRail.tsx',
        ],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex: '^(jszip|three|gsap|@gsap/react)(/|$)',
                  importNamePattern: '.',
                  allowTypeImports: true,
                  message: 'Load ZIP, Three.js and GSAP with import() so they stay out of startup.',
                },
                {
                  regex:
                    '(^|/)(studio/StudioGridSurface|RecipesView|RecipePage|QueuePanel)(\.[cm]?[jt]sx?)?$',
                  importNamePattern: '.',
                  allowTypeImports: true,
                  message: 'Lazy-load route pages and the queue panel.',
                },
              ],
            },
          ],
        },
      },
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  staged: {
    '*.{ts,tsx,js,jsx,css,md,json}': 'vp check --fix',
  },
});
