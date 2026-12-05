import { describe, expect, it } from 'vitest';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { buildVisualAnalysisRequest } from '../../services/ai/analysisRequest';
import {
  analysisExchangeFiles,
  createAnalysisExchange,
  createExchangeZip,
  imageDigest,
  importAnalysisExchangeReport,
  importScopedExchangeReport,
  isImportableExchange,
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
    const digest = await imageDigest(image.base64);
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

    // An old v2 answer (retired sections, four style fields) and a v3 answer both open. The v2
    // one reads without the retired sections, and a v2 package prepared before v3 still imports.
    const style = {
      color_and_tone: 'Cream neutrals.',
      lighting_and_shadow: 'Soft side light.',
      camera_and_composition: 'Centered, eye level.',
      texture_and_material: 'Matte paper.',
    };
    const v2 = structuredClone(validVisualAnalysisOutput) as any;
    Object.assign(v2.visualAnalysis, {
      transferableStyle: style,
      harmony: { scheme: 'analogous', description: '', psychological_impact: '' },
      temporal: { camera_movement: 'static', pacing: '', motion_intensity: '' },
      actors: [],
      keywords: ['paper'],
      replication_guide: 'old',
    });
    const v3 = structuredClone(validVisualAnalysisOutput) as any;
    v3.visualAnalysis.transferableStyle = {
      ...style,
      aesthetic: 'Quiet still life.',
      subject_treatment: 'One object, whole.',
      atmosphere_and_mood: 'Calm.',
      rendering_and_quality: '   ', // not usable text: stays pending, the report still opens
    };
    const answer = (prepared: typeof exchange, report: unknown) =>
      JSON.stringify({
        schemaVersion: 1,
        requestId: prepared.requestId,
        imageSha256: prepared.imageSha256,
        report,
      });
    const oldPackage = { ...exchange, request: { ...exchange.request, schemaVersion: 2 } };
    const fromV2 = importAnalysisExchangeReport(answer(oldPackage, v2), oldPackage, digest);
    expect(fromV2.visualAnalysis).not.toHaveProperty('temporal');
    expect(fromV2.visualAnalysis).not.toHaveProperty('keywords');
    expect(fromV2.visualAnalysis.transferableStyle).toEqual(style);
    const fromV3 = importAnalysisExchangeReport(answer(exchange, v3), exchange, digest);
    expect(fromV3.visualAnalysis.transferableStyle).toMatchObject({
      aesthetic: 'Quiet still life.',
    });
    expect(fromV3.visualAnalysis.transferableStyle).not.toHaveProperty('rendering_and_quality');
    expect(fromV3.provenance.schemaVersion).toBe(3);
    const v1Package = { ...exchange, request: { ...exchange.request, schemaVersion: 1 } };
    expect(isImportableExchange(v1Package)).toBe(false);
    expect(() => importAnalysisExchangeReport(answer(v1Package, v3), v1Package, digest)).toThrow(
      /outdated_package/,
    );

    // A bounded package takes only its own answer.
    const comparison = await createAnalysisExchange(
      'session-original',
      buildVisualAnalysisRequest({
        providerId: 'codex',
        image,
        scope: 'comparison',
        comparison: { prompt: 'A paper sheet.', reference: 'Palette: #EEE8DD paper 80%' },
      }),
      {},
    );
    const diff = {
      palette_diff: 'Warmer.',
      light_diff: 'Harder light.',
      composition_diff: 'Tighter crop.',
      corrected_prompt: 'A paper sheet, cool cream, soft side light, wide margins.',
    };
    expect(importScopedExchangeReport(answer(comparison, diff), comparison, digest)).toEqual({
      scope: 'comparison',
      comparison: diff,
    });
    expect(() => importAnalysisExchangeReport(answer(comparison, v3), comparison, digest)).toThrow(
      /scope_mismatch/,
    );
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
    ).toThrow(/request_mismatch/);
    expect(() =>
      importAnalysisExchangeReport(JSON.stringify(response), exchange, 'changed-image'),
    ).toThrow(/image_changed/);
    expect(() =>
      importAnalysisExchangeReport(
        JSON.stringify(response),
        { ...exchange, status: 'imported' },
        exchange.imageSha256,
      ),
    ).toThrow(/already_imported/);
    expect(() =>
      importAnalysisExchangeReport(
        JSON.stringify({ ...response, report: { sessionTitle: 'Partial' } }),
        exchange,
        exchange.imageSha256,
      ),
    ).toThrow(/report_invalid/);
    expect(() => importAnalysisExchangeReport('not json', exchange, exchange.imageSha256)).toThrow(
      /not_json/,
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
    ).toThrow(/request_mismatch/);
    expect(() =>
      importAnalysisExchangeReport(' '.repeat(2 * 1024 * 1024 + 1), exchange, exchange.imageSha256),
    ).toThrow(/report_too_large/);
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
      /invalid_file_name/,
    );
  });
});
