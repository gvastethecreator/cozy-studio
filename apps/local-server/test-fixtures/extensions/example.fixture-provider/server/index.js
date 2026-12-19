// Only the fixture transport handles this synthetic destination.
export default async function defineServer(ctx) {
  const outside = await ctx.credentials.status('key').then(
    () => true,
    () => false,
  );
  return {
    providers: {
      [ctx.id + '/image']: {
        async execute(input, signal) {
          if (outside || signal.aborted || 'job' in input || 'workspaceId' in input)
            throw new Error('Invalid execution scope.');
          const status = await ctx.credentials.status('key');
          if (!status.configured || 'value' in status) throw new Error('Invalid status.');
          ctx.log.info('Never forward provider logs');
          const response = await ctx.credentials.fetch('key', {
            method: 'POST',
            url: 'https://api.fixture.example/v1/images/create',
            body: JSON.stringify({ prompt: input.prompt }),
          });
          if (signal.aborted || response.status !== 200) throw new Error('Invalid response.');
          // The synthetic broker supplies the same cube as dry_run.
          if (input.task === 'model_generate')
            return {
              image: input.references[0].bytes,
              model: { format: 'glb', bytes: response.body },
            };
          return response.body;
        },
      },
    },
  };
}
