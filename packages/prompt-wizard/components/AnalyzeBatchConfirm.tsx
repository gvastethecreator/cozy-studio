import React from 'react';
import { useT } from '../../../lib/i18n';
import { selectedAnalysisProviderId } from '../domain/analysis/providers';
import { analyzeCatalogImages, MAX_ANALYSIS_BATCH } from '../store/analysisQueue';
import { analysisProviderName } from '../store/providerName';
import { useSettingsStore } from '../store/settingsStore';
import { useProviderCapabilities } from './AnalysisClientsSettings';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * Library "Analyze in Prompt Wizard" for several images. It names the count and the agent
 * before anything runs, because each analysis uses the agent's account.
 */
export const AnalyzeBatchConfirm: React.FC<{
  imageIds: readonly string[];
  onClose: () => void;
}> = ({ imageIds, onClose }) => {
  const { t } = useT();
  const capabilities = useProviderCapabilities();
  const defaultAgent = useSettingsStore((state) => state.globalSettings.analysisProviderId);
  const agent = analysisProviderName(selectedAnalysisProviderId(defaultAgent), capabilities);
  const total = new Set(imageIds).size;
  const count = Math.min(total, MAX_ANALYSIS_BATCH);
  return (
    <ConfirmDialog
      title={t('promptWizard.analysis.batch.title', { count })}
      body={
        <>
          {t('promptWizard.analysis.batch.body', { count, agent })}
          {total > count && ` ${t('promptWizard.analysis.batch.capped', { max: count, total })}`}
        </>
      }
      confirmLabel={t('promptWizard.analysis.batch.confirm', { count })}
      onConfirm={() => void analyzeCatalogImages(imageIds)}
      onClose={onClose}
    />
  );
};
