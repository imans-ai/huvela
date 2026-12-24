/**
 * Who reads and writes a Person's personal data, through the access module (ADR 0014 item 7):
 *
 * - **the person themself**, under `huvela.self.use` and the self rule only (`selfOnly`): own
 *   `personal_identity` and `directory`. The group registers `huvela.self.use` as written under the
 *   self rule, so the person's own direct changes and requests are allowed; no Grant ever is.
 * - **staff**, under `huvela.people.view` for reads (through the Person reach of `identity/persons`:
 *   one qualifying relationship, nothing of another) and `huvela.people.manage` for HR edits. A
 *   manager's reporting-line rule carries `directory` only, so a manager sees the profile and no
 *   personal group.
 */
import { type SQL, and, eq } from 'drizzle-orm';
import type { AnyTenantTable, DataClass } from '../../../../db/schema/columns';
import { type ProjectedRow, authorize, readWithAccess } from '../../../../kernel/access';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { personKind } from '../persons/kinds';
import { authorizeAboutPerson, readAboutPersons } from '../persons/reach';
import { peoplePerson } from '../persons/schema';

/** The Host Permission of the For me pages, written under the self rule for this group's commands. */
export const SELF_CAPABILITY = 'huvela.self.use';
const VIEW = 'huvela.people.view';
const MANAGE = 'huvela.people.manage';

export type Reader = 'self' | 'staff';

export interface AboutRead<R extends { id: Id }> {
  readonly personId: Id;
  readonly tables: AnyTenantTable | readonly AnyTenantTable[];
  readonly fields?: Readonly<Record<string, readonly DataClass[]>>;
  /**
   * The query over `people_person` (not aliased) for the one Person: `where` goes into its
   * condition (it already names the Person and the Organization), `access` into its selection.
   */
  query(scope: { readonly where: SQL; readonly access: { readonly accessRules: SQL<string[]>; readonly accessPersonId: typeof peoplePerson.id } }): Promise<readonly R[]>;
}

/** Reads rows about one Person as the person themself or as staff, each field projected by the rule that reaches it. */
export async function readAbout<R extends { id: Id }>(ctx: OperationContext, reader: Reader, request: AboutRead<R>): Promise<ProjectedRow<R>[]> {
  const person = and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, request.personId))!;
  if (reader === 'self') {
    return readWithAccess<R>(ctx, {
      capability: SELF_CAPABILITY,
      subjectKind: personKind,
      subject: { person: peoplePerson.id },
      selfOnly: true,
      tables: request.tables,
      ...(request.fields ? { fields: request.fields } : {}),
      describe: { personId: request.personId },
      query: ({ where, select }) => request.query({ where: and(person, where)!, access: { accessRules: select.accessRules, accessPersonId: peoplePerson.id } }),
    });
  }
  return readAboutPersons<R>(ctx, {
    capability: VIEW,
    tables: request.tables,
    ...(request.fields ? { fields: request.fields } : {}),
    describe: { personId: request.personId },
    query: ({ reached, access }) => request.query({ where: and(person, reached)!, access }),
  });
}

/** Before the person's own change or request: allowed under the self rule only. */
export async function authorizeSelf(ctx: OperationContext, personId: Id, dataClass: DataClass): Promise<void> {
  await authorize(ctx, { capability: SELF_CAPABILITY, subject: { personId }, classes: [dataClass] });
}

/** Before an HR edit: a Grant covering the Person through one relationship and the class; never about oneself. */
export async function authorizeStaff(ctx: OperationContext, personId: Id, dataClass: DataClass): Promise<void> {
  await authorizeAboutPerson(ctx, { capability: MANAGE, personId, classes: [dataClass] });
}
