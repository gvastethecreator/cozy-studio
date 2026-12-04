import PromptWizard from '../../packages/prompt-wizard/App';

export default function PromptWizardPage({
  active = true,
  standalone = false,
}: {
  active?: boolean;
  standalone?: boolean;
}) {
  return (
    <section className="prompt-wizard h-full w-full" aria-label="Prompt Wizard" lang="es">
      <PromptWizard active={active} standalone={standalone} />
    </section>
  );
}
