import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { FILE_LIMITS, base64Acceptable, checkUpload, safeFileName, sniffMediaType } from './files';
import { afterReview, afterSubmission, cancellable, expiryStatus, newVersion, overdue, review } from './lifecycle';

const day = (text: string) => LocalDate.parse(text);
const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);

describe('what an upload is', () => {
  it('reads the type from the content, never from a name or a claim', () => {
    expect(sniffMediaType(text('%PDF-1.4\n...'))).toBe('application/pdf');
    expect(sniffMediaType(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00))).toBe('image/png');
    expect(sniffMediaType(bytes(0xFF, 0xD8, 0xFF, 0xE0))).toBe('image/jpeg');
    expect(sniffMediaType(text('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toBe('image/webp');
    expect(sniffMediaType(text('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(sniffMediaType(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffMediaType(text('MZ\u0090\u0000'))).toBeNull();
  });

  it('refuses an empty file, a file over the limit and a type it does not accept', () => {
    expect(checkUpload(new Uint8Array())).toEqual({ refused: 'empty' });
    const large = new Uint8Array(FILE_LIMITS.maxBytes + 1);
    large.set(text('%PDF-'));
    expect(checkUpload(large)).toEqual({ refused: 'too_large' });
    expect(checkUpload(text('plain text'))).toEqual({ refused: 'unsupported_type' });
    expect(checkUpload(text('%PDF-1.7'))).toEqual({ mediaType: 'application/pdf' });
  });

  it('keeps a safe name with the extension of the type that was read', () => {
    expect(safeFileName('C:\\Users\\ana\\Comprovante.html', 'application/pdf')).toBe('Comprovante.pdf');
    expect(safeFileName('../../etc/"evil"<name>.png', 'image/png')).toBe('evilname.png');
    expect(safeFileName('a\u0000b\u001Fc.jpeg', 'image/jpeg')).toBe('abc.jpg');
    expect(safeFileName('   ', 'application/pdf')).toBe('document.pdf');
    expect(safeFileName(`${'x'.repeat(300)}.pdf`, 'application/pdf')).toHaveLength(FILE_LIMITS.maxNameLength + 4);
  });

  it('checks base64 before decoding it', () => {
    expect(base64Acceptable('JVBERi0=')).toBe('ok');
    expect(base64Acceptable('not base64!')).toBe('not_base64');
    expect(base64Acceptable('A'.repeat(20), 9)).toBe('too_large');
  });
});

describe('the state of a Document and its versions', () => {
  it('stores a first version without a reason and supersedes an issued one only with a reason', () => {
    expect(newVersion({ state: 'draft', hasDraft: false }, { reason: null })).toEqual({ supersedes: false });
    expect(newVersion({ state: 'draft', hasDraft: false }, { reason: 'why' })).toEqual({ refused: 'reason_not_expected' });
    expect(newVersion({ state: 'issued', hasDraft: false }, { reason: null })).toEqual({ refused: 'reason_required' });
    expect(newVersion({ state: 'issued', hasDraft: false }, { reason: 'Corrected the date' })).toEqual({ supersedes: true });
  });

  it('takes no other version while a draft waits', () => {
    expect(newVersion({ state: 'issued', hasDraft: true }, { reason: 'again' })).toEqual({ refused: 'draft_pending' });
    expect(newVersion({ state: 'draft', hasDraft: true }, { reason: null })).toEqual({ refused: 'draft_pending' });
  });

  it('issues or rejects only a draft', () => {
    expect(review({ state: 'draft' })).toEqual({ ok: true });
    expect(review({ state: 'issued' })).toEqual({ refused: 'version_not_draft' });
    expect(review({ state: 'rejected' })).toEqual({ refused: 'version_not_draft' });
  });
});

describe('the state of a request', () => {
  it('is fulfilled by an issued version and waits for review on a draft', () => {
    expect(afterSubmission({ state: 'open' }, { issued: true })).toBe('fulfilled');
    expect(afterSubmission({ state: 'open' }, { issued: false })).toBe('submitted');
    expect(afterSubmission({ state: 'submitted' }, { issued: false })).toEqual({ refused: 'request_closed' });
    expect(afterSubmission({ state: 'cancelled' }, { issued: true })).toEqual({ refused: 'request_closed' });
  });

  it('opens again when its draft is rejected', () => {
    expect(afterReview({ state: 'submitted' }, { issued: true })).toBe('fulfilled');
    expect(afterReview({ state: 'submitted' }, { issued: false })).toBe('open');
    expect(afterReview({ state: 'cancelled' }, { issued: true })).toBe('cancelled');
  });

  it('can be cancelled until it is fulfilled', () => {
    expect(cancellable({ state: 'open' })).toBe(true);
    expect(cancellable({ state: 'submitted' })).toBe(true);
    expect(cancellable({ state: 'fulfilled' })).toBe(false);
    expect(cancellable({ state: 'cancelled' })).toBe(false);
  });

  it('is overdue only while open and after its due date', () => {
    expect(overdue({ state: 'open', dueOn: day('2026-11-10') }, day('2026-11-10'))).toBe(false);
    expect(overdue({ state: 'open', dueOn: day('2026-11-10') }, day('2026-11-11'))).toBe(true);
    expect(overdue({ state: 'submitted', dueOn: day('2026-11-10') }, day('2026-11-11'))).toBe(false);
  });
});

describe('expiry, computed at read time', () => {
  it('reads none, valid, expiring within the lead days, or expired from the day after', () => {
    const on = day('2026-11-14');
    expect(expiryStatus(null, on)).toBe('none');
    expect(expiryStatus(day('2027-06-01'), on)).toBe('valid');
    expect(expiryStatus(day('2026-12-14'), on)).toBe('expiring');
    expect(expiryStatus(day('2026-12-15'), on)).toBe('valid');
    expect(expiryStatus(day('2026-11-14'), on)).toBe('expiring');
    expect(expiryStatus(day('2026-11-13'), on)).toBe('expired');
    expect(expiryStatus(day('2026-11-20'), on, 3)).toBe('valid');
  });
});
