// Synthetic fixture code extension (API 1.5.0). Plain JavaScript with no dependencies. It reads
// wildcard lists and helpers through ctx, by id and by match, and contributes a postcard workflow
// whose default helper is its own `postcard-briefs`.

const HELPER_ID = 'example.fixture-prompts:postcard-briefs';
const RECIPE_ID = 'example.fixture-prompts/postcard';

function buildPostcardSpec(input) {
  const greeting = input.params.greeting || 'Greetings';
  return {
    task: 'image_generate',
    prompt: `${input.prompt}\nPostcard with the words "${greeting}" across the top.`,
    negativePrompt: input.negativePrompt,
  };
}

export default function defineFixturePromptsServer(ctx) {
  const json = (value, status = 200) => Response.json(value, { status });
  const refused = (error) => json({ code: error.code, message: error.message }, 400);
  return {
    routes: {
      async fetch(request) {
        const url = new URL(request.url);
        try {
          switch (url.pathname) {
            case '/helper-by-id':
              return json(await ctx.helpers.get(url.searchParams.get('id') || HELPER_ID));
            case '/helper-by-match':
              return json(await ctx.helpers.match({ recipeId: RECIPE_ID }));
            case '/helper-context':
              return json(
                await ctx.helpers.context({ context: { recipeId: RECIPE_ID }, budget: 400 }),
              );
            case '/missing':
              return json(await ctx.helpers.get('example.fixture-prompts:missing'));
            case '/wildcards': {
              const search = await ctx.wildcards.search({ q: 'postcard' });
              const page = await ctx.wildcards.get('example.fixture-prompts:postcards/places', {
                limit: 2,
              });
              const roll = await ctx.wildcards.resolve(
                '@{postcards/places} under @{postcards/weather}',
                {
                  seed: 7,
                  count: 2,
                },
              );
              return json({ search, page, roll });
            }
            default:
              return json({ error: 'not found' }, 404);
          }
        } catch (error) {
          return refused(error);
        }
      },
    },
    workflows: {
      [RECIPE_ID]: { buildSpec: buildPostcardSpec },
    },
  };
}
