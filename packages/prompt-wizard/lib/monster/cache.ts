/**
 * MonsterCache: Gestiona la persistencia de respuestas API con TTL.
 */
export const monsterCache = {
  set: (key: string, data: any, ttlHours: number = 24) => {
    const expiresAt = Date.now() + ttlHours * 60 * 60 * 1000;
    localStorage.setItem(`monster_cache_${key}`, JSON.stringify({ data, expiresAt }));
  },

  get: (key: string) => {
    const raw = localStorage.getItem(`monster_cache_${key}`);
    if (!raw) return null;
    try {
      const { data, expiresAt } = JSON.parse(raw);
      if (Date.now() > expiresAt) {
        localStorage.removeItem(`monster_cache_${key}`);
        return null;
      }
      return data;
    } catch {
      return null;
    }
  },

  clear: (key?: string) => {
    if (key) localStorage.removeItem(`monster_cache_${key}`);
    else {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('monster_cache_'))
        .forEach((k) => localStorage.removeItem(k));
    }
  },
};
