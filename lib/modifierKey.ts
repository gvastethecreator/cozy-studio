/** The name of the main shortcut key on this computer; handlers accept Ctrl and Cmd alike. */
export function modifierKey() {
  return /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '') ? '⌘' : 'Ctrl';
}
