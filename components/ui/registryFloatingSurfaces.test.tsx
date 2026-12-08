/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from './menu';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

afterEach(cleanup);
describe('Registry floating surfaces', () => {
  it('demand-mounts options, navigates, closes and returns focus to the trigger', async () => {
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem>Square</MenuItem>
          <MenuItem>Portrait</MenuItem>
          <MenuItem>Landscape</MenuItem>
        </MenuContent>
      </Menu>,
    );
    const trigger = screen.getByRole('button', { name: 'Actions' });
    expect(screen.queryByRole('menu')).toBeNull();
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(trigger);
    const menu = await screen.findByRole('menu');
    expect(menu.getAttribute('popover')).toBe('manual');
    const first = screen.getByRole('menuitem', { name: 'Square' });
    await waitFor(() => expect(document.activeElement).toBe(first));
    fireEvent.keyDown(first, { key: 'End' });
    const last = screen.getByRole('menuitem', { name: 'Landscape' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Escape' });
    await waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });
  it('keeps the parent menu open while a submenu is used', async () => {
    render(
      <Menu defaultOpen modal={false}>
        <MenuContent aria-label="Parent">
          <MenuSub>
            <MenuSubTrigger>More</MenuSubTrigger>
            <MenuSubContent aria-label="Child">
              <MenuItem closeOnSelect={false}>Delete</MenuItem>
            </MenuSubContent>
          </MenuSub>
        </MenuContent>
      </Menu>,
    );
    const item = await screen.findByRole('menuitem', { name: 'More' });
    item.focus();
    fireEvent.keyDown(item, { key: 'ArrowRight' });
    const child = await screen.findByRole('menu', { name: 'Child' });
    expect(child).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByRole('menu', { name: 'Parent' })).toBeTruthy();
  });
  it('focuses a popover field and returns focus on Escape', async () => {
    render(
      <Popover>
        <PopoverTrigger>Display options</PopoverTrigger>
        <PopoverContent initialFocus="select">
          <select aria-label="Sort">
            <option>Source</option>
          </select>
        </PopoverContent>
      </Popover>,
    );
    const trigger = screen.getByRole('button', { name: 'Display options' });
    trigger.focus();
    fireEvent.click(trigger);
    const field = await screen.findByRole('combobox', { name: 'Sort' });
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.keyDown(field, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
