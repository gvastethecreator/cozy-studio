// Bound the decoded images in memory even when a pack contains hundreds of cards.
export function stylePackCardCheck(unreadable: (name: string) => Error) {
  const cards: { name: string; bytes: Buffer }[] = [];
  async function flush() {
    if (!cards.length) return;
    const { authoringSharp } = await import('./sharpAuthoringAdapter');
    await Promise.all(
      cards.splice(0).map(async ({ name, bytes }) => {
        try {
          await authoringSharp(bytes).resize(1, 1).raw().toBuffer();
        } catch {
          throw unreadable(name);
        }
      }),
    );
  }
  return {
    async add(name: string, bytes: Buffer) {
      cards.push({ name, bytes });
      if (cards.length === 4) await flush();
    },
    flush,
  };
}
