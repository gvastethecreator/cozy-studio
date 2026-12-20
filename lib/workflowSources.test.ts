import { afterEach, expect, it, vi } from 'vitest';
import { workflowPixelScope } from './workflowSources';

afterEach(() => vi.unstubAllGlobals());

it('limits reads to a live selection and rejects a changed workspace before loading bytes', async () => {
  const source = {
    id: 'selected',
    catalogImageId: 'sample',
    dataUrl: '',
    name: 'Test',
    strength: 1,
  };
  const entry = { id: 'sample', workspaceId: 'other', publicUrl: '/library/sample.png' };
  const fetch = vi.fn(async () => Response.json(entry));
  vi.stubGlobal('fetch', fetch);
  let enabled = true;
  const scope = workflowPixelScope(source, undefined, 'here', () => enabled);
  const { input, guide } = scope.pixels;
  expect(guide).toBeUndefined();
  expect(input.id).not.toContain(source.id);
  const revoke = scope.activate();
  await expect(input.read({ maxEdge: 8193 })).rejects.toThrow(TypeError);
  await expect(input.read({ signal: AbortSignal.abort() })).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(fetch).not.toHaveBeenCalled();
  await expect(input.read()).rejects.toThrow('Source image unavailable');
  expect(fetch).toHaveBeenCalledTimes(1);

  entry.workspaceId = 'here';
  const pending = input.read();
  revoke();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await expect(input.read()).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(2);
  const next = workflowPixelScope(source, undefined, 'here', () => enabled);
  expect(next.pixels.input.id).not.toBe(input.id);
  next.activate();
  enabled = false;
  await expect(next.pixels.input.read()).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(2);
});
