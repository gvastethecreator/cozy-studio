import { Hono } from 'hono';
import { Exit, Schema } from 'effect';
import { parseOnboardingProgress, type EditableStudioSettings } from '../../../packages/shared/src';
import { errorServerText, serverText } from '../../../packages/shared/src/serverMessages';

interface SettingsRoutesDependencies {
  readSettings: () => EditableStudioSettings;
  updateSettings: (patch: unknown, initialLanguage: boolean) => EditableStudioSettings;
}

const SettingsPatchBoundarySchema = Schema.Record(Schema.String, Schema.Unknown);

export function createSettingsRoutes({ readSettings, updateSettings }: SettingsRoutesDependencies) {
  const routes = new Hono();

  routes.get('/', (c) => c.json(readSettings()));

  routes.patch('/', async (c) => {
    const rawBody = await c.req
      .json<Record<string, unknown>>()
      .catch(() => ({ __invalidJson: true }) as { __invalidJson: true });
    if ('__invalidJson' in rawBody) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('settings.invalidBody'),
          code: 'invalid_json',
          reason: 'Request body must be valid JSON.',
        },
        400,
      );
    }

    const decodedBody = Schema.decodeUnknownExit(SettingsPatchBoundarySchema)(rawBody);
    if (Exit.isFailure(decodedBody)) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('settings.invalidBody'),
          code: 'invalid_request_body',
          reason: 'Settings patch must be a JSON object.',
        },
        400,
      );
    }

    const { onboardingProgress } = decodedBody.value;
    if (onboardingProgress !== undefined && !parseOnboardingProgress(onboardingProgress)) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('settings.invalidBody'),
          code: 'invalid_request_body',
          reason: 'onboardingProgress has an unknown step or a wrong shape.',
        },
        400,
      );
    }

    try {
      const initial = c.req.query('initialLanguage') === '1';
      return c.json(
        updateSettings(
          initial ? { language: decodedBody.value.language } : decodedBody.value,
          initial,
        ),
      );
    } catch (error) {
      return c.json(
        {
          error: error instanceof Error ? error.message : 'Unable to save settings.',
          errorText:
            error instanceof Error ? errorServerText(error) : serverText('settings.saveFailed'),
        },
        400,
      );
    }
  });

  return routes;
}
