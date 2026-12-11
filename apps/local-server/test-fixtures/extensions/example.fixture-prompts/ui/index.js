// Synthetic fixture UI bundle (API 1.5.0). It lists the helpers that match its own workflow
// through host.helpers, which needs the `helpers.read` permission.
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useState } from 'react';

const CSS = `
.fixture-prompts-root { display: grid; gap: 12px; padding: 24px; color: var(--wb-ink); max-width: 720px; }
.fixture-prompts-root h2 { font-size: 18px; font-weight: 600; margin: 0; }
.fixture-prompts-root ul { margin: 0; padding-left: 18px; font-size: 13px; }
`;

export default function defineFixturePromptsUi(host) {
  host.registerMessages('en', { title: 'Fixture prompts', none: 'No helper matched.' });
  host.registerMessages('es', { title: 'Prompts de prueba', none: 'Ninguna guía coincide.' });

  function Main() {
    const [matches, setMatches] = useState(null);
    useEffect(() => {
      host.helpers
        .match({ recipeId: 'example.fixture-prompts/postcard' })
        .then(setMatches, (error) => setMatches({ error: String(error) }));
    }, []);
    const items = Array.isArray(matches) ? matches : [];
    return jsxs('section', {
      className: 'fixture-prompts-root',
      'data-testid': 'fixture-prompts-view',
      children: [
        jsx('style', { children: CSS }),
        jsx('h2', { children: host.t('title') }),
        matches && !Array.isArray(matches)
          ? jsx('p', { children: matches.error })
          : items.length
            ? jsx('ul', {
                children: items.map((item) =>
                  jsx('li', { children: `${item.title} (${item.match.reason})` }, item.id),
                ),
              })
            : jsx('p', { children: host.t('none') }),
      ],
    });
  }

  return { views: { main: Main } };
}
