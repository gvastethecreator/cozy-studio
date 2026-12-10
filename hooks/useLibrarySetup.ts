import { useCallback, useState } from 'react';

import type { EditableStudioSettingsPatch, OnboardingStageId } from '../packages/shared/src';
import {
  appendOnboardingLogLine,
  onboardingLogLineFromStage,
  onboardingLogLineFromSystemLog,
  type OnboardingLogLine,
} from '../lib/onboardingEventLog';
import { buildInAppSetupRequest } from '../lib/onboardingInAppSetup';
import { runOnboardingSetup } from '../services/studio-api/runtime';
import { createStudioEventStream } from '../services/studioEventSource';

export interface LibrarySetupInput {
  libraryPath: string;
  /** Empty keeps the images folder Studio already uses. */
  imagesPath: string;
  confirmCloudSync: boolean;
}

interface LibrarySetupRun {
  status: 'idle' | 'running' | 'failed';
  stage: OnboardingStageId | null;
  log: OnboardingLogLine[];
  error: string | null;
}

const IDLE: LibrarySetupRun = { status: 'idle', stage: null, log: [], error: null };

/** Creates the Studio Library for the guided setup and follows its stages while it runs. */
export function useLibrarySetup({
  apiBase,
  saveSettings,
  refresh,
}: {
  apiBase: string;
  saveSettings: (patch: EditableStudioSettingsPatch) => Promise<boolean>;
  refresh: () => Promise<void>;
}) {
  const [run, setRun] = useState<LibrarySetupRun>(IDLE);

  const create = useCallback(
    async ({ libraryPath, imagesPath, confirmCloudSync }: LibrarySetupInput) => {
      setRun({ ...IDLE, status: 'running' });
      const stream = createStudioEventStream(apiBase);
      stream.onOnboardingStage((payload) =>
        setRun((current) => ({
          ...current,
          stage: payload.stage,
          log: appendOnboardingLogLine(current.log, onboardingLogLineFromStage(payload)),
        })),
      );
      stream.onLogAdded((entry) => {
        const line = onboardingLogLineFromSystemLog(entry);
        if (!line) return;
        setRun((current) => ({ ...current, log: appendOnboardingLogLine(current.log, line) }));
      });
      try {
        await runOnboardingSetup(
          buildInAppSetupRequest({ consent: true, libraryPath, confirmCloudSync }),
        );
        if (imagesPath) await saveSettings({ outputDirectory: imagesPath });
        await refresh();
        setRun((current) => ({ ...current, status: 'idle', stage: null }));
      } catch (cause) {
        setRun((current) => ({
          ...current,
          status: 'failed',
          error: cause instanceof Error ? cause.message : String(cause),
        }));
      } finally {
        stream.close();
      }
    },
    [apiBase, refresh, saveSettings],
  );

  return { ...run, create };
}
