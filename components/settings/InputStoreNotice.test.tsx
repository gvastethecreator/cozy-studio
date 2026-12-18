/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { InputStoreNotice } from './InputStoreNotice';

afterEach(cleanup);

it('shows the load error even when the status could not be read', () => {
  const retry = vi.fn();
  render(
    <InputStoreNotice
      status={null}
      moving={false}
      disabled={false}
      onRetry={retry}
      result={null}
      error="Unable to read the input store"
      onMove={() => {}}
      onDismissResult={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert').textContent).toContain('Unable to read the input store');
});
