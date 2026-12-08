import * as React from 'react';

/**
 * A ref that always holds the latest `value`, for callbacks and effects that must not re-run
 * when it changes. It updates in an insertion effect, so render stays pure and every layout
 * effect, effect, and event handler after the commit reads the new value.
 */
export function useLatest<T>(value: T) {
  const ref = React.useRef(value);
  React.useInsertionEffect(() => {
    ref.current = value;
  });
  return ref;
}
