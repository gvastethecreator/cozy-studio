/** The parts of a WHATWG URL this module reads. Shared code has no DOM types, so it asks the runtime. */
export interface ParsedUrl {
  protocol: string;
  hostname: string;
  host: string;
  origin: string;
  port: string;
  username: string;
  password: string;
  search: string;
  hash: string;
  toString(): string;
}

export function parseUrl(raw: string): ParsedUrl {
  const Url = (globalThis as unknown as { URL: new (input: string) => ParsedUrl }).URL;
  return new Url(raw);
}
