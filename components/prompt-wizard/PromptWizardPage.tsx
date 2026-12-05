import { useT } from '../../lib/i18n';
import PromptWizard from '../../packages/prompt-wizard/App';

export default function PromptWizardPage({
  active = true,
  standalone = false,
}: {
  active?: boolean;
  standalone?: boolean;
}) {
  const { language } = useT();
  return (
    <section className="prompt-wizard h-full w-full" aria-label="Prompt Wizard" lang={language}>
      <PromptWizard active={active} standalone={standalone} />
    </section>
  );
}
