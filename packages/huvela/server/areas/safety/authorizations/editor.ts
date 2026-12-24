import { defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { rule } from '../exposure/store';
import { attestTraining, draftAuthorization, holdAuthorization, issueAuthorization, revokeAuthorization, saveAuthorityNotice, saveCriticalActivity } from './operations';

type Action = 'activity' | 'draft' | 'issue' | 'hold' | 'revoke' | 'attest' | 'notice';
const codes = (text: string) => text.split(',').map(code => code.trim()).filter(Boolean);

export const editAuthorizations = defineCommand('safety.editAuthorizations', async (ctx, input: { action: Action; fields: Record<string, string> }) => {
  const field = (key: string) => input.fields[key] ?? '';
  const date = (key: string) => LocalDate.parse(field(key));
  const id = (key: string) => Id.parse(field(key));
  if (input.action === 'activity') return saveCriticalActivity(ctx, { code: field('code'), name: field('name'), from: date('from'), medical: field('medical') === 'true', training: codes(field('training')), equipment: codes(field('equipment')) });
  if (input.action === 'notice') return saveAuthorityNotice(ctx, { legalEntityId: id('legalEntityId'), authority: field('authority'), reference: field('reference'), sentOn: date('on') });
  if (input.action === 'draft') {
    const kind = field('scopeKind');
    if (kind !== 'establishment' && kind !== 'area' && kind !== 'equipment') rule('invalid_authorization_scope_or_dates', 'invalid_input');
    return draftAuthorization(ctx, { relationshipId: id('relationshipId'), activity: field('activity'), scope: { kind, ref: id('scopeRef') }, from: date('from'), until: date('until') });
  }
  const recordId = id('id');
  const expectedVersion = Number(field('version'));
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) rule('authorization_version_required', 'invalid_input');
  if (input.action === 'issue') return issueAuthorization(ctx, { id: recordId }, { expectedVersion });
  if (input.action === 'hold') return holdAuthorization(ctx, { id: recordId, from: date('from'), ...(field('until') ? { until: date('until') } : {}), reason: field('reason') }, { expectedVersion });
  if (input.action === 'revoke') return revokeAuthorization(ctx, { id: recordId, on: date('on') }, { expectedVersion });
  return attestTraining(ctx, { id: recordId, certificationCode: field('code'), from: date('from'), until: date('until'), reference: field('reference') }, { expectedVersion });
});
