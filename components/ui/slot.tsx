import * as React from 'react';

type AnyProps = Record<string, unknown>;

function composeRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return (value: T) => {
    for (const ref of refs) {
      if (!ref) {
        continue;
      }

      if (typeof ref === 'function') {
        ref(value);
      } else {
        (ref as React.MutableRefObject<T | null>).current = value;
      }
    }
  };
}

function mergeProps(slotProps: AnyProps, childProps: AnyProps) {
  const result: AnyProps = { ...slotProps, ...childProps };

  for (const key of Object.keys(slotProps)) {
    const slotValue = slotProps[key];
    const childValue = childProps[key];

    if (
      /^on[A-Z]/.test(key) &&
      typeof slotValue === 'function' &&
      typeof childValue === 'function'
    ) {
      result[key] = (...args: unknown[]) => {
        (childValue as (...args: unknown[]) => void)(...args);
        (slotValue as (...args: unknown[]) => void)(...args);
      };
      continue;
    }

    if (key === 'className') {
      result[key] = [slotValue, childValue].filter(Boolean).join(' ');
      continue;
    }

    if (key === 'style' && slotValue && childValue) {
      result[key] = { ...(slotValue as object), ...(childValue as object) };
    }
  }

  return result;
}

type SlotProps = React.HTMLAttributes<HTMLElement> & {
  children?: React.ReactNode;
};

const Slot = React.forwardRef<HTMLElement, SlotProps>(({ children, ...props }, forwardedRef) => {
  if (!React.isValidElement(children)) {
    return null;
  }

  const childElement = React.Children.only(children) as React.ReactElement<AnyProps>;
  const childProps = childElement.props ?? {};
  const mergedProps = mergeProps(props, childProps);
  const childRef = (childElement as unknown as { ref?: React.Ref<HTMLElement> }).ref;

  return React.cloneElement(childElement, {
    ...mergedProps,
    ref: composeRefs(forwardedRef, childRef),
  });
});

Slot.displayName = 'Slot';

export { Slot };
