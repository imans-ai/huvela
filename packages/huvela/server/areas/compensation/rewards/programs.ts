import { and, eq } from 'drizzle-orm';
import { authorize, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, packFor, portFor } from '../../../kernel/country';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { type LocalDate, today } from '../../../kernel/time';
import { type ProgramTerms, priceChoices, refuseChoice } from './domain/choice';
import { benefitChoicePort } from './ports';
import { benefitProgram as p, benefitProgramVersion as v } from './schema';

export const MANAGE_CHOICES = 'huvela.benefit_choices.manage';
export const OWN_CHOICES = 'huvela.benefit_choices.elect';
export const programKind = defineSubjectKind('benefit_program');
export const windowKind = defineSubjectKind('choice_window');
export const electionKind = defineSubjectKind('benefit_election');
export const lifeEventKind = defineSubjectKind('benefit_life_event');

export async function choiceRules(ctx: OperationContext, legalEntityId: Id, on?: LocalDate) {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const date = on ?? today(ctx.clock, entity.timeZone);
  if (capability(entity, benefitChoicePort, date).level === 'unsupported') refuseChoice('choice_unsupported', 'unsupported');
  return { entity, packRelease: packFor(entity).release, rules: portFor(entity, benefitChoicePort, date) };
}

const match = (ctx: OperationContext, id: Id) => and(eq(p.organizationId, ctx.organization.id), eq(p.id, id));

export const saveProgram = defineCommand('compensation.saveProgram', async (ctx, input: { id?: Id; legalEntityId: Id; name: string; terms: ProgramTerms }) => {
  const subject = { personId: null, legalEntityId: input.legalEntityId };
  await authorize(ctx, { capability: MANAGE_CHOICES, subject, classes: [] });
  const name = input.name.trim();
  if (!name || name.length > 160) refuseChoice('invalid_program_name', 'invalid_input');
  priceChoices(input.terms, input.terms.defaults);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const values = { name, draft: input.terms };
  let row;
  if (input.id) {
    const [before] = await ctx.tx.select().from(p).where(match(ctx, input.id)).for('update');
    if (!before || before.legalEntityId !== input.legalEntityId) refuseChoice('program_not_found', 'not_found');
    ctx.expectVersion(before.version);
    const [saved] = await ctx.tx.update(p).set({ ...values, version: before.version + 1 }).where(match(ctx, before.id)).returning();
    row = saved!;
  }
  else {
    ctx.expectVersion(0);
    const [saved] = await ctx.tx.insert(p).values({ ...values, legalEntityId: input.legalEntityId, organizationId: ctx.organization.id }).returning();
    row = saved!;
  }
  await recordAuditEvent(ctx, { action: 'compensation.benefit_program.saved', subject: { kind: programKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: p, id: row.id, fields: [p.name, p.draft, p.version] }] });
  return row;
});

export const publishProgramVersion = defineCommand('compensation.publishProgramVersion', async (ctx, input: { programId: Id }) => {
  const [program] = await ctx.tx.select().from(p).where(match(ctx, input.programId)).for('update');
  if (!program) refuseChoice('program_not_found', 'not_found');
  await authorize(ctx, { capability: MANAGE_CHOICES, subject: { personId: null, legalEntityId: program.legalEntityId }, classes: [] });
  ctx.expectVersion(program.version);
  const { rules, packRelease } = await choiceRules(ctx, program.legalEntityId);
  const warnings = rules.reviewProgram(program.draft);
  const [row] = await ctx.tx.insert(v).values({ organizationId: ctx.organization.id, programId: program.id, terms: program.draft, packRelease, revision: program.version }).returning();
  await ctx.tx.update(p).set({ version: program.version + 1 }).where(match(ctx, program.id));
  await recordAuditEvent(ctx, { action: 'compensation.benefit_program.published', subject: { kind: programKind, id: program.id, legalEntityId: program.legalEntityId },
    changes: [{ table: v, id: row!.id, fields: [v.terms, v.packRelease] }, { table: p, id: program.id, fields: [p.version] }] });
  return { ...row!, warnings, programVersion: program.version + 1 };
});

export const benefitPrograms = defineQuery('compensation.benefitPrograms', async (ctx, _input: Record<string, never>) => {
  const scope = await scopesOf(ctx, { capability: MANAGE_CHOICES });
  const programs = await ctx.tx.select().from(p).where(and(eq(p.organizationId, ctx.organization.id), scope.where({ legalEntity: p.legalEntityId }))).orderBy(p.name);
  return Promise.all(programs.map(async program => ({ ...program, versions: await ctx.tx.select({ id: v.id, revision: v.revision }).from(v)
    .where(and(eq(v.organizationId, ctx.organization.id), eq(v.programId, program.id))).orderBy(v.revision) })));
});
