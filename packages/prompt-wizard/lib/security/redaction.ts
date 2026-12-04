const SENSITIVE_FIELD = /authorization|api[-_]?key|token|secret|password|cookie|credential/i;
const BEARER_VALUE = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const GOOGLE_KEY = /AIza[0-9A-Za-z_-]{20,}/g;
const SECRET_KEY = /sk_(?:live|test)_[0-9A-Za-z_-]{8,}/gi;
const DATA_URI = /^data:[^;,]+;base64,/i;

const redactString = (value: string): string => {
  if (DATA_URI.test(value)) return `[BINARY_DATA_REDACTED length=${value.length}]`;
  if (value.length > 100_000) return `[LARGE_VALUE_REDACTED length=${value.length}]`;

  return value
    .replace(BEARER_VALUE, 'Bearer [REDACTED]')
    .replace(GOOGLE_KEY, '[REDACTED_GOOGLE_API_KEY]')
    .replace(SECRET_KEY, '[REDACTED_SECRET]');
};

export const redactForTelemetry = (
  value: unknown,
  keyHint = '',
  seen: WeakSet<object> = new WeakSet(),
): unknown => {
  if (SENSITIVE_FIELD.test(keyHint)) return '[REDACTED]';
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactForTelemetry(item, '', seen));
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, redactForTelemetry(entry, key, seen)]),
  );
};
