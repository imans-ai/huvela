/** The raw marks file, pure: it says on its first line that it is not an AFD. */
import { describe, expect, it } from 'vitest';
import { RAW_MARKS_BANNER, RAW_MARKS_COLUMNS, RAW_MARKS_LAYOUT, type RawMarksRow, rawMarksText } from './raw-marks';

const row = (over: Partial<RawMarksRow> = {}): RawMarksRow => ({
  sequence: 1, kind: 'punch', recorded_at: '2026-11-12T11:00:02.000Z', punched_at: '2026-11-12T11:00:00.000Z', local_date: '2026-11-12', local_time: '08:00:00',
  time_zone: 'America/Sao_Paulo', offset_seconds: -10800, collector: 'web', transport: 'direct', online: true, worker_scheme: 'registration_number', worker_value: '000012',
  relationship_id: 'rel-1', annotations: [], evidence_commitment: null, prev_hash: '0'.repeat(64), hash: 'a'.repeat(64), ...over,
});

describe('rawMarksText', () => {
  it('starts with a banner that says it is not an AFD, names the Recorder, range and withheld count, then the header', () => {
    const lines = rawMarksText({ recorderName: 'Sede', classificationCode: 'managerial', from: '2026-11-01', to: '2026-11-30', withheld: 3, rows: [] }).split('\r\n');
    expect(lines[0]).toBe(RAW_MARKS_BANNER);
    expect(RAW_MARKS_BANNER).toContain(RAW_MARKS_LAYOUT);
    expect(RAW_MARKS_BANNER).toContain('Not an AFD');
    expect(lines[1]).toBe('# recorder=Sede; classification=managerial; from=2026-11-01; to=2026-11-30; withheld=3');
    expect(lines[2]).toBe(RAW_MARKS_COLUMNS.join(','));
    expect(lines.at(-1)).toBe('');
  });

  it('writes one line per record, empty for null, annotations joined and cells with commas or quotes quoted', () => {
    const text = rawMarksText({
      recorderName: 'Matriz, "Centro"', classificationCode: null, from: '2026-11-01', to: '2026-11-30', withheld: 0,
      rows: [row({ annotations: ['clock_skew', 'status_not_active'], online: false, worker_value: null }), row({ sequence: 2, kind: 'sensitive_event', punched_at: null })],
    });
    const lines = text.split('\r\n');
    expect(lines[1]).toBe('# recorder="Matriz, ""Centro"""; classification=none; from=2026-11-01; to=2026-11-30; withheld=0');
    expect(lines[3]).toContain(',false,registration_number,,rel-1,clock_skew|status_not_active,,');
    expect(lines[4]!.startsWith('2,sensitive_event,2026-11-12T11:00:02.000Z,,')).toBe(true);
    expect(lines).toHaveLength(6);
  });
});
