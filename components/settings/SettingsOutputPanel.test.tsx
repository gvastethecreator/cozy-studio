/** @vitest-environment jsdom */
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { createInitialStudioSettingsFormState } from '../../lib/studioSettingsForm';
import { SettingsOutputPanel } from './SettingsOutputPanel';

afterEach(cleanup);

it('opens custom editors without changing saved values and exposes invalid filenames', () => {
  function Settings() {
    const [value, onChange] = useState(createInitialStudioSettingsFormState);
    return <SettingsOutputPanel value={value} onChange={onChange} libraryDir="D:/Library" />;
  }
  render(<Settings />);
  const filename = screen.getByRole('textbox', {
    name: 'File name template',
    hidden: true,
  }) as HTMLInputElement;
  const initialName = filename.value;
  const workspaceFolders = screen.getByRole('switch', {
    name: 'Use workspace as the top folder',
  });
  expect(workspaceFolders.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(screen.getByRole('combobox', { name: 'Output folder preset' }));
  fireEvent.click(screen.getByRole('option', { name: 'Date / Provider / Workflow' }));
  fireEvent.click(workspaceFolders);
  expect(workspaceFolders.getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('combobox', { name: 'Folder level 1' }).textContent).toMatch(
    /workspace/i,
  );
  expect(screen.getByRole('status').textContent).toContain('/outputs/my-workspace/');
  expect(filename.value).toBe(initialName);
  fireEvent.click(workspaceFolders);
  expect(workspaceFolders.getAttribute('aria-checked')).toBe('false');
  expect(screen.getByRole('combobox', { name: 'Output folder preset' }).textContent).toContain(
    'Date / Provider / Workflow',
  );
  expect(filename.value).toBe(initialName);
  expect(filename.closest('details')?.open).toBe(false);
  fireEvent.click(screen.getByRole('combobox', { name: 'Filename preset' }));
  fireEvent.click(screen.getByRole('option', { name: 'Custom template' }));
  expect(filename.closest('details')?.open).toBe(true);
  expect(filename.value).toBe(initialName);
  fireEvent.click(screen.getByRole('combobox', { name: 'Output folder preset' }));
  fireEvent.click(screen.getByRole('option', { name: 'Custom order' }));
  expect(screen.getByLabelText('Folder levels').closest('details')?.open).toBe(true);
  fireEvent.change(filename, { target: { value: '{unknown}' } });
  expect(filename.getAttribute('aria-invalid')).toBe('true');
  expect(filename.getAttribute('aria-describedby')).toContain('output-filename-error');
  expect(screen.getByRole('alert').textContent).toBeTruthy();
  fireEvent.click(screen.getByRole('combobox', { name: 'Filename preset' }));
  fireEvent.click(screen.getByRole('option', { name: 'Job ID' }));
  expect(filename.value).toBe('{jobId}');
  expect(filename.closest('details')?.open).toBe(false);
  expect(screen.queryByRole('alert')).toBeNull();
});
