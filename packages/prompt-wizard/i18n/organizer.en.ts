// Cozy Organizer sheet (preview, confirm, apply, undo) and its library errors.
export const organizerEn = {
  'promptWizard.organizer.title': 'Cozy Organizer',
  'promptWizard.organizer.help':
    'Proposes tags and collections, shows them for review and changes nothing until you apply. It never moves, archives or deletes images, and every run can be undone.',
  'promptWizard.organizer.close': 'Close Cozy Organizer',
  'promptWizard.organizer.scope': 'Scope',
  'promptWizard.organizer.scope.selection': 'Selection ({count})',
  'promptWizard.organizer.scope.unorganized': 'Unorganized',
  'promptWizard.organizer.scope.full': 'All images',
  'promptWizard.organizer.workspaces': 'Workspaces',
  'promptWizard.organizer.workspaces.all': 'All',
  'promptWizard.organizer.guidance': 'Guidance (optional)',
  'promptWizard.organizer.guidance.placeholder': 'e.g. keep props and characters apart',
  'promptWizard.organizer.engine': 'How',
  'promptWizard.organizer.engine.agent': 'Agent',
  'promptWizard.organizer.engine.agentHint':
    '{agent} looks at the images in batches of 12. Uses your agent’s usage.',
  'promptWizard.organizer.engine.suggest': 'Suggest',
  'promptWizard.organizer.engine.suggestHint':
    'Free. Reads only prompts and Wizard summaries, so images without text stay unchanged.',
  'promptWizard.organizer.start.agent': 'Start agent run',
  'promptWizard.organizer.start.suggest': 'Suggest a plan',
  'promptWizard.organizer.confirm.title': 'Start the agent run?',
  'promptWizard.organizer.confirm.body': {
    one: '{count} image in {batches} batch, with {agent}.',
    other: '{count} images in {batches} batches, with {agent}.',
  },
  'promptWizard.organizer.confirm.truncated':
    'The scope has more images; this run covers the first {max}.',
  'promptWizard.organizer.confirm.start': 'Start',
  'promptWizard.organizer.confirm.cancel': 'Back',
  'promptWizard.organizer.agentNotReady': 'The analysis agent is not ready. Pick one in Settings.',
  'promptWizard.organizer.plans': 'Recent plans',
  'promptWizard.organizer.plans.empty': 'No plans yet.',
  'promptWizard.organizer.plan.meta': '{groups} groups · {images} images',
  'promptWizard.organizer.plan.agentSource': 'Agent plan',
  'promptWizard.organizer.plan.suggestSource': 'Suggest',
  'promptWizard.organizer.plan.mcpSource': 'MCP agent',
  'promptWizard.organizer.status.analyzing': 'Analyzing',
  'promptWizard.organizer.status.pending_review': 'Ready for review',
  'promptWizard.organizer.status.confirmed': 'Confirmed',
  'promptWizard.organizer.status.applying': 'Applying',
  'promptWizard.organizer.status.applied': 'Applied',
  'promptWizard.organizer.status.undone': 'Undone',
  'promptWizard.organizer.status.partially_undone': 'Partly undone',
  'promptWizard.organizer.status.failed': 'Stopped',
  'promptWizard.organizer.status.cancelled': 'Cancelled',
  'promptWizard.organizer.empty.title': 'Pick a scope and start',
  'promptWizard.organizer.progress': 'Batch {done} of {total}',
  'promptWizard.organizer.progress.merging': 'Merging names',
  'promptWizard.organizer.progress.reading': 'Preparing contact sheets',
  'promptWizard.organizer.progress.elapsed': '{seconds} s',
  'promptWizard.organizer.cancelRun': 'Cancel run',
  'promptWizard.organizer.summary.scanned': '{count} reviewed',
  'promptWizard.organizer.summary.truncated':
    'Scope cut at {count} images: run again for the rest.',
  'promptWizard.organizer.summary.skipped': '{count} left out',
  'promptWizard.organizer.summary.unchanged': '{count} unchanged',
  'promptWizard.organizer.noGroups': 'Nothing to change in this scope.',
  'promptWizard.organizer.group.collection': 'Collection name',
  'promptWizard.organizer.group.collectionPlaceholder': 'No collection (tags only)',
  'promptWizard.organizer.group.include': 'Include this group',
  'promptWizard.organizer.group.images': {
    one: '{count} image',
    other: '{count} images',
  },
  'promptWizard.organizer.group.removeTag': 'Remove tag {tag}',
  'promptWizard.organizer.group.addTag': 'Add tag',
  'promptWizard.organizer.group.tagPlaceholder': '+ tag',
  'promptWizard.organizer.image.legend':
    'Each image gets the tags on its row: its own tags in bold, then the group tags.',
  'promptWizard.organizer.image.excluded': 'Left out of this plan',
  'promptWizard.organizer.image.noTags': 'Collection only, no tags',
  'promptWizard.organizer.group.showAll': 'Show all {count}',
  'promptWizard.organizer.group.showLess': 'Show less',
  'promptWizard.organizer.group.excludeImage': 'Leave this image out',
  'promptWizard.organizer.group.includeImage': 'Include this image',
  'promptWizard.organizer.footer.ready':
    '{images} images · {collections} collections · {tags} tags',
  'promptWizard.organizer.footer.applied': {
    one: 'Applied in {count} change. Undo reverses the whole run.',
    other: 'Applied in {count} changes. Undo reverses the whole run.',
  },
  'promptWizard.organizer.footer.undone': 'Every change of this run was reversed.',
  'promptWizard.organizer.footer.partiallyUndone': {
    one: 'Reversed, except {count} change whose history Studio no longer keeps.',
    other: 'Reversed, except {count} changes whose history Studio no longer keeps.',
  },
  'promptWizard.organizer.footer.interruptedApply':
    'Studio stopped while applying. Finish the rest or undo what was written.',
  'promptWizard.organizer.footer.interruptedAnalysis':
    'Studio stopped during the agent run. Nothing was changed.',
  'promptWizard.organizer.apply': 'Apply {count} images',
  'promptWizard.organizer.retry': 'Finish the rest',
  'promptWizard.organizer.undo': 'Undo run',
  'promptWizard.organizer.toast.applied': {
    one: 'Organized {count} image.',
    other: 'Organized {count} images.',
  },
  'promptWizard.organizer.toast.undone': 'Organizer run undone.',
  'promptWizard.organizer.error.load': 'Could not load the organizer plans.',
  'promptWizard.organizer.error.invalidTag': 'That is not a valid tag.',
  'promptWizard.library.error.planNotConfirmed': 'Confirm the plan in Studio before applying it.',
  'promptWizard.library.error.organizerPlanStatus':
    'The plan cannot do that in its current status.',
  'promptWizard.library.error.organizerTooManyImages':
    'A plan can cover up to {max} images; this one has {count}. Narrow the scope.',
  'promptWizard.library.error.organizerPlanStale':
    'The Library changed since the preview: {count} images were moved, trashed or reached the tag limit and left the plan. Review it and apply again.',
  'promptWizard.library.error.organizerTooManyBatches':
    'This plan needs {count} changes in one workspace; Studio can undo up to {max} as one run. Narrow the scope or drop some tags.',
  'promptWizard.library.error.organizerApplyFailed':
    'Applying stopped: {detail} The batches already written are kept; finish the rest or undo the run.',
  'promptWizard.library.error.organizerNewerChange':
    'A newer change in this workspace must be undone first (Recent changes in Tags or Collections). Nothing was reversed.',
  'promptWizard.library.error.organizerBusy': 'Another analysis or organizer run is in progress.',
  'promptWizard.library.error.organizerNoImages': 'No images matched this scope.',
} as const;
