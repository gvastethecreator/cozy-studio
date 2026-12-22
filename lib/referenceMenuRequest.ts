let requested = false;

/** The Library's empty Inputs view sends the user to Create with the reference menu open. */
export function requestReferenceMenu() {
  requested = true;
}

/** Returns the request once, then forgets it. */
export function takeReferenceMenuRequest() {
  const next = requested;
  requested = false;
  return next;
}
