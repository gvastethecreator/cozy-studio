import { useState, useEffect, useCallback } from 'react';
import { runtimeLogger } from '../utils/runtimeLogger';

/**
 * Persist a React state value in `localStorage` while keeping the API aligned
 * with `useState`.
 */
export function useLocalStorage<T>(
  key: string,
  initialValue: T,
  syncTabs = false,
): [T, (value: T | ((val: T) => T)) => void] {
  // State to store our value
  // Pass initial state function to useState so logic is only executed once
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      runtimeLogger.warn(`Error reading localStorage key "${key}"`, error);
      return initialValue;
    }
  });

  // Storage events are delivered to other documents only. Read the latest value
  // in case several changes arrived while this tab was in the background.
  useEffect(() => {
    if (!syncTabs) return;
    const receive = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage || event.key !== key) return;
      try {
        const saved = window.localStorage.getItem(key);
        if (saved !== null) setStoredValue(JSON.parse(saved));
      } catch (error) {
        runtimeLogger.warn(`Error reading localStorage key ${key}`, error);
      }
    };
    window.addEventListener('storage', receive);
    return () => window.removeEventListener('storage', receive);
  }, [key, syncTabs]);

  // Return a wrapped version of useState's setter function that persists the new value to localStorage.
  const setValue = useCallback((value: T | ((val: T) => T)) => {
    setStoredValue(value);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(storedValue));
    } catch (error) {
      runtimeLogger.warn(`Error setting localStorage key "${key}"`, error);
    }
  }, [key, storedValue]);

  return [storedValue, setValue];
}
