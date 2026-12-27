import { parentPort, workerData } from 'node:worker_threads';
import { runProbeProcess, type CliProbeOptions } from './cliProbe';

const { command, args, options } = workerData as {
  command: string;
  args: string[];
  options: CliProbeOptions;
};

// Let the worker drain any pending process-tree cleanup after reporting a timeout.
parentPort!.postMessage(await runProbeProcess(command, args, options));
