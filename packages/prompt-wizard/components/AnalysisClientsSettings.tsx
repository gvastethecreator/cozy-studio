import React, { useEffect, useState, useSyncExternalStore } from 'react';
import type { GlobalSettings } from '../types';
import type { AnalysisProviderId } from '../domain/analysis/contracts';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  analysisClientChoices,
  getProviderCapabilities,
  loadProviderCapabilities,
  OLLAMA_SUGGESTED_VISION_MODELS,
  ollamaModelFor,
  parseAnalysisProviderId,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
  providerStatusLabel,
  replaceProviderCapabilities,
  subscribeProviderCapabilities,
  type VisualProviderCapability,
} from '../domain/analysis/providers';
import {
  disconnectVisualClient,
  hasVisualConnection,
  inspectVisualClients,
} from '../services/visualAnalysisClient';
import { callLibrary } from '../services/storage';
import { useSettingsStore } from '../store/settingsStore';
import { t, useT } from '../../../lib/i18n';
import { Button } from './ui/Button';

/** Manual exchange is no installed client, so its name and line come from Cozy's i18n. */
const clientLabel = (id: string, fallback: string) =>
  id === 'manual' ? t('promptWizard.analysis.manual.option') : fallback;
const clientStatus = (capability: VisualProviderCapability) =>
  capability.id === 'manual'
    ? t('promptWizard.analysis.manual.status')
    : providerStatusLabel(capability);

export function useProviderCapabilities() {
  return useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
    getProviderCapabilities,
  );
}

/** Local model choice and the privacy promise. Shown only while Ollama is selected. */
function OllamaModelPicker({
  capability,
  disabled,
}: {
  capability?: VisualProviderCapability;
  disabled?: boolean;
}) {
  const saved = useSettingsStore((state) => state.globalSettings.ollamaModel);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const ready = capability ? providerReadyForAnalysis('ollama', [capability]) : false;
  const model = ollamaModelFor(saved, capability);
  return (
    <div className="space-y-2">
      <p className="studio-list-row px-3 py-2 text-xs leading-relaxed text-app-text">
        <span className="font-semibold text-app-text">Privado:</span> Wizard solo envía la imagen a
        Ollama en este equipo y bloquea los modelos remotos.
      </p>
      {ready && (
        <label className="block space-y-2">
          <span className="font-semibold text-app-text">Modelo de visión local</span>
          <select
            aria-label="Modelo de visión local"
            value={model ?? ''}
            disabled={disabled}
            onChange={(event) => updateGlobalSettings({ ollamaModel: event.target.value })}
            className="studio-field w-full"
          >
            <option value="" disabled>
              Selecciona un modelo local
            </option>
            {capability?.models?.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          {saved && !model && (
            <span>El modelo guardado ya no está disponible en modo privado.</span>
          )}
        </label>
      )}
      {capability?.availability === 'not-detected' && (
        <p className="leading-relaxed">Instala Ollama desde ollama.com y vuelve a comprobar.</p>
      )}
      {capability?.availability === 'detected' && capability.protocol === 'error' && (
        <p className="leading-relaxed">
          Inicia Ollama (<code>ollama serve</code> o la aplicación) y vuelve a comprobar.
        </p>
      )}
      {capability?.protocol === 'v1' && !ready && (
        <p className="leading-relaxed">
          Wizard no encontró un modelo de visión local compatible. Puedes instalar uno, por ejemplo{' '}
          {OLLAMA_SUGGESTED_VISION_MODELS.map((name, index) => (
            <React.Fragment key={name}>
              {index ? ', ' : ''}
              <code>ollama pull {name}</code>
            </React.Fragment>
          ))}
          . Prompt Wizard no descarga modelos.
        </p>
      )}
    </div>
  );
}

export function AnalysisClientSelector({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: AnalysisProviderId) => void;
  disabled?: boolean;
}) {
  useT();
  const capabilities = useProviderCapabilities();
  const choices = analysisClientChoices(value, capabilities);
  const selected = parseAnalysisProviderId(value);
  const capability = capabilities.find((item) => item.id === selected);
  useEffect(() => {
    if (!hasVisualConnection()) return;
    void loadProviderCapabilities(() => inspectVisualClients());
  }, []);
  return (
    <div className="min-w-0 space-y-3 text-xs text-app-muted">
      <label className="block space-y-2">
        <span className="font-semibold text-app-text">Cliente para analizar</span>
        <select
          aria-label="Cliente para analizar"
          value={selected ?? ''}
          disabled={disabled}
          onChange={(event) => {
            const next = parseAnalysisProviderId(event.target.value);
            if (next) onChange(next);
          }}
          className="studio-field w-full"
        >
          {selected === undefined && <option value="">Cliente guardado no reconocido</option>}
          {choices.map((client) => (
            <option key={client.id} value={client.id}>
              {clientLabel(
                client.id,
                capabilities.find((item) => item.id === client.id)?.label ??
                  ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === client.id)?.label ??
                  client.id,
              )}
            </option>
          ))}
        </select>
        <span className="block text-xs leading-relaxed text-app-muted">
          {selected === 'manual'
            ? t('promptWizard.analysis.manual.status')
            : capability
              ? providerStatusLabel(capability)
              : 'Compatibilidad sin comprobar'}
        </span>
      </label>
      {selected === 'claude-code' && capability?.authentication === 'required' && (
        <p className="text-xs leading-relaxed">
          Ejecuta <code>claude auth login</code> en tu terminal y vuelve a comprobar la sesión.
        </p>
      )}
      {selected === 'ollama' && <OllamaModelPicker capability={capability} disabled={disabled} />}
    </div>
  );
}

