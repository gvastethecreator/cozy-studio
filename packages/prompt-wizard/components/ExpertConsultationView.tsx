import React from 'react';
import type { LabMessage } from '../types';
import { IconBrain } from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SmartImage } from './ui/SmartImage';
import { ViewHeader } from './ViewHeader';
import { EXPERTS } from '../constants/appConstants';
import { useAppStore } from '../contexts/AppContext';

const speaker = (message: LabMessage): string => {
  if (message.role === 'user') return 'Tú';
  return EXPERTS.find((expert) => expert.id === message.expertId)?.name ?? 'Laboratorio';
};

/** Read-only archive of a stored laboratory conversation. */
export const ExpertConsultationView: React.FC = () => {
  const { currentSession } = useAppStore();
  const messages = currentSession?.labChat ?? [];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-app-surface">
      <ViewHeader
        icon={<IconBrain className="h-5 w-5" />}
        title="Archivo del laboratorio"
        subtitle="Las conversaciones guardadas siguen en la sesión. Esta versión no inicia consultas nuevas."
        colorClass="amber"
      />
      <div className="flex-1 overflow-y-auto p-6">
        {messages.length === 0 ? (
          <p className="mx-auto max-w-xl text-sm leading-relaxed text-app-muted">
            No hay mensajes guardados en esta sesión. El laboratorio creativo no está disponible en
            esta versión.
          </p>
        ) : (
          <ol className="mx-auto max-w-3xl space-y-4">
            {messages.map((message) => (
              <li
                key={message.id}
                className="rounded-2xl border border-app-line bg-app-surface p-4"
              >
                <p className="mb-2 text-xs text-app-muted">{speaker(message)}</p>
                <MarkdownRenderer
                  content={message.text}
                  className="text-sm leading-relaxed text-app-text"
                />
                {message.generatedPrompt && (
                  <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-xl bg-app-inset p-3 text-xs text-app-text">
                    {message.generatedPrompt}
                  </pre>
                )}
                {message.generatedImage && (
                  <SmartImage
                    src={message.generatedImage}
                    alt=""
                    className="mt-3 max-h-80 rounded-xl object-contain"
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
};
