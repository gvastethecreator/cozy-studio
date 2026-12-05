/** Bounded analyses with the session's agent (a style's missing fields, a piece's prompt). */
export const scopedEn = {
  'promptWizard.scoped.title.element': 'Prompt for one piece (manual exchange)',
  'promptWizard.scoped.title.style': 'Style fields (manual exchange)',
  'promptWizard.scoped.title.comparison': 'Comparison (manual exchange)',
  'promptWizard.scoped.intro':
    'This session uses manual exchange. Download the package or copy the instructions, give them to your agent and paste its JSON answer here.',
  'promptWizard.scoped.cancel': 'Cancel',
  'promptWizard.report.elements.promptHint':
    'Leave it empty and the agent writes it for this piece.',
  'promptWizard.report.elements.asking': 'Asking the agent for the prompt…',
  'promptWizard.report.elements.ask': 'Ask the agent',
  'promptWizard.report.elements.askFailed':
    'The agent did not write the prompt: {reason} You can write it yourself or ask again.',
} as const;
