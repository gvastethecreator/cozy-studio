type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

/** Runs a view transition when the browser supports it and always commits the update. */
export const runViewTransition = (update: () => void): void => {
  if (typeof document === 'undefined') {
    update();
    return;
  }

  const transitionDocument = document as ViewTransitionDocument;
  if (transitionDocument.startViewTransition) {
    transitionDocument.startViewTransition(update);
  } else {
    update();
  }
};
