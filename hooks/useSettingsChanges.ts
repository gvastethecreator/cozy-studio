import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
} from '../packages/shared/src/studioSettings';
import { addToastToStore, removeToastFromStore } from '../contexts/toastStore';
import { t } from '../lib/i18n';
import { describeSettingsChange, type SettingsValues } from '../lib/settingsChange';
import {
  changedStudioSettingsPatch,
  createInitialStudioSettingsFormState,
  getStudioSettingsFormState,
  type StudioSettingsFormState,
} from '../lib/studioSettingsForm';
import { useTheme, type AppearancePreferences } from './useTheme';

type FormValues = Partial<StudioSettingsFormState>;
/** A change that asks first: it lets agents, or ChatGPT, spend what is the user's. */
export type SettingsConsent = 'fullControl' | 'credits';

const NOTICE_MS = 6000;
/** Changes of one setting closer than this are one change: Undo goes back to before the first. */
const SAME_CHANGE_MS = 1500;

const pick = <T extends object>(from: T, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, from[key as keyof T]])) as Partial<T>;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const consentFor = (values: FormValues): SettingsConsent | null =>
  values.mcpAccess === 'write'
    ? 'fullControl'
    : values.chatgptCreditSpend === 'use'
      ? 'credits'
      : null;

/**
 * Saves each change of Settings at once. The change shows before the server answers. A notice names
 * it and can undo it. When the save fails, the old value comes back and the notice says so.
 */
export function useSettingsChanges(
  settings: EditableStudioSettings | null,
  /** Throws when the change was not saved. */
  onUpdate: (patch: EditableStudioSettingsPatch) => Promise<void>,
) {
  const { savedPreferences, changePreferences } = useTheme();
  const saved = useMemo(
    () =>
      settings ? getStudioSettingsFormState(settings) : createInitialStudioSettingsFormState(),
    [settings],
  );
  /** What the user changed and the server has not confirmed yet. */
  const [pending, setPending] = useState<FormValues>({});
  const formState = useMemo(() => ({ ...saved, ...pending }), [saved, pending]);
  const latest = useRef(formState);
  useLayoutEffect(() => {
    latest.current = formState;
  }, [formState]);
  const [consent, setConsent] = useState<{ kind: SettingsConsent; values: FormValues } | null>(
    null,
  );

  const notice = useRef<{ id: string; was: SettingsValues; at: number } | null>(null);
  /** One notice at a time: the last change is the one to undo. */
  const announce = useCallback(
    (values: SettingsValues, was: SettingsValues, undo: (was: SettingsValues) => void) => {
      const last = notice.current;
      if (last) removeToastFromStore(last.id);
      const again =
        last &&
        Date.now() - last.at < SAME_CHANGE_MS &&
        same(Object.keys(last.was), Object.keys(was));
      const before = again ? last.was : was;
      // Undo never gives back a permission that asks first.
      const canUndo = !same(before, values) && !consentFor(before);
      notice.current = {
        id: addToastToStore(
          t('settings.change.saved', describeSettingsChange(values, latest.current)),
          'success',
          NOTICE_MS,
          canUndo ? { label: t('settings.change.undo'), run: () => undo(before) } : undefined,
          undefined,
          false,
        ),
        was: before,
        at: Date.now(),
      };
    },
    [],
  );

  const save = useCallback(
    async function saveValues(values: FormValues): Promise<void> {
      const before = latest.current;
      const next = { ...before, ...values };
      const was = pick(before, Object.keys(values));
      const patch = changedStudioSettingsPatch(before, next);
      if (Object.keys(patch).length === 0) return;
      latest.current = next;
      setPending((current) => ({ ...current, ...values }));
      try {
        await onUpdate(patch);
        announce(values, was, (previous) => void saveValues(previous as FormValues));
      } catch (cause) {
        // Unless a newer change of the same setting is on its way.
        for (const key of Object.keys(values) as (keyof FormValues)[])
          if (latest.current[key] === values[key])
            latest.current = { ...latest.current, [key]: was[key] };
        if (notice.current) removeToastFromStore(notice.current.id);
        notice.current = {
          id: addToastToStore(
            t('settings.change.failed', {
              name: describeSettingsChange(was, latest.current).name,
              reason: cause instanceof Error ? cause.message : t('settings.err.save'),
            }),
            'error',
            undefined,
            { label: t('library.retry'), run: () => saveValues(values) },
          ),
          was,
          at: 0,
        };
      } finally {
        // A newer change of the same setting stays: it has its own save.
        setPending((current) =>
          pick(
            current,
            Object.keys(current).filter(
              (key) =>
                current[key as keyof FormValues] !== values[key as keyof FormValues] ||
                !(key in values),
            ),
          ),
        );
      }
    },
    [announce, onUpdate],
  );

  const changeForm: Dispatch<SetStateAction<StudioSettingsFormState>> = useCallback(
    (action) => {
      const before = latest.current;
      const next = typeof action === 'function' ? action(before) : action;
      const values = pick(
        next,
        (Object.keys(next) as (keyof StudioSettingsFormState)[]).filter(
          (key) => !same(next[key], before[key]),
        ),
      );
      if (Object.keys(values).length === 0) return;
      const kind = consentFor(values);
      if (kind) setConsent({ kind, values });
      else void save(values);
    },
    [save],
  );

  const changeAppearance = useCallback(
    (patch: Partial<AppearancePreferences>) => {
      const was = pick(savedPreferences, Object.keys(patch));
      changePreferences(patch);
      if (!same(was, patch)) announce(patch, was, changePreferences);
    },
    [announce, changePreferences, savedPreferences],
  );

  return {
    formState,
    changeForm,
    changeAppearance,
    /** The question that is open, if any. */
    consent: consent?.kind ?? null,
    answerConsent: (allowed: boolean) => {
      setConsent(null);
      if (allowed && consent) void save(consent.values);
    },
  };
}
