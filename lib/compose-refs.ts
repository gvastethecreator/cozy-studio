import * as React from 'react';

function setRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (!ref) return;

  if (typeof ref === 'function') {
    ref(value);
    return;
  }

  ref.current = value;
}

export function useComposedRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return React.useCallback((value: T | null) => {
    for (const ref of refs) {
      setRef(ref, value);
    }
    // eslint-disable-next-line react/use-memo -- Variadic ref dependencies preserve detach/attach semantics.
  }, refs);
}
