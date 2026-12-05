import { describe, expect, it } from 'vitest';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { buildVisualAnalysisRequest } from '../../services/ai/analysisRequest';
import {
  analysisExchangeFiles,
  createAnalysisExchange,
  createExchangeZip,
  imageDigest,
  importAnalysisExchangeReport,
} from './exchange';

const image = {
  mimeType: 'image/png',
  base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1kAAAAASUVORK5CYII=',
};
const request = () => buildVisualAnalysisRequest({ providerId: 'codex', image, count: 1 });

describe('manual visual analysis exchange', () => {
  it('round-trips a complete report bound to its image and original session', async () => {
    const exchange = await createAnalysisExchange('session-original', request(), {
      expectedPromptCount: 1,
    });
    const files = await analysisExchangeFiles(exchange, image.base64, (key) => key);
    expect(files.map((file) => file.name)).toEqual([
      'reference.png',
      'INSTRUCTIONS.txt',
      'response.schema.json',
      'request.json',
    ]);
    expect(new TextDecoder().decode(files[1].data)).toContain(exchange.requestId);
    expect(new TextDecoder().decode(files[3].data)).not.toContain(image.base64);
    const result = importAnalysisExchangeReport(
      JSON.stringify({
        schemaVersion: 1,
        requestId: exchange.requestId,
        imageSha256: exchange.imageSha256,
        report: structuredClone(validVisualAnalysisOutput),
      }),
      exchange,
      await imageDigest(image.base64),
    );
    expect(result.results).toHaveLength(1);
    expect(result.provenance.providerId).toBe('codex');
    expect(exchange.sessionId).toBe('session-original');
    expect(exchange.status).toBe('prepared');
  });

  it('rejects a mismatched request, changed image, duplicate import, and incomplete report', async () => {
    const exchange = await createAnalysisExchange('session-original', request(), {
      expectedPromptCount: 1,
    });
    const response = {
      schemaVersion: 1,
      requestId: exchange.requestId,
      imageSha256: exchange.imageSha256,
      report: validVisualAnalysisOutput,
    };
    expect(() =>
      importAnalysisExchangeReport(
        JSON.stringify({ ...response, requestId: 'another-request' }),
        exchange,
        exchange.imageSha256,
      ),
    ).toThrow(/otra solicitud/);
    expect(() =>
      importAnalysisExchangeReport(JSON.stringify(response), exchange, 'changed-image'),
    ).toThrow(/cambió/);
    expect(() =>
      importAnalysisExchangeReport(
        JSON.stringify(response),
        { ...exchange, status: 'imported' },
        exchange.imageSha256,
      ),
    ).toThrow(/ya fue importado/);
    expect(() =>
      importAnalysisExchangeReport(
        JSON.stringify({ ...response, report: { sessionTitle: 'Partial' } }),
        exchange,
        exchange.imageSha256,
      ),
    ).toThrow(/no es válido/);
    expect(() => importAnalysisExchangeReport('not json', exchange, exchange.imageSha256)).toThrow(
      /documento JSON/,
    );
  });

  it('rejects foreign fields and oversized reports before storing anything', async () => {
    const exchange = await createAnalysisExchange('session-original', request(), {
      expectedPromptCount: 1,
    });
    const response = {
      schemaVersion: 1,
      requestId: exchange.requestId,
      imageSha256: exchange.imageSha256,
      report: validVisualAnalysisOutput,
    };
    expect(() =>
      importAnalysisExchangeReport(
        JSON.stringify({ ...response, execute: 'arbitrary' }),
        exchange,
        exchange.imageSha256,
      ),
    ).toThrow(/contrato/);
    expect(() =>
      importAnalysisExchangeReport(' '.repeat(2 * 1024 * 1024 + 1), exchange, exchange.imageSha256),
    ).toThrow(/2 MiB/);
  });

  it('produces a ZIP with a standard CRC and a consistent central directory', async () => {
    const zip = new Uint8Array(
      await createExchangeZip([
        { name: 'sample.txt', data: new TextEncoder().encode('123456789') },
      ]).arrayBuffer(),
    );
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(14, true)).toBe(0xcbf43926); // Published CRC-32 check value.
    const end = zip.byteLength - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    const directory = view.getUint32(end + 16, true);
    expect(view.getUint32(directory, true)).toBe(0x02014b50);
    expect(view.getUint32(directory + 42, true)).toBe(0);
    expect(new TextDecoder().decode(zip.slice(30, 40))).toBe('sample.txt');
    expect(() => createExchangeZip([{ name: '../outside', data: new Uint8Array() }])).toThrow(
      /Nombre/,
    );
  });
});
