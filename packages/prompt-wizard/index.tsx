import { lazy, Suspense } from 'react';
import { mountStudioFrontend } from '../../components/shell/mountStudioFrontend';
import * as promptWizardModule from '../../components/prompt-wizard/module';
import { ThemeProvider } from '../../hooks/useTheme';
import { useT } from '../../lib/i18n';
import '../../index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Prompt Wizard is missing its root element.');

const PromptWizardPage = lazy(promptWizardModule.loadPage);

function ModuleOff() {
  const { t } = useT();
  return (
    <main className="mx-auto flex h-dvh max-w-xl flex-col justify-center gap-3 p-8">
      <h1 className="text-xl font-semibold">{t('promptWizard.moduleOff.title')}</h1>
      <p>{t('promptWizard.moduleOff.body')}</p>
      <p>
        <a className="underline" href="/">
          {t('promptWizard.moduleOff.open')}
        </a>
      </p>
    </main>
  );
}

function StandalonePromptWizard() {
  return (
    <ThemeProvider>
      {promptWizardModule.enabled() ? (
        <Suspense fallback={null}>
          <PromptWizardPage standalone />
        </Suspense>
      ) : (
        <ModuleOff />
      )}
    </ThemeProvider>
  );
}

void mountStudioFrontend(root, StandalonePromptWizard);
