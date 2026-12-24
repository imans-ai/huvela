/**
 * The Brazil pack's implementation of the `pay.paymentSchemes` port (a bank account or a Pix
 * key). Not legal advice.
 *
 * - `br_bank`: the bank's three-digit code (COMPE), the branch, the account number and its check
 *   digit, and whether it is a current, savings or salary account. The format is checked, not the
 *   bank's own check-digit rule, which differs by bank.
 * - `br_pix`: a Pix key with its kind: a CPF (check digits verified), a CNPJ, an e-mail address, a
 *   mobile number with the country code, or a random key (a UUID).
 *
 * Every account is shown masked: the last four digits of the account or the key's tail. That the
 * worker holds the account is confirmed by the requester and verified by the decider; Huvela does
 * not call the bank (needs-validation: br.pay.payment-account).
 */
import { type PaymentSchemesPort, type SchemeCheck, maskTail, paymentSchemesPort } from '../../../areas/pay/ports';
import { implementPort } from '../../../kernel/country/ports';
import { checkBrIdentifier } from '../country/domain/identifiers';
import { br } from '../pack';

const KEY = 'huvela.pay.accounts.errors';
const SCHEMES_KEY = 'huvela.pack.br.pay.schemes';

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const digits = (value: unknown, max: number): string => text(value, max * 2).replace(/\D/g, '').slice(0, max + 1);

const ACCOUNT_TYPES = ['checking', 'savings', 'salary'] as const;
const PIX_KINDS = ['cpf', 'cnpj', 'email', 'phone', 'random'] as const;

function checkBank(raw: Readonly<Record<string, unknown>>): SchemeCheck {
  const bankCode = digits(raw.bankCode, 3);
  const branch = digits(raw.branch, 5);
  const account = digits(raw.account, 13);
  const checkDigit = text(raw.checkDigit, 2).toUpperCase();
  const accountType = text(raw.accountType, 20);
  const issues: { field: string[]; labelKey: string }[] = [];
  if (!/^\d{3}$/.test(bankCode)) issues.push({ field: ['details', 'bankCode'], labelKey: `${KEY}.bank_code` });
  if (!/^\d{1,5}$/.test(branch)) issues.push({ field: ['details', 'branch'], labelKey: `${KEY}.branch` });
  if (!/^\d{1,13}$/.test(account)) issues.push({ field: ['details', 'account'], labelKey: `${KEY}.account` });
  if (!/^[0-9X]{1,2}$/.test(checkDigit)) issues.push({ field: ['details', 'checkDigit'], labelKey: `${KEY}.check_digit` });
  if (!(ACCOUNT_TYPES as readonly string[]).includes(accountType)) issues.push({ field: ['details', 'accountType'], labelKey: `${KEY}.account_type` });
  return {
    details: { bankCode, branch, account, checkDigit, accountType },
    masked: `${bankCode} · ${maskTail(`${account}${checkDigit}`)}`,
    issues,
  };
}

function checkPix(raw: Readonly<Record<string, unknown>>): SchemeCheck {
  const keyKind = text(raw.keyKind, 20);
  const given = text(raw.key, 80);
  const bad = (field: string, rule: string): SchemeCheck => ({ details: { keyKind, key: given }, masked: '', issues: [{ field: ['details', field], labelKey: `${KEY}.${rule}` }] });
  switch (keyKind) {
    case 'cpf':
    case 'cnpj': {
      const verdict = checkBrIdentifier(keyKind, given);
      return verdict.valid ? { details: { keyKind, key: verdict.value }, masked: `Pix ${maskTail(verdict.value)}`, issues: [] } : bad('key', 'pix_key');
    }
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(given) ? { details: { keyKind, key: given.toLowerCase() }, masked: `Pix ${given.slice(0, 1)}•••@${given.split('@')[1] ?? ''}`, issues: [] } : bad('key', 'pix_key');
    case 'phone': {
      const phone = given.replace(/[\s()-]/g, '');
      return /^\+55\d{10,11}$/.test(phone) ? { details: { keyKind, key: phone }, masked: `Pix ${maskTail(phone)}`, issues: [] } : bad('key', 'pix_key');
    }
    case 'random':
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(given) ? { details: { keyKind, key: given.toLowerCase() }, masked: `Pix ${maskTail(given)}`, issues: [] } : bad('key', 'pix_key');
    default:
      return bad('keyKind', 'pix_kind');
  }
}

const schemes: PaymentSchemesPort = {
  schemes: [
    {
      code: 'br_bank',
      labelKey: `${SCHEMES_KEY}.br_bank`,
      fields: [
        { key: 'bankCode', kind: 'digits', maxLength: 3 },
        { key: 'branch', kind: 'digits', maxLength: 5 },
        { key: 'account', kind: 'digits', maxLength: 13 },
        { key: 'checkDigit', kind: 'text', maxLength: 2 },
        { key: 'accountType', kind: 'code', options: ACCOUNT_TYPES, maxLength: 20 },
      ],
    },
    {
      code: 'br_pix',
      labelKey: `${SCHEMES_KEY}.br_pix`,
      fields: [
        { key: 'keyKind', kind: 'code', options: PIX_KINDS, maxLength: 20 },
        { key: 'key', kind: 'text', maxLength: 80 },
      ],
    },
  ],
  check(scheme, details) {
    if (scheme === 'br_bank') return checkBank(details);
    if (scheme === 'br_pix') return checkPix(details);
    return { details: {}, masked: '', issues: [{ field: ['scheme'], labelKey: `${KEY}.scheme` }] };
  },
};

/** Brazilian payment accounts: a bank account or a Pix key. */
export const brPaymentSchemes = implementPort(br, paymentSchemesPort, schemes);
