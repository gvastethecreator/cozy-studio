import PromptWizardPage from '../../components/prompt-wizard/PromptWizardPage';
import { mountStudioFrontend } from '../../components/shell/mountStudioFrontend';
import { ThemeProvider } from '../../hooks/useTheme';
import '../../index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Prompt Wizard is missing its root element.');

function StandalonePromptWizard() {
  return (
    <ThemeProvider>
      <PromptWizardPage standalone />
    </ThemeProvider>
  );
}

void mountStudioFrontend(root, StandalonePromptWizard);
