import { Cause, Context, Effect, Exit, Layer, ManagedRuntime } from 'effect';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import type { VisualProviderDescriptor } from '../../domain/analysis/providers';

interface VisualOperations {
  analyze: (request: VisualAnalysisRequest, options: { signal: AbortSignal }) => Promise<unknown>;
  inspect: (options: { signal: AbortSignal }) => Promise<VisualProviderDescriptor[]>;
}

class VisualProviders extends Context.Service<VisualProviders, VisualOperations>()(
  'prompt-wizard/VisualProviders',
) {}

// Native clients must finish cleanup before interruption releases their execution slot.
function nativeOperation<A>(operation: (signal: AbortSignal) => Promise<A>) {
  return Effect.callback<A, unknown>((resume, signal) => {
    const pending = Promise.resolve().then(() => operation(signal));
    pending.then(
      (value) => resume(Effect.succeed(value)),
      (error: unknown) => resume(Effect.fail(error)),
    );
    return Effect.promise(() =>
      pending.then(
        () => undefined,
        () => undefined,
      ),
    );
  });
}

export class VisualAnalysisRuntime {
  private readonly runtime;

  constructor(operations: VisualOperations) {
    this.runtime = ManagedRuntime.make(Layer.succeed(VisualProviders, operations));
  }

  analyze(request: VisualAnalysisRequest, signal: AbortSignal): Promise<unknown> {
    return this.run(
      Effect.flatMap(VisualProviders, (providers) =>
        nativeOperation((signal) => providers.analyze(request, { signal })),
      ),
      signal,
    );
  }

  inspect(signal: AbortSignal): Promise<VisualProviderDescriptor[]> {
    return this.run(
      Effect.flatMap(VisualProviders, (providers) =>
        nativeOperation((signal) => providers.inspect({ signal })),
      ),
      signal,
    );
  }

  private async run<A>(
    operation: Effect.Effect<A, unknown, VisualProviders>,
    signal: AbortSignal,
  ): Promise<A> {
    const exit = await this.runtime.runPromiseExit(operation, { signal });
    if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
    return exit.value;
  }

  close(): Promise<void> {
    return this.runtime.dispose();
  }
}
