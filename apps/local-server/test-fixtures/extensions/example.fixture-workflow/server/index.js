// Synthetic fixture workflow extension (ADR 0019). Plain JavaScript with no dependencies, so it
// runs as a built bundle would. `buildSpec` is pure: it answers the workflow's part of a spec, and
// `fixtureAnswer` makes it answer a spec Studio must refuse, or throw.

function buildPosterSpec(input) {
  const { mood, columns, fixtureAnswer } = input.params;
  if (fixtureAnswer === 'throw') throw new Error('The fixture was asked to fail.');
  const edit = input.task === 'image_edit' && input.references.length > 0;
  const contribution = {
    task: edit ? 'image_edit' : 'image_generate',
    prompt: `${input.prompt}\nPoster layout with ${columns} column${columns === 1 ? '' : 's'}.`,
    negativePrompt: input.negativePrompt,
    directives: {
      protocol: 'recipe-provider-directives/v1',
      recipeId: input.recipeId,
      title: 'Fixture Poster',
      sections: [
        {
          title: 'Poster',
          directives: [
            { label: 'Mood', value: mood },
            { label: 'Columns', value: String(columns) },
          ],
        },
      ],
    },
    quality: { constraints: ['Keep a clear title area at the top.'] },
    references: input.references.map((_reference, index) => ({
      role: edit && index === 0 ? 'input' : 'reference',
      instruction: edit && index === 0 ? 'Edit this image into a poster.' : 'Match its palette.',
    })),
  };
  // A workflow never picks a provider; Studio must refuse this answer.
  if (fixtureAnswer === 'overreach') return { ...contribution, providerId: 'codex' };
  return contribution;
}

export default function defineFixtureWorkflowServer(ctx) {
  const accepted = [];
  const settled = [];
  const runs = {
    validateDispatch: ({ runId }) => (runId === 'closed' ? 'Run closed.' : null),
    onJobsAccepted: (jobs) => accepted.push(...jobs),
    onJobSettled(job) {
      settled.push(job);
      return true;
    },
  };
  return {
    tools: {
      fixture_capture: async ({ file }) => {
        await ctx.outputs.capture({ file });
        try {
          await ctx.outputs.capture({ file });
        } catch (error) {
          if (error.code === 'permission_denied')
            return { privateText: 'Never returned by Studio' };
          throw error;
        }
        throw new Error('A second capture was accepted.');
      },
      fixture_submit: () => ctx.jobs.submit(),
    },
    routes: {
      async fetch(request) {
        if (request.method === 'POST') {
          const image = await ctx.images.process({
            op: 'encode',
            format: 'png',
            source: { width: 1, height: 1, rgba: new Uint8Array([255, 0, 0, 255]) },
          });
          return Response.json({ file: image.file });
        }
        const workspaceId = new URL(request.url).searchParams.get('space') ?? 'default';
        const page = await ctx.jobs.list({
          workspaceId,
          recipeId: 'example.fixture-workflow/poster',
          runId: 'sample',
        });
        return Response.json({ accepted, settled, page });
      },
    },
    workflows: {
      'example.fixture-workflow/model': {
        buildSpec(input) {
          return {
            task: 'model_generate',
            prompt: input.prompt,
            references: [{ role: 'input', instruction: 'Use this picture as the model source.' }],
            directives: {
              protocol: 'recipe-provider-directives/v1',
              recipeId: input.recipeId,
              title: 'Fixture Model',
              sections: [{ title: 'Geometry', directives: [{ label: 'Shape', value: 'Cube' }] }],
            },
          };
        },
      },
      'example.fixture-workflow/poster': { buildSpec: buildPosterSpec, runs },
    },
  };
}
