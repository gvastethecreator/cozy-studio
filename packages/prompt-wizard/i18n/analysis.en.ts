/** The analysis flow, the progress indicator, errors and the uploader. */
export const analysisEn = {
  'promptWizard.analysis.overlay.cancel': 'Cancel',
  'promptWizard.analysis.step.waiting': 'Waiting for {agent}',
  'promptWizard.analysis.step.saving': 'Saving the validated report',
  'promptWizard.analysis.status.working': 'Working',
  'promptWizard.analysis.status.saving': 'Saving',
  'promptWizard.analysis.toast.needImage': 'Load an image first.',
  'promptWizard.analysis.toast.agentNotReady':
    'Check that the chosen agent is available and signed in.',
  'promptWizard.analysis.toast.modelMissing': 'Choose a local vision model that is installed.',
  'promptWizard.analysis.toast.done': 'Analysis complete.',
  'promptWizard.analysis.toast.openBreakdown': 'Open breakdown',
  // Library selection analyzed in the background, one image at a time.
  'promptWizard.analysis.batch.title': {
    one: 'Analyze {count} image?',
    other: 'Analyze {count} images?',
  },
  'promptWizard.analysis.batch.body': {
    one: 'Prompt Wizard opens a session for the image and {agent} analyzes it. The analysis uses your {agent} account.',
    other:
      'Prompt Wizard opens a session for each image and {agent} analyzes them one at a time in the background. Each analysis uses your {agent} account.',
  },
  'promptWizard.analysis.batch.capped':
    'A batch takes up to {max} images: {total} are selected, so only the first {max} are included.',
  'promptWizard.analysis.batch.confirm': {
    one: 'Analyze image',
    other: 'Analyze {count} images',
  },
  'promptWizard.analysis.batch.stopped': {
    one: 'Batch analysis stopped. {count} image was not analyzed; its session waits in the project.',
    other:
      'Batch analysis stopped. {count} images were not analyzed; their sessions wait in the project.',
  },
  'promptWizard.analysis.error.title': 'The analysis did not finish',
  'promptWizard.analysis.error.generic': 'The analysis failed.',
  'promptWizard.analysis.error.timeout': '{agent} did not answer in time.',
  'promptWizard.analysis.error.retry': 'Retry',
  'promptWizard.analysis.error.dismiss': 'Dismiss',
  'promptWizard.analysis.newSession.title': 'Create a new session?',
  'promptWizard.analysis.newSession.body':
    'This session already has a report. The new image opens in a new session and this one stays as it is.',
  'promptWizard.analysis.newSession.confirm': 'Create new session',
  'promptWizard.analysis.newSession.cancel': 'Cancel',
  'promptWizard.analysis.newSession.created': 'New session created with the image.',
  'promptWizard.analysis.view.modelMissing': 'Choose a local model to analyze.',
  'promptWizard.analysis.view.ready':
    'The agent receives this image and your instructions. The report is saved in this project.',
  'promptWizard.analysis.view.notReady':
    'Check that the agent supports images and that you are signed in to it.',
  'promptWizard.analysis.view.analyzing': 'Analyzing…',
  'promptWizard.analysis.view.analyzeAgain': 'Analyze again',
  'promptWizard.analysis.view.analyze': 'Analyze image',
  'promptWizard.analysis.view.checkAgents': 'Check agents',
  'promptWizard.analysis.view.closeOptions': 'Close report options',
  'promptWizard.analysis.view.openOptions': 'Report options',
  'promptWizard.analysis.view.ingestTitle': 'Analyze an image',
  'promptWizard.analysis.view.ingestBody':
    'Upload a reference, choose an agent and create prompts to generate in Cozy Studio.',
  'promptWizard.analysis.view.referenceCaption': 'Reference image',
  'promptWizard.analysis.view.referenceAlt': 'Reference to analyze',
  'promptWizard.analysis.view.savedLine': '{name} · Image in the Cozy Library',
  'promptWizard.analysis.view.prepTitle': 'Create the report and prompts',
  'promptWizard.analysis.view.prepBody':
    'Choose the agent for this session. You can adjust the format and details before you start.',
  'promptWizard.analysis.view.prepFooter':
    'Afterwards you can edit the prompts and send the reference to Cozy Studio from each result.',
  'promptWizard.analysis.view.reportTitle': 'Technical report',
  'promptWizard.analysis.view.analyzedAlt': 'Analyzed reference',
  'promptWizard.analysis.view.reanalyze': 'Analyze again',
  'promptWizard.analysis.view.promptsTitle': 'Prompts to generate',
  'promptWizard.analysis.view.promptsHint':
    'Review a prompt, then open Cozy Studio from its card to generate with your reference.',
  'promptWizard.analysis.view.reportResize': 'Resize the report column',
  'promptWizard.analysis.view.gridLayout': 'Grid',
  'promptWizard.analysis.view.listLayout': 'List',
  'promptWizard.analysis.view.promptChanged': 'The prompt changed in another window or agent.',
  'promptWizard.analysis.upload.video':
    'Prompt Wizard analyzes images. Choose an image, not a video.',
  'promptWizard.analysis.upload.attach': 'Attach file',
  'promptWizard.analysis.upload.processing': 'Processing file…',
  'promptWizard.analysis.upload.preview': 'Preview',
  'promptWizard.analysis.upload.noImage': 'No image',
  'promptWizard.analysis.upload.limit': 'Large images are resized to 2560 px.',
  'promptWizard.analysis.upload.canvas': 'The image could not be processed.',
  'promptWizard.analysis.upload.failed': 'The file could not be loaded.',
  'promptWizard.analysis.upload.change': 'Change reference image',
  'promptWizard.analysis.upload.drop': 'Drop the image here',
  'promptWizard.analysis.upload.pick': 'Choose or drag an image',
  // Analysis flow.
  'promptWizard.flow.sessionAgent': 'Agent for this session',
  'promptWizard.flow.idle.status': 'Ready',
  'promptWizard.flow.idle.step': 'No analysis running',
  'promptWizard.flow.start.status': 'Preparing',
  'promptWizard.flow.start.step': 'Preparing the request',
  'promptWizard.flow.log.start': 'Preparing the image and the analysis request.',
  'promptWizard.flow.log.image':
    'Image sent to the agent: {size}{sent} (stored original {original}).',
  'promptWizard.flow.log.phase': '{phase} ({seconds} s)',
  'promptWizard.flow.abort.replaced': 'Replaced by a new analysis.',
  'promptWizard.flow.abort.timedOut': 'The analysis passed its deadline.',
  'promptWizard.flow.abort.cancelled': 'Analysis cancelled.',
  'promptWizard.flow.outcome.completed.status': 'Done',
  'promptWizard.flow.outcome.completed.step': 'Saved locally',
  'promptWizard.flow.outcome.cancelled.status': 'Cancelled',
  'promptWizard.flow.outcome.cancelled.step': 'Cancelled by you',
  'promptWizard.flow.outcome.timed_out.status': 'Timed out',
  'promptWizard.flow.outcome.timed_out.step': 'The agent did not answer in time',
  'promptWizard.flow.outcome.failed.status': 'Error',
  'promptWizard.flow.outcome.failed.step': 'The analysis did not finish',
  'promptWizard.flow.phase.preparing': 'Preparing the image',
  'promptWizard.flow.phase.starting': 'Starting {agent}',
  'promptWizard.flow.phase.thinking': 'Thinking',
  'promptWizard.flow.phase.writing': 'Writing the report',
  'promptWizard.flow.engine.waiting_gpu': 'Waiting for the GPU',
  'promptWizard.flow.engine.waiting_comfy': 'Waiting for the GPU (ComfyUI is generating)',
  'promptWizard.flow.engine.loading': 'Loading the model',
  'promptWizard.flow.engine.skipWait': 'Analyze without waiting',
  'promptWizard.flow.engine.skipWaitHint':
    'Loads the model now beside what holds the GPU. It can be slower, and both may compete for memory.',
  'promptWizard.flow.overlay.limit': 'It stops after {limit} if the agent has not answered.',
  'promptWizard.flow.reason.checking': 'Checking the agents…',
  'promptWizard.flow.reason.notChecked':
    'The agents have not been checked yet. Check them, or use manual exchange.',
  'promptWizard.flow.reason.notDetected':
    '{agent} is not installed or Cozy cannot find it. Install it and check again.',
  'promptWizard.flow.reason.unsupported':
    'This version of {agent} is not supported. Update it and check again.',
  'promptWizard.flow.reason.noImage': '{agent} does not accept images, so it cannot analyze one.',
  'promptWizard.flow.reason.signIn':
    '{agent} needs you to sign in. Run claude in a terminal, sign in, and check again.',
  'promptWizard.flow.reason.authUnverified':
    'Cozy could not confirm the {agent} sign-in. Check it in a terminal and check again.',
  'promptWizard.flow.reason.acpError':
    '{agent} did not answer as expected. Check that it is up to date and check again.',
  'promptWizard.flow.reason.generic': '{agent} is not ready to analyze.',
  'promptWizard.flow.reason.useManual': 'Use manual exchange',
  'promptWizard.flow.exchange.locked':
    'Steps 2 and 3 open once the package or the instructions are ready.',
  'promptWizard.flow.error.ran': 'It ran for {time} before it stopped.',
  'promptWizard.flow.error.retryLighter': 'Retry with less effort',
  'promptWizard.flow.error.retryLonger': 'Retry with more time ({limit})',
  'promptWizard.flow.error.network':
    'Cozy Studio did not answer. Check that it is open and try again.',
  'promptWizard.flow.error.timeout':
    '{agent} did not answer in time. Retry with less effort or more time, or use manual exchange.',
  'promptWizard.flow.error.cancelled': 'The analysis was cancelled before it finished.',
  'promptWizard.flow.error.launch':
    'Cozy could not start {agent}. Check that it is installed and up to date.',
  'promptWizard.flow.error.process':
    '{agent} stopped before it finished. Retry, or check it in its own terminal.',
  'promptWizard.flow.error.signIn':
    '{agent} needs you to sign in. Sign in from its terminal, then retry.',
  'promptWizard.flow.error.authUnverified':
    'Cozy could not confirm the {agent} sign-in. Check it in its terminal, then retry.',
  'promptWizard.flow.error.rateLimited':
    '{agent} reported a usage limit. Retry when your account has room again.',
  'promptWizard.flow.error.imageRejected':
    '{agent} could not read this image. No analysis was saved.',
  'promptWizard.flow.error.imageTooLarge': 'The image is too large to send to the agent.',
  'promptWizard.flow.error.imageMissing':
    'This image is no longer in the Library. Add it again to analyze it.',
  'promptWizard.flow.error.toolActivity':
    '{agent} tried to use tools or automations, which Prompt Wizard does not allow.',
  'promptWizard.flow.error.protocol':
    '{agent} speaks a protocol Prompt Wizard does not support. Update it, then retry.',
  'promptWizard.flow.error.acpImage': '{agent} does not announce image support. Nothing was sent.',
  'promptWizard.flow.error.noReport':
    '{agent} finished without a valid report. Retry, or use manual exchange.',
  'promptWizard.flow.error.codex': 'Cozy did not provide its Codex, so nothing was analyzed.',
  'promptWizard.flow.error.ollamaDown':
    'Ollama does not answer. Start it with ollama serve or open the app, then retry.',
  'promptWizard.flow.error.ollamaModel':
    'Choose an installed local vision model in Settings → Prompt Wizard.',
  'promptWizard.flow.error.engineFailed':
    'The local model engine stopped or did not start. Retry; if it fails again, check the engine in Settings → Prompt Wizard → Local model.',
  'promptWizard.flow.error.engineNoMemory':
    'There is not enough free GPU or system memory to load the local model. Close what uses it, or release the GPU in Settings, then retry.',
  'promptWizard.flow.error.busy': 'Another analysis is running. Wait for it, then retry.',
  'promptWizard.flow.error.manual':
    '{agent} uses manual exchange. Export the package and import its report.',
  'promptWizard.flow.error.invalid': 'The request is not valid for {agent}.',
  'promptWizard.flow.error.shuttingDown': 'Cozy Studio is closing. Open it again and retry.',
  'promptWizard.flow.error.chatgptExhausted':
    'ChatGPT usage is used up until the window resets. Pick another agent or wait.',
  'promptWizard.flow.error.chatgptStopped':
    'The usage window is used up and Studio Settings say not to spend ChatGPT credits. Pick another agent or wait.',

  // 4B: progress log labels and the analysis contract's own errors (request, exchange, report).
  'promptWizard.contract.error.noTransport': 'This agent has no analysis connection.',
  'promptWizard.contract.error.invalidProvider': 'The selected agent is not valid.',
  'promptWizard.contract.error.invalidSession': 'Choose a local session first.',
  'promptWizard.contract.error.invalidScopeInput': 'The part to analyze is missing or too long.',
  'promptWizard.contract.error.invalidVariants': 'The variant selection is not valid.',
  'promptWizard.contract.error.invalidCount': 'The number of prompts must be from 1 to 24.',
  'promptWizard.contract.error.invalidAspectRatio': 'The image aspect ratio is not valid.',
  'promptWizard.contract.error.invalidFormat': 'The selected format is not valid.',
  'promptWizard.contract.error.instructionTooLong':
    'The instructions are too long. Shorten the custom instructions.',
  'promptWizard.contract.error.unsupportedMedia':
    'Analysis takes JPEG, PNG, WebP and GIF images. Video is not supported here.',
  'promptWizard.contract.error.invalidImage': 'The image data is not valid.',
  'promptWizard.contract.error.imageTooLarge': 'The image is larger than 8 MiB.',
  'promptWizard.contract.error.imageTypeMismatch':
    'The image content does not match its declared type.',
  'promptWizard.contract.error.alreadyImported':
    'This package was already imported. Prepare a new one for a new analysis.',
  'promptWizard.contract.error.outdatedPackage':
    'This package uses an older report format. Prepare a new package.',
  'promptWizard.contract.error.scopeMismatch': 'This answer is for another kind of package.',
  'promptWizard.contract.error.notJson': 'Import the complete JSON document, with no extra text.',
  'promptWizard.contract.error.notObject': 'The report must be a JSON object.',
  'promptWizard.contract.error.requestMismatch':
    'This answer belongs to another request, image or contract version.',
  'promptWizard.contract.error.packageTooLarge': 'The package is larger than allowed.',
  'promptWizard.contract.error.invalidFileName': 'The package has an invalid file name.',
  'promptWizard.contract.error.reportInvalid': 'The report does not match the contract ({detail}).',
} as const;
