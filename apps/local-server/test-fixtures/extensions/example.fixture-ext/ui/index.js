// Synthetic fixture UI bundle (ADR 0016). It imports React the way a built extension does: as
// bare externals that Studio maps to its own copy. Styles are scoped to the view's root element.
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useState } from 'react';

const CSS = `
.fixture-ext-root { display: grid; gap: 12px; padding: 24px; color: var(--wb-ink); max-width: 720px; }
.fixture-ext-root h2 { font-size: 18px; font-weight: 600; margin: 0; }
.fixture-ext-root p { margin: 0; color: var(--wb-muted); font-size: 13px; }
.fixture-ext-root pre { margin: 0; padding: 12px; border-radius: var(--wb-radius); border: 1px solid var(--wb-line); background: var(--wb-well); font-size: 12px; white-space: pre-wrap; }
.fixture-ext-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
`;

export default function defineFixtureUi(host) {
  host.registerMessages('en', {
    title: 'Fixture extension',
    lead: 'A synthetic code extension. Its server answered:',
    count: 'Clicked {count} times',
    crashView: 'Crash this view',
    crashServer: 'Crash the server',
  });
  host.registerMessages('es', {
    title: 'Extensión de prueba',
    lead: 'Una extensión de código sintética. Su servidor respondió:',
    count: '{count} clics',
    crashView: 'Romper esta vista',
    crashServer: 'Romper el servidor',
  });
  const { Button } = host.ui;

  function Main() {
    const [hello, setHello] = useState(null);
    const [count, setCount] = useState(0);
    const [crashed, setCrashed] = useState(false);
    useEffect(() => {
      host.api.json('hello').then(setHello, (error) => setHello({ error: String(error) }));
    }, []);
    if (crashed) throw new Error('The fixture view crashed on purpose.');
    return jsxs('section', {
      className: 'fixture-ext-root',
      'data-testid': 'fixture-ext-view',
      children: [
        jsx('style', { children: CSS }),
        jsx('h2', { children: host.t('title') }),
        jsx('p', { children: host.t('lead') }),
        jsx('pre', { children: hello ? JSON.stringify(hello, null, 2) : '…' }),
        jsxs('div', {
          className: 'fixture-ext-row',
          children: [
            jsx(Button, {
              type: 'button',
              variant: 'secondary',
              onClick: () => setCount((value) => value + 1),
              children: host.t('count', { count }),
            }),
            jsx(Button, {
              type: 'button',
              variant: 'secondary',
              onClick: () => setCrashed(true),
              children: host.t('crashView'),
            }),
            jsx(Button, {
              type: 'button',
              variant: 'secondary',
              onClick: () => void host.api.fetch('crash', { method: 'POST' }),
              children: host.t('crashServer'),
            }),
          ],
        }),
      ],
    });
  }

  return { views: { main: Main } };
}
