import { useState } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { inAppSetupCanSubmit, resolveInAppSetupDraftPath } from '../../../lib/onboardingInAppSetup';
import { imagesFolderOf } from '../../../lib/onboardingSteps';
import {
  detectCloudSyncLibraryPath,
  ONBOARDING_BUN_INSTALL_URL,
} from '../../../packages/shared/src/onboardingContracts';
import { FolderPicker } from '../../FolderPicker';
import { Disclosure, Note, Spinner, StepFrame } from '../ui';

function FolderRow({
  label,
  hint,
  path,
  children,
}: {
  label: string;
  hint: string;
  path: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="ob-card">
      <div className="ob-title">{label}</div>
      <div className="ob-sub">{hint}</div>
      <div className="ob-path">{path}</div>
      {children}
    </div>
  );
}

export function LibraryStep({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const { probe, settings, librarySetup } = controller;
  const isReady = controller.model.steps.library.state === 'done';
  const isRunning = librarySetup.status === 'running';
  const bunMissing = probe?.primaryCta === 'open_bun_install';
  const defaultDataPath = resolveInAppSetupDraftPath(probe);
  const [dataDraft, setDataDraft] = useState<string | null>(null);
  const [imagesDraft, setImagesDraft] = useState<string | null>(null);
  const [cloudConfirmed, setCloudConfirmed] = useState(false);
  const dataPath = dataDraft ?? defaultDataPath;
  const imagesPath = imagesDraft ?? imagesFolderOf(settings, dataPath || null);
  const cloudProvider = isReady ? null : detectCloudSyncLibraryPath(dataPath);

  const imagesRow = (
    <FolderRow
      label={t('onboarding.library.images')}
      hint={t('onboarding.library.imagesHint')}
      path={imagesPath}
    >
      {isRunning ? null : (
        <FolderPicker
          purpose="images"
          value={imagesPath}
          onPick={(path) => {
            setImagesDraft(path);
            // A ready Library takes the new folder at once; otherwise setup saves it.
            if (isReady) void controller.saveSettings({ outputDirectory: path });
          }}
        />
      )}
    </FolderRow>
  );

  const create = () =>
    void librarySetup.create({
      libraryPath: dataPath,
      imagesPath: imagesDraft ?? '',
      confirmCloudSync: cloudConfirmed,
    });

  const stageIndex =
    librarySetup.stage === 'init_library' ? 1 : librarySetup.stage === 'install_deps' ? 2 : 0;
  const stages = [
    t('onboarding.library.st1'),
    t('onboarding.library.st2'),
    t('onboarding.library.st3'),
  ];

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.library.title')}
      lede={t('onboarding.library.lede')}
      hint={isReady ? undefined : t('onboarding.library.consent')}
      primary={
        isReady
          ? { label: t('onboarding.continue'), onClick: () => controller.advance('done') }
          : {
              label:
                librarySetup.status === 'failed'
                  ? t('onboarding.library.retry')
                  : t('onboarding.library.create'),
              onClick: create,
              disabled:
                isRunning ||
                bunMissing ||
                !inAppSetupCanSubmit({
                  consent: true,
                  libraryPath: dataPath,
                  confirmCloudSync: cloudConfirmed,
                }),
            }
      }
    >
      {isReady ? (
        <Note tone="ok" role="status">
          <strong>{t('onboarding.library.ready')}</strong> {t('onboarding.library.readyHint')}
        </Note>
      ) : null}
      {bunMissing && !isReady ? (
        <Note tone="warn" role="alert">
          {t('onboarding.library.bunMissing')}{' '}
          <a href={ONBOARDING_BUN_INSTALL_URL} target="_blank" rel="noreferrer">
            {t('onboarding.library.installBun')}
          </a>
        </Note>
      ) : null}

      {imagesRow}

      <Disclosure
        key={cloudProvider ? 'cloud' : 'default'}
        label={t('onboarding.library.where')}
        open={cloudProvider ? true : undefined}
      >
        <FolderRow
          label={t('onboarding.library.data')}
          hint={t('onboarding.library.dataHint')}
          path={isReady ? (controller.health?.libraryDir ?? defaultDataPath) : dataPath}
        >
          {isReady || isRunning ? null : (
            <FolderPicker
              purpose="studio-data"
              value={dataPath}
              onPick={(path) => {
                setDataDraft(path);
                setCloudConfirmed(false);
              }}
            />
          )}
        </FolderRow>
        {cloudProvider ? (
          <Note tone="warn">
            <p>{t('onboarding.library.cloud', { provider: cloudProvider })}</p>
            <label className="ob-check">
              <Checkbox checked={cloudConfirmed} onCheckedChange={setCloudConfirmed} />
              {t('onboarding.library.cloudOk')}
            </label>
          </Note>
        ) : null}
      </Disclosure>

      {isRunning ? (
        <ol className="ob-stages" role="status">
          {stages.map((label, index) => (
            <li
              key={label}
              data-state={index < stageIndex ? 'done' : index === stageIndex ? 'now' : 'next'}
            >
              {index === stageIndex ? (
                <Spinner />
              ) : (
                <span aria-hidden="true">{index < stageIndex ? '✓' : '·'}</span>
              )}
              {label}
            </li>
          ))}
        </ol>
      ) : null}
      {librarySetup.status === 'failed' && librarySetup.error ? (
        <Note tone="bad" role="alert">
          {t('onboarding.library.err', { reason: librarySetup.error })}
        </Note>
      ) : null}
      {librarySetup.log.length > 0 ? (
        <Disclosure label={t('onboarding.details')}>
          <ul className="ob-log">
            {librarySetup.log.map((line) => (
              <li key={line.id}>{line.text}</li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </StepFrame>
  );
}
