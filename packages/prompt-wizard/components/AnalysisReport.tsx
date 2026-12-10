import React, { useId } from 'react';
import { useT } from '../../../lib/i18n';
import { useCurrentSessionSelect } from '../store/currentSession';
import type { SceneComposition, VisualAnalysis } from '../types';
import { IconChevronDown } from './Icons';
import { ComparisonView } from './CompareWithReference';
import { CopyButton, MarkdownRenderer } from './MarkdownRenderer';

const Section: React.FC<{
  title: string;
  copyText?: string;
  children: React.ReactNode;
}> = ({ title, copyText, children }) => {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="border-t border-app-line pt-5 first:border-0 first:pt-0"
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <h4 id={id} className="text-sm font-semibold text-app-text">
          {title}
        </h4>
        {copyText && <CopyButton text={copyText} label={title} />}
      </header>
      {children}
    </section>
  );
};

/**
 * The written report: the agent's text in the UI font with headings of any level and a copy
 * button per section, the scene, the style suffix and the language review. Palette, light, camera
 * and materials live in the technical sheet right above. "Save as style" opens first.
 */
export const AnalysisReport = React.memo<{
  content: string;
  visualAnalysis?: VisualAnalysis;
  sceneComposition?: SceneComposition;
}>(function AnalysisReport({ content, visualAnalysis, sceneComposition }) {
  const { t } = useT();
  const media = useCurrentSessionSelect((session) => session?.media);
  const measured = useCurrentSessionSelect((session) => session?.measured);
  const thinkingProcess = useCurrentSessionSelect((session) => session?.thinkingProcess);
  const compared = useCurrentSessionSelect((session) =>
    (session?.results ?? []).filter((result) => result.comparison),
  );
  const { sceneGraph, antiSlop, extractedStyle } = visualAnalysis ?? {};
  const technicalJson = visualAnalysis
    ? JSON.stringify({ ...visualAnalysis, sceneComposition }, null, 2)
    : '';

  return (
    <div className="w-full space-y-5">
      {content.trim() && (
        <Section title={t('promptWizard.report.description')} copyText={content.trim()}>
          <MarkdownRenderer content={content} copySections />
        </Section>
      )}

      {sceneGraph && (
        <Section title={t('promptWizard.report.scene')} copyText={sceneGraph.summary}>
          <p className="mb-3 text-sm leading-relaxed text-app-text">{sceneGraph.summary}</p>
          {sceneGraph.nodes.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {sceneGraph.nodes.slice(0, 16).map((node) => (
                <li
                  key={node.id || node.label}
                  title={node.description}
                  className="rounded-md border border-app-line px-2 py-1 text-xs text-app-text"
                >
                  {node.label}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {compared.length > 0 && (
        <Section title={t('promptWizard.compare.report.title')}>
          <p className="mb-3 text-xs text-app-muted">{t('promptWizard.compare.report.hint')}</p>
          <ul className="space-y-4">
            {compared.map((result) => (
              <li key={result.id} className="space-y-2">
                <h5 className="text-xs font-semibold text-app-text">
                  {t('promptWizard.compare.report.prompt', { title: result.title })}
                </h5>
                <ComparisonView comparison={result.comparison!} media={media} measured={measured} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {extractedStyle?.magic_prompt_suffix && (
        <Section
          title={t('promptWizard.report.styleSuffix')}
          copyText={extractedStyle.magic_prompt_suffix}
        >
          <p className="text-sm leading-relaxed text-app-text">
            {extractedStyle.magic_prompt_suffix}
          </p>
          <p className="mt-2 text-xs text-app-muted">{t('promptWizard.report.styleSuffixHint')}</p>
        </Section>
      )}

      {antiSlop && (
        <details className="group border-t border-app-line pt-4 text-sm">
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-app-text">
            {t('promptWizard.report.languageReview', { score: antiSlop.score })}
            <IconChevronDown
              className="size-4 text-app-muted transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <p className="my-3 text-xs text-app-muted">
            {t('promptWizard.report.languageReviewHint')}
          </p>
          {antiSlop.flags?.length > 0 && (
            <ul className="space-y-2">
              {antiSlop.flags.map((flag) => (
                <li key={`${flag.issue}:${flag.antidote}`} className="text-sm leading-relaxed">
                  <span className="font-medium text-app-warning">{flag.issue}</span>
                  <span className="block text-app-muted">
                    {t('promptWizard.report.languageFix', { fix: flag.antidote })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      {thinkingProcess && (
        <details className="group border-t border-app-line pt-4 text-sm">
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-app-text">
            {t('promptWizard.report.reasoning')}
            <IconChevronDown
              className="size-4 text-app-muted transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <p className="mt-3 max-h-96 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-app-muted custom-scrollbar">
            {thinkingProcess}
          </p>
        </details>
      )}

      {technicalJson && (
        <details className="group border-t border-app-line pt-4 text-sm">
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-app-text">
            {t('promptWizard.report.details')}
            <IconChevronDown
              className="size-4 text-app-muted transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-xs text-app-muted">{t('promptWizard.report.detailsHint')}</p>
            <CopyButton text={technicalJson} label={t('promptWizard.report.details')} />
          </div>
          <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-app-line bg-app-inset p-3 font-mono text-xs leading-snug text-app-muted custom-scrollbar">
            {technicalJson}
          </pre>
        </details>
      )}
    </div>
  );
});
