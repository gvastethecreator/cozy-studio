import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const stubSourcePath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'visualFixtureStub.cs',
);

let stubPromise: Promise<string> | undefined;

const compileWindowsStub = async (): Promise<string> => {
  const sourceText = await readFile(stubSourcePath, 'utf8');
  const csc = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  );
  const directory = path.join(tmpdir(), 'prompt-wizard-visual-fixture-stub');
  await mkdir(directory, { recursive: true });
  const hash = createHash('sha256').update(sourceText).digest('hex').slice(0, 16);
  const executable = path.join(directory, `stub-${hash}.exe`);
  try {
    await readFile(executable);
    return executable;
  } catch {
    /* compile the stub once */
  }
  const source = path.join(directory, `stub-${hash}.cs`);
  await writeFile(source, sourceText);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      csc,
      ['/nologo', '/optimize+', '/target:exe', `/out:${executable}`, source],
      { stdio: 'pipe', windowsHide: true },
    );
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.once('error', reject);
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error(stderr || `csc exited ${code}`)),
    );
  });
  return executable;
};

/** A native executable the visual runner can spawn. The body is plain Node. */
export const installVisualFixture = async (
  directory: string,
  name: string,
  script: string,
): Promise<string> => {
  if (process.platform !== 'win32') {
    const file = path.join(directory, name);
    await writeFile(file, `#!${process.execPath}\n${script}`, { mode: 0o700 });
    await chmod(file, 0o700);
    return file;
  }
  stubPromise ??= compileWindowsStub();
  const executable = path.join(directory, `${name}.exe`);
  await copyFile(await stubPromise, executable);
  await writeFile(path.join(directory, `${name}.cjs`), script);
  await writeFile(path.join(directory, `${name}.nodepath`), process.execPath);
  return executable;
};
