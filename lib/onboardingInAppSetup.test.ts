import { describe, expect, it } from 'vitest';
import { buildOnboardingProbe, detectCloudSyncLibraryPath } from '../packages/shared/src';
import {
  buildInAppSetupRequest,
  inAppSetupCanSubmit,
  resolveInAppSetupDraftPath,
} from './onboardingInAppSetup';

const probe = buildOnboardingProbe({
  bunAvailable: true,
  codexCliAvailable: true,
  chatgptLoggedIn: true,
  studioLibraryReady: false,
  studioLibraryPath: 'D:/Cozy Studio',
  bootstrapConfigReady: false,
  appServerReady: false,
  grokCliAvailable: false,
  grokLoggedIn: false,
});

describe('in-app Setup form', () => {
  it('shows the resolved Studio data folder path from the probe', () => {
    expect(resolveInAppSetupDraftPath(probe)).toBe('D:/Cozy Studio');
    expect(resolveInAppSetupDraftPath(null)).toBe('');
  });

  it('does not submit without consent or an absolute path', () => {
    expect(
      inAppSetupCanSubmit({
        consent: false,
        libraryPath: 'D:/Cozy Studio',
        confirmCloudSync: false,
      }),
    ).toBe(false);
    expect(
      inAppSetupCanSubmit({
        consent: true,
        libraryPath: 'Cozy Studio',
        confirmCloudSync: false,
      }),
    ).toBe(false);
    expect(
      inAppSetupCanSubmit({
        consent: true,
        libraryPath: 'D:/Cozy Studio',
        confirmCloudSync: false,
      }),
    ).toBe(true);
  });

  it('requires a cloud-sync confirm for OneDrive-like paths', () => {
    expect(detectCloudSyncLibraryPath('C:/Users/a/OneDrive/Cozy Studio')).toBe('OneDrive');
    expect(
      inAppSetupCanSubmit({
        consent: true,
        libraryPath: 'C:/Users/a/OneDrive/Cozy Studio',
        confirmCloudSync: false,
      }),
    ).toBe(false);
    expect(
      inAppSetupCanSubmit({
        consent: true,
        libraryPath: 'C:/Users/a/OneDrive/Cozy Studio',
        confirmCloudSync: true,
      }),
    ).toBe(true);
  });

  it('asks the backend to init the library and install deps only when needed', () => {
    expect(
      buildInAppSetupRequest({
        consent: true,
        libraryPath: 'D:/Cozy Studio',
        confirmCloudSync: false,
      }),
    ).toEqual({
      consent: true,
      libraryPath: 'D:/Cozy Studio',
      confirmCloudSync: false,
      initLibrary: true,
      installDeps: true,
    });
  });
});