export function AnalysisClientsSettings({
  settings,
  onUpdate,
}: {
  settings: GlobalSettings;
  onUpdate: (settings: GlobalSettings) => void;
}) {
  const capabilities = useProviderCapabilities();
  const [library, setLibrary] = useState<{ location: string; libraryId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void callLibrary<{ location: string; libraryId: string }>('status')
      .then(setLibrary)
      .catch((error) =>
        setMessage(error instanceof Error ? error.message : 'No se pudo consultar la biblioteca.'),
      );
  }, []);
  const inspect = async () => {
    setBusy(true);
    setMessage('');
    try {
      replaceProviderCapabilities(await inspectVisualClients());
      setMessage('Comprobación terminada sin enviar imágenes. La cuota se verifica al analizar.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudieron comprobar los agentes.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="max-w-3xl space-y-6">
      <section className="space-y-4 studio-list-row p-5 sm:p-7">
        <h3 className="text-lg font-semibold text-app-text">Biblioteca local compartida</h3>
        <p className="text-sm leading-relaxed text-app-muted">
          Tus proyectos, imágenes e informes se guardan en este equipo. La pestaña de Cozy Studio y
          la vista independiente usan la misma biblioteca.
        </p>
        {library && (
          <dl className="space-y-2 text-xs">
            <dt className="text-app-muted">Ubicación</dt>
            <dd className="break-all font-mono text-app-text">{library.location}</dd>
            <dt className="text-app-muted">Identificador de biblioteca</dt>
            <dd className="break-all font-mono text-app-text">{library.libraryId}</dd>
          </dl>
        )}
        <p className="text-xs leading-relaxed text-app-muted">
          Puedes exportar y restaurar la biblioteca desde Datos, incluidas las imágenes que
          guardaste desde Cozy.
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            replaceProviderCapabilities([]);
            disconnectVisualClient();
          }}
        >
          Cerrar biblioteca
        </Button>
      </section>
      <section className="space-y-4 studio-list-row p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-app-text">Agente de análisis</h3>
          <Button
            variant="secondary"
            onClick={() => void inspect()}
            isLoading={busy}
            loadingText="Comprobando…"
          >
            Comprobar agentes
          </Button>
        </div>
        <AnalysisClientSelector
          value={selectedAnalysisProviderId(settings.analysisProviderId)}
          onChange={(value) => onUpdate({ ...settings, analysisProviderId: value })}
        />
        <p className="text-sm leading-relaxed text-app-muted">
          Cada agente conserva su cuenta y su modelo. La imagen se envía sólo al iniciar el
          análisis. Claude Code la envía a Anthropic. Ollama privado solo admite modelos instalados
          que ejecuta en este equipo. Si el análisis falla, se conserva el agente elegido.
        </p>
        <div className="divide-y divide-white/10">
          {capabilities.map((provider) => (
            <div
              key={provider.id}
              className="flex flex-wrap items-start justify-between gap-2 py-3 text-xs"
            >
              <span className="font-semibold text-app-text">
                {clientLabel(provider.id, provider.label)}
              </span>
              <span className="text-app-muted">{clientStatus(provider)}</span>
            </div>
          ))}
        </div>
        {message && (
          <p role="status" className="text-sm leading-relaxed text-app-text">
            {message}
          </p>
        )}
        <details className="text-sm text-app-muted">
          <summary className="cursor-pointer text-app-text">Otros agentes y acceso MCP</summary>
          <p className="mt-3 leading-relaxed">
            Registra ejecutables ACP y sus argumentos en <code>agents.json</code>, junto a la
            biblioteca. Las imágenes se habilitan después de negociar sus capacidades. Para
            cualquier otro agente usa el intercambio manual.
          </p>
          <p className="mt-3 leading-relaxed">
            El servidor <code>bun run mcp</code> ofrece herramientas a agentes externos. Empieza en
            lectura; habilita escritura con <code>PROMPT_WIZARD_MCP_ACCESS=write</code> en la
            configuración de ese agente. Usa el mismo directorio de biblioteca y consulta{' '}
            <code>wizard_status</code> antes de operar.
          </p>
        </details>
      </section>
      <section className="space-y-3 studio-list-row p-5 sm:p-7">
        <h3 className="font-semibold text-app-text">Generar con Cozy Studio</h3>
        <p className="text-sm leading-relaxed text-app-muted">
          Abre Cozy Studio y permite escritura en su acceso MCP. Desde cada prompt puedes enviar la
          imagen analizada como referencia, recuperar una generación y conservar una copia para
          verla con Cozy cerrado.
        </p>
      </section>
    </div>
  );
}
