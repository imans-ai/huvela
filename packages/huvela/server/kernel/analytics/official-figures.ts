import type { PermissionCode } from '@imans/app-kit';
import { covers, accessSignature, type CoverRequest } from '../access';
import { writeAccessLog } from '../audit';
import { HuvelaError } from '../errors';
import { defineCommand, defineQuery, type OperationContext } from '../http';
import { Id } from '../ids';
import { getEstablishment, getLegalEntity, listEstablishments, listLegalEntities } from '../structure';
import { LocalDate, TimeZone, today } from '../time';
import { analyticsResultKind, storeEvaluated } from './results';

export type FigureScope = { kind: 'organization' } | { kind: 'legal_entity' | 'establishment'; id: Id };
export interface FigurePlace {
  scope: FigureScope;
  legalEntityId: Id | null;
  name: string;
}
type Fact = string | number | boolean | null;
export interface FigureMemory {
  status: 'available' | 'unsupported' | 'not_applicable' | 'needs_review';
  facts?: Readonly<Record<string, Fact>>;
  breakdown?: readonly Readonly<Record<string, Fact>>[];
  ownerId?: Id;
  /** Only the statutory owner may supply this. Missing is never treated as a zero deficit. */
  deficit?: number;
}
export interface OfficialFigureRegistration {
  code: string;
  legalBasis: string;
  scopeKind: FigureScope['kind'];
  capability: PermissionCode;
  classes?: CoverRequest['classes'];
  applicability(ctx: OperationContext, place: FigurePlace, date: LocalDate): Promise<boolean>;
  read(ctx: OperationContext, place: FigurePlace, date: LocalDate): Promise<FigureMemory>;
  ownerRoute(memory: FigureMemory): string;
}
export interface OfficialFigure {
  code: string;
  legalBasis: string;
  scope: FigureScope;
  name: string;
  date: LocalDate;
  memory: FigureMemory;
  href: string;
}
interface Input { code: string; scope: FigureScope; date: LocalDate }
const registered = new Map<string, OfficialFigureRegistration>();

export function registerOfficialFigure(item: OfficialFigureRegistration): () => void {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(item.code) || registered.has(item.code)) throw new TypeError(`Invalid or duplicate Official Figure: ${item.code}`);
  registered.set(item.code, item);
  return () => {
    if (registered.get(item.code) === item) registered.delete(item.code);
  };
}

async function locate(ctx: OperationContext, scope: FigureScope, date: LocalDate): Promise<FigurePlace> {
  if (scope.kind === 'organization') return { scope, legalEntityId: null, name: ctx.organization.name };
  const id = Id.parse(scope.id);
  if (scope.kind === 'legal_entity') {
    const entity = await getLegalEntity(ctx, { id });
    return { scope: { kind: scope.kind, id }, legalEntityId: id, name: entity.legalName };
  }
  const establishment = await getEstablishment(ctx, { id, on: date });
  return { scope: { kind: scope.kind, id }, legalEntityId: establishment.legalEntityId, name: establishment.attributes?.name ?? establishment.registrationFormatted };
}

async function read(ctx: OperationContext, item: OfficialFigureRegistration, place: FigurePlace, date: LocalDate) {
  // Access scopes cannot express Establishments. Require a Grant over its entire Legal Entity.
  const requirement: CoverRequest = {
    capability: item.capability, classes: item.classes ?? [],
    scope: place.legalEntityId === null ? {} : { legalEntityIds: [place.legalEntityId] },
  };
  if (!await covers(ctx, requirement)) throw new HuvelaError('no_access');
  if (!await item.applicability(ctx, place, date)) throw new HuvelaError('not_found');
  const memory = await item.read(ctx, place, date);
  await writeAccessLog(ctx, {
    access: 'aggregate', allowedBy: { rule: 'analytics.official_figure' }, dataClasses: requirement.classes, logAllClasses: true,
    subjects: { kind: analyticsResultKind, ids: [], query: { figure: item.code, scope: place.scope.kind, ...('id' in place.scope ? { scopeId: place.scope.id } : {}), date } },
  });
  const figure: OfficialFigure = { code: item.code, legalBasis: item.legalBasis, scope: place.scope, name: place.name, date, memory, href: item.ownerRoute(memory) };
  return { figure, requirement };
}

async function readOne(ctx: OperationContext, input: Input) {
  const item = registered.get(input.code);
  if (!item || item.scopeKind !== input.scope.kind) throw new HuvelaError('not_found');
  if (!ctx.can(item.capability)) throw new HuvelaError('no_access');
  const date = LocalDate.parse(input.date);
  return read(ctx, item, await locate(ctx, input.scope, date), date);
}

export const officialFigure = defineQuery('analytics.officialFigure', async (ctx, input: Input) => (await readOne(ctx, input)).figure);

export const officialFigures = defineQuery('analytics.officialFigures', async (ctx, input?: { date?: LocalDate }): Promise<OfficialFigure[]> => {
  const items = [...registered.values()].filter(item => ctx.can(item.capability));
  if (!items.length) return [];
  const entities = await listLegalEntities(ctx, {});
  const figures: OfficialFigure[] = [];
  const add = async (item: OfficialFigureRegistration, place: FigurePlace, date: LocalDate) => {
    try {
      figures.push((await read(ctx, item, place, date)).figure);
    }
    catch (error) {
      if (!HuvelaError.is(error, 'no_access') && !HuvelaError.is(error, 'not_found')) throw error;
    }
  };
  for (const item of items) {
    if (item.scopeKind === 'organization') {
      const date = input?.date ?? today(ctx.clock, TimeZone.utc);
      await add(item, await locate(ctx, { kind: 'organization' }, date), date);
      continue;
    }
    for (const entity of entities) {
      const date = input?.date ?? today(ctx.clock, entity.timeZone);
      if (item.scopeKind === 'legal_entity') {
        await add(item, { scope: { kind: 'legal_entity', id: entity.id }, legalEntityId: entity.id, name: entity.legalName }, date);
        continue;
      }
      for (const establishment of await listEstablishments(ctx, { legalEntityId: entity.id, on: date })) {
        await add(item, { scope: { kind: 'establishment', id: establishment.id }, legalEntityId: entity.id, name: establishment.attributes?.name ?? establishment.registrationFormatted }, date);
      }
    }
  }
  return figures;
});

export const freezeOfficialFigure = defineCommand('analytics.freezeOfficialFigure', async (ctx, input: Input) => {
  const { figure, requirement } = await readOne(ctx, input);
  const result = await storeEvaluated(ctx, {
    kind: 'official_figure', reason: null, queries: [], evaluations: [], pins: [], requirements: [requirement],
    signature: await accessSignature(ctx), officialFigure: figure,
  });
  if (!result) throw new TypeError('An unkeyed Analytics Result must be inserted');
  return result;
});
