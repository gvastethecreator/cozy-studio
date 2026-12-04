import { logger } from '../lib/logger';

import { UsageLogEntry } from '../types';

const INITIAL_CREDITS = 50.0;

export const getUsageLedger = (): UsageLogEntry[] => {
  try {
    return JSON.parse(localStorage.getItem('vpa-usage-ledger') || '[]');
  } catch {
    return [];
  }
};

export const getTotalConsumption = (): number => {
  const logs = getUsageLedger();
  return logs.reduce((acc, entry) => acc + (entry.cost || 0), 0);
};

export const updateLocalBalance = (amount: number): number => {
  const settingsStr = localStorage.getItem('vpa-settings-v2');
  let settings: any = {};

  try {
    if (settingsStr) {
      settings = JSON.parse(settingsStr);
    }

    if (!settings.globalSettings) {
      settings.globalSettings = { credits: INITIAL_CREDITS };
    }

    if (settings.globalSettings.credits === undefined) {
      settings.globalSettings.credits = INITIAL_CREDITS;
    }

    const currentBalance = settings.globalSettings.credits;
    const newBalance = Math.max(0, currentBalance + amount);

    settings.globalSettings.credits = newBalance;
    localStorage.setItem('vpa-settings-v2', JSON.stringify(settings));

    // Dispatch event for components to react (like Header)
    window.dispatchEvent(
      new CustomEvent('balance-update', {
        detail: {
          balance: newBalance,
          delta: amount,
          timestamp: Date.now(),
        },
      }),
    );

    return newBalance;
  } catch (e) {
    logger.error('Fallo atómico en actualización de saldo:', e);
    return INITIAL_CREDITS;
  }
};
