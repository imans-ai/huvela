import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * Proves the layout lint (ADR 0010) fires: each fixture is linted with the
 * repository's real ESLint config as if it were a file at `file` inside
 * `packages/huvela`, and must raise `rule`. The allowed fixtures must raise none
 * of the layout rules, so the rules do not refuse the layout they protect.
 * The files do not exist on disk; only their path and source matter.
 */
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });

const LAYOUT_RULES = ['huvela/boundaries', 'huvela/no-auto-imported-folder', 'huvela/directory-reads', 'no-restricted-imports', 'no-restricted-globals'];

async function layoutErrors(file: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath: `${repoRoot}packages/huvela/${file}` });
  return (result?.messages ?? [])
    .filter(message => message.ruleId !== null && LAYOUT_RULES.includes(message.ruleId))
    .map(message => ({ rule: message.ruleId, messageId: message.messageId }));
}

type Fixture = { name: string; file: string; code: string; rule: string; messageId?: string };

const VIOLATIONS: Fixture[] = [
  // Kernel never imports areas or packs.
  { name: 'kernel imports an area', file: 'server/kernel/approvals/index.ts', code: `export * from '../../areas/governance';\n`, rule: 'huvela/boundaries', messageId: 'kernelImportsOutward' },
  { name: 'kernel imports a Country Pack', file: 'server/kernel/country/index.ts', code: `export * from '../../packs/br';\n`, rule: 'huvela/boundaries', messageId: 'kernelImportsOutward' },
  { name: 'kernel imports the composition root', file: 'server/kernel/outbox/index.ts', code: `export * from '../../composition';\n`, rule: 'huvela/boundaries', messageId: 'kernelImportsOutward' },
  { name: 'kernel reaches into another kernel module', file: 'server/kernel/approvals/index.ts', code: `export * from '../audit/schema';\n`, rule: 'huvela/boundaries', messageId: 'notThroughEntry' },
  // Areas import kernel modules and other areas only through entry points.
  { name: 'area reaches into a kernel module', file: 'server/areas/governance/index.ts', code: `export * from '../../kernel/privacy/store';\n`, rule: 'huvela/boundaries', messageId: 'notThroughEntry' },
  { name: 'area reaches into another area', file: 'server/areas/governance/index.ts', code: `export * from '../people/directory/directory-at';\n`, rule: 'huvela/boundaries', messageId: 'notThroughEntry' },
  { name: 'area imports a Country Pack', file: 'server/areas/governance/index.ts', code: `export * from '../../packs/br';\n`, rule: 'huvela/boundaries', messageId: 'areaImport' },
  // Domain code imports nothing with I/O and never uses the system Date.
  { name: 'domain imports the database', file: 'server/kernel/calendar/domain/deadline.ts', code: `export { sql } from 'drizzle-orm';\n`, rule: 'huvela/boundaries', messageId: 'domainPackage' },
  { name: 'domain imports Node', file: 'server/areas/governance/domain/request.ts', code: `export { readFileSync } from 'node:fs';\n`, rule: 'huvela/boundaries', messageId: 'domainPackage' },
  { name: 'domain imports its module\'s store', file: 'server/kernel/calendar/domain/deadline.ts', code: `export { load } from '../store';\n`, rule: 'huvela/boundaries', messageId: 'domainImport' },
  { name: 'domain imports a non-pure entry point', file: 'server/kernel/calendar/domain/deadline.ts', code: `export { record } from '../../audit';\n`, rule: 'huvela/boundaries', messageId: 'domainImport' },
  { name: 'domain uses the system Date', file: 'server/kernel/time/domain/today.ts', code: `export const today = () => new Date();\n`, rule: 'no-restricted-globals' },
  { name: 'domain reads the clock', file: 'server/areas/governance/domain/due.ts', code: `export const now = () => Date.now();\n`, rule: 'no-restricted-globals' },
  { name: 'a pure kernel module imports I/O', file: 'server/kernel/ids/index.ts', code: `export { randomUUID } from 'node:crypto';\n`, rule: 'huvela/boundaries', messageId: 'domainPackage' },
  { name: 'a pure kernel module imports a non-pure one', file: 'server/kernel/quantities/index.ts', code: `export * from '../audit';\n`, rule: 'huvela/boundaries', messageId: 'pureModuleImport' },
  // Packs import ports and pure code, never stores.
  { name: 'pack imports a store', file: 'server/packs/br/calendar/holidays.ts', code: `export * from '../../../kernel/calendar/store';\n`, rule: 'huvela/boundaries', messageId: 'packImport' },
  { name: 'pack imports a non-pure entry point', file: 'server/packs/br/index.ts', code: `export * from '../../kernel/structure';\n`, rule: 'huvela/boundaries', messageId: 'packImport' },
  { name: 'pack imports another pack', file: 'server/packs/br/index.ts', code: `export * from '../generic';\n`, rule: 'huvela/boundaries', messageId: 'packImport' },
  // Routes and pages import only entry points.
  { name: 'route imports a store', file: 'server/api/huvela/ui/structure/legal-entities.get.ts', code: `export * from '../../../../kernel/structure/store';\n`, rule: 'huvela/boundaries', messageId: 'routeImport' },
  { name: 'route imports the composition root', file: 'server/api/huvela/ui/health.get.ts', code: `export * from '../../../composition';\n`, rule: 'huvela/boundaries', messageId: 'routeImport' },
  { name: 'page imports client internals', file: 'app/pages/huvela/settings/index.vue', code: `<script setup lang="ts">\nimport { useLanding } from '../../../areas/settings/use-landing';\n\nuseLanding();\n</script>\n`, rule: 'huvela/boundaries', messageId: 'pageImport' },
  { name: 'client entry reaches into another client entry', file: 'app/areas/governance/index.ts', code: `export * from '../../kernel/access/use-access';\n`, rule: 'huvela/boundaries', messageId: 'notThroughEntry' },
  // Client code never imports server code.
  { name: 'page imports server code', file: 'app/pages/huvela/index.vue', code: `<script setup lang="ts">\nimport { compose } from '../../../server/composition';\n\ncompose();\n</script>\n`, rule: 'huvela/boundaries', messageId: 'clientImportsServer' },
  { name: 'client entry imports server code', file: 'app/kernel/access/index.ts', code: `export * from '../../../server/kernel/access';\n`, rule: 'huvela/boundaries', messageId: 'clientImportsServer' },
  { name: 'Manifest fragment imports server code', file: 'manifest/access.ts', code: `export * from '../server/kernel/access';\n`, rule: 'huvela/boundaries', messageId: 'clientImportsServer' },
  // Host aliases hide the target.
  { name: 'Host alias', file: 'server/kernel/audit/index.ts', code: `export * from '~/server/kernel/ids';\n`, rule: 'huvela/boundaries', messageId: 'hostAlias' },
  // No file under an auto-imported folder.
  { name: 'file under server/utils', file: 'server/utils/format.ts', code: `export const format = 1;\n`, rule: 'huvela/no-auto-imported-folder' },
  { name: 'file under app/composables', file: 'app/composables/use-thing.ts', code: `export const useThing = 1;\n`, rule: 'huvela/no-auto-imported-folder' },
  { name: 'file under app/utils', file: 'app/utils/format.ts', code: `export const format = 1;\n`, rule: 'huvela/no-auto-imported-folder' },
  { name: 'file under shared/utils', file: 'shared/utils/format.ts', code: `export const format = 1;\n`, rule: 'huvela/no-auto-imported-folder' },
  // The database driver is the Host's choice, except in tests.
  { name: 'driver import outside the test folder', file: 'server/kernel/outbox/store.ts', code: `export { PGlite } from '@electric-sql/pglite';\n`, rule: 'no-restricted-imports' },
  // The module stack. AREA_ORDER: an area never imports one listed after it, on either side, not
  // even a type; `org` never importing `people` (ADR 0016) is a case of it.
  { name: 'org imports the people entry point', file: 'server/areas/org/structure/usage.ts', code: `export * from '../../people';\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  { name: 'org imports a people type', file: 'server/areas/org/positions/index.ts', code: `export type { Person } from '../../people';\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  { name: 'org client imports the people client entry', file: 'app/areas/org/structure/index.ts', code: `export * from '../../people';\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  { name: 'an area imports a later area', file: 'server/areas/time-off/absences/index.ts', code: `export { awayOn } from '../../worktime';\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  { name: 'an area imports a type of a later area', file: 'server/areas/pay/base/index.ts', code: `import type { PayrollRun } from '../../payroll';\n\nexport type Run = PayrollRun;\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  { name: 'a client area imports a later client area', file: 'app/areas/people/index.ts', code: `export * from '../governance';\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  { name: 'a client area imports a type of a later client area', file: 'app/areas/timeclock/index.ts', code: `export type { DayResult } from '../worktime';\n`, rule: 'huvela/boundaries', messageId: 'areaImportsLaterArea' },
  // AREA_IMPORTS: an earlier area its row does not list.
  { name: 'compensation imports pay', file: 'server/areas/compensation/structures/index.ts', code: `export { payFacts } from '../../pay';\n`, rule: 'huvela/boundaries', messageId: 'areaNotAllowed' },
  { name: 'timeclock imports org', file: 'server/areas/timeclock/journal/index.ts', code: `export type { Unit } from '../../org';\n`, rule: 'huvela/boundaries', messageId: 'areaNotAllowed' },
  { name: 'a client area imports an earlier client area its row does not list', file: 'app/areas/assets/index.ts', code: `export * from '../time-off';\n`, rule: 'huvela/boundaries', messageId: 'areaNotAllowed' },
  // KERNEL_ORDER: a kernel module imports only kernel modules listed before it.
  { name: 'a kernel module imports a later one', file: 'server/kernel/access/index.ts', code: `export { createTask } from '../tasks';\n`, rule: 'huvela/boundaries', messageId: 'kernelImportsLaterKernel' },
  { name: 'a kernel module imports a type of a later one', file: 'server/kernel/people-port/index.ts', code: `export type { AccessDecision } from '../access';\n`, rule: 'huvela/boundaries', messageId: 'kernelImportsLaterKernel' },
  { name: 'questionnaire imports devices', file: 'server/kernel/questionnaire/index.ts', code: `export * from '../devices';\n`, rule: 'huvela/boundaries', messageId: 'kernelImportsLaterKernel' },
  // KERNEL_DENIED: `timeclock` never imports `rules` or `approvals`, not even a type.
  { name: 'timeclock imports rules', file: 'server/areas/timeclock/capture/index.ts', code: `export { resolveRuleParameter } from '../../../kernel/rules';\n`, rule: 'huvela/boundaries', messageId: 'kernelDenied' },
  { name: 'timeclock imports a type of approvals', file: 'server/areas/timeclock/journal/marks.ts', code: `export type { RequestType } from '../../../kernel/approvals';\n`, rule: 'huvela/boundaries', messageId: 'kernelDenied' },
  { name: 'timeclock client imports the approvals client entry', file: 'app/areas/timeclock/index.ts', code: `export * from '../../kernel/approvals';\n`, rule: 'huvela/boundaries', messageId: 'kernelDenied' },
  // A server module in neither list.
  { name: 'an unlisted area', file: 'server/areas/payslips/index.ts', code: `export * from '../people';\n`, rule: 'huvela/boundaries', messageId: 'unlistedModule' },
  { name: 'an unlisted kernel module', file: 'server/kernel/guests/index.ts', code: `export * from '../access';\n`, rule: 'huvela/boundaries', messageId: 'unlistedModule' },
  // Registration functions only from `server/composition/` (and a module's `registration.ts`).
  { name: 'an area command registers a work handler', file: 'server/areas/people/management/commands.ts', code: `import { registerWorkHandler } from '../../../kernel/scheduler';\n\nregisterWorkHandler(undefined as never, () => undefined);\n`, rule: 'huvela/boundaries', messageId: 'registrationOutsideComposition' },
  { name: 'an area entry subscribes to an event', file: 'server/areas/time-off/index.ts', code: `import { subscribe } from '../../kernel/outbox';\n\nexport const listen = subscribe;\n`, rule: 'huvela/boundaries', messageId: 'registrationOutsideComposition' },
  { name: 'a kernel entry re-exports another module\'s registration', file: 'server/kernel/agenda/index.ts', code: `export { registerHomeCard } from '../nav';\n`, rule: 'huvela/boundaries', messageId: 'registrationOutsideComposition' },
  { name: 'a route registers a Request Type', file: 'server/api/huvela/ui/time-off/types.post.ts', code: `export { registerRequestType } from '../../../../kernel/approvals';\n`, rule: 'huvela/boundaries', messageId: 'registrationOutsideComposition' },
  // Directory, search and chart code of `people` reads only through the allow-listed query.
  { name: 'directory code reads another group', file: 'server/areas/people/directory/cards.ts', code: `export { persons } from '../identity/persons/schema';\n`, rule: 'huvela/directory-reads', messageId: 'directoryRead' },
  { name: 'directory code writes SQL', file: 'server/areas/people/directory/search.ts', code: `export { sql } from 'drizzle-orm';\n`, rule: 'huvela/directory-reads', messageId: 'directoryRead' },
  { name: 'directory code reads the database helpers', file: 'server/areas/people/directory/index.ts', code: `export * from '../../../db/schema/columns';\n`, rule: 'huvela/directory-reads', messageId: 'directoryRead' },
  { name: 'directory code reads another area', file: 'server/areas/people/directory/org-chart.ts', code: `export * from '../../org';\n`, rule: 'huvela/directory-reads', messageId: 'directoryRead' },
  { name: 'search code of another group bypasses the query', file: 'server/areas/people/identity/persons/search.ts', code: `export { personsTable } from './schema';\n`, rule: 'huvela/directory-reads', messageId: 'directoryRead' },
  { name: 'chart code reads the people entry point', file: 'server/areas/people/management/team-chart.ts', code: `export * from '../index';\n`, rule: 'huvela/directory-reads', messageId: 'directoryRead' },
  // The client allowlist (ADR 1000): the libraries of visual primitives only inside `app/kernel/visual`, nothing unlisted anywhere on the client.
  { name: 'a client area imports dagre', file: 'app/areas/org/structure/layout.ts', code: `export { layout } from '@dagrejs/dagre';\n`, rule: 'huvela/boundaries', messageId: 'visualPackage' },
  { name: 'a page imports a dagre type', file: 'app/pages/huvela/org/chart.vue', code: `<script setup lang="ts">\nimport type { GraphLabel } from '@dagrejs/dagre';\n\nconst labels: GraphLabel[] = [];\n</script>\n`, rule: 'huvela/boundaries', messageId: 'visualPackage' },
  { name: 'the visual module imports Vue Flow', file: 'app/kernel/visual/graph-layout.ts', code: `export { VueFlow } from '@vue-flow/core';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'the visual module imports TanStack Charts', file: 'app/kernel/visual/chart-tokens.ts', code: `export * from '@tanstack/charts';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'the visual module imports vue-draggable-plus', file: 'app/kernel/visual/sortable.ts', code: `export { useDraggable } from 'vue-draggable-plus';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'a page imports an unknown package', file: 'app/pages/huvela/index.vue', code: `<script setup lang="ts">\nimport { groupBy } from 'lodash-es';\n\ngroupBy([], 'id');\n</script>\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'a client entry imports an unknown package', file: 'app/kernel/tasks/index.ts', code: `export { format } from 'date-fns';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'a client plugin imports an unknown package', file: 'app/plugins/huvela-charts.client.ts', code: `export { Chart } from 'chart.js';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'the visual module imports a chart library other than UChart\'s', file: 'app/kernel/visual/ChartFrame.vue', code: `<script setup lang="ts">\nimport { VisXYContainer } from '@unovis/vue';\n\nconst chart = VisXYContainer;\n</script>\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'a client file imports a VueUse package other than core', file: 'app/areas/people/directory/index.ts', code: `export { useFuse } from '@vueuse/integrations/useFuse';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
  { name: 'a client file imports Node', file: 'app/kernel/documents/download.ts', code: `export { readFileSync } from 'node:fs';\n`, rule: 'huvela/boundaries', messageId: 'clientPackage' },
];

const ALLOWED: Omit<Fixture, 'rule' | 'messageId'>[] = [
  { name: 'kernel imports another kernel entry point', file: 'server/kernel/approvals/store.ts', code: `export * from '../audit';\nexport * from '../../kernel/ids/index';\n` },
  { name: 'kernel schema uses the column helpers', file: 'server/kernel/audit/schema.ts', code: `export { huvelaSchema } from '../../db/schema/columns';\n` },
  { name: 'module demo seed reads the demo story', file: 'server/kernel/structure/demo.ts', code: `export * from '../../demo';\n` },
  { name: 'area imports kernel and area entry points', file: 'server/areas/governance/index.ts', code: `export * from '../../kernel/privacy';\nexport * from '../people';\n` },
  { name: 'domain imports its own domain and pure modules', file: 'server/kernel/calendar/domain/deadline.ts', code: `export * from './business-days';\nexport * from '../../time';\nexport type { Clock } from '../../http';\nexport { z } from 'zod';\n` },
  { name: 'domain imports the pure disclosure kernel', file: 'server/kernel/questionnaire/domain/aggregate.ts', code: `export { suppressionLattice } from '../../disclosure';\n` },
  { name: 'domain test imports vitest', file: 'server/kernel/calendar/domain/deadline.test.ts', code: `import { expect, it } from 'vitest';\n\nit('runs', () => expect(1).toBe(1));\n` },
  { name: 'pack imports ports and pure modules', file: 'server/packs/br/calendar/holidays.ts', code: `export type { HolidaySource } from '../../../kernel/calendar/ports';\nexport * from '../../../kernel/time';\nexport * from './datasets';\n` },
  { name: 'composition root sees everything', file: 'server/composition/country.ts', code: `export * from '../packs/br';\nexport * from '../kernel/country/store';\n` },
  { name: 'demo list reads module demo seeds', file: 'server/demo/seeds.ts', code: `export * from '../kernel/structure/demo';\nexport * from '../areas/governance';\n` },
  { name: 'schema index re-exports module schemas', file: 'server/db/schema/index.ts', code: `export * from '../../kernel/audit/schema';\nexport * from './columns';\n` },
  { name: 'route imports entry points', file: 'server/api/huvela/ui/structure/legal-entities.get.ts', code: `export * from '../../../../kernel/structure';\n` },
  { name: 'plugin boots the composition root', file: 'server/plugins/composition.ts', code: `export * from '../composition';\n` },
  { name: 'page imports client entry points', file: 'app/pages/huvela/settings/index.vue', code: `<script setup lang="ts">\nimport { useLanding } from '../../../areas/settings';\n\nuseLanding();\n</script>\n` },
  { name: 'app config reads the Manifest', file: 'app/app.config.ts', code: `export { huvelaApp } from '../huvela.app';\n` },
  { name: 'test opens PGlite and reaches internals', file: 'test/structure/store.test.ts', code: `export { PGlite } from '@electric-sql/pglite';\nexport * from '../../server/kernel/structure/store';\n` },
  // Operation groups: area lists over group parts; a group's demo part reads the story.
  { name: 'area entry re-exports its operation groups', file: 'server/areas/people/index.ts', code: `export * from './identity/persons';\nexport * from './directory';\n` },
  { name: 'operation group demo part reads the demo story', file: 'server/areas/people/relationships/core/demo.ts', code: `export * from '../../../../demo';\n` },
  { name: 'people imports org', file: 'server/areas/people/relationships/placement/index.ts', code: `export * from '../../../org';\n` },
  { name: 'org imports kernel entry points and its own groups', file: 'server/areas/org/positions/index.ts', code: `export * from '../structure';\nexport * from '../../../kernel/structure';\n` },
  // The module stack: earlier areas a row lists, earlier kernel modules, and registrations where wiring lives.
  { name: 'worktime imports timeclock, people and org', file: 'server/areas/worktime/results/index.ts', code: `export * from '../../timeclock';\nexport type { Person } from '../../people';\nexport * from '../../org';\n` },
  { name: 'obligations imports payroll, benefits and pay', file: 'server/areas/obligations/register/index.ts', code: `export * from '../../payroll';\nexport * from '../../benefits';\nexport * from '../../pay';\n` },
  { name: 'occupational-health imports safety and time-off', file: 'server/areas/occupational-health/exams/index.ts', code: `export * from '../../safety';\nexport * from '../../time-off';\n` },
  { name: 'a client area imports an earlier client area its row lists', file: 'app/areas/worktime/index.ts', code: `export * from '../timeclock';\nexport * from '../people';\n` },
  { name: 'timeclock imports people and allowed kernel modules', file: 'server/areas/timeclock/capture/index.ts', code: `export * from '../../people';\nexport * from '../../../kernel/structure';\nexport * from '../../../kernel/calendar';\n` },
  { name: 'a kernel module imports earlier ones', file: 'server/kernel/agenda/index.ts', code: `export * from '../tasks';\nexport * from '../access';\nexport type { PeoplePort } from '../people-port';\n` },
  { name: 'questionnaire imports audience and disclosure', file: 'server/kernel/questionnaire/index.ts', code: `export * from '../audience';\nexport * from '../disclosure';\n` },
  { name: 'the composition root registers', file: 'server/composition/time-off.ts', code: `import { registerRequestType } from '../kernel/approvals';\nimport { subscribe } from '../kernel/outbox';\n\nexport const wiring = [registerRequestType, subscribe];\n` },
  { name: 'a module registration registers', file: 'server/areas/time-off/registration.ts', code: `import { registerWorkHandler } from '../../kernel/scheduler';\n\nexport const wiring = registerWorkHandler;\n` },
  { name: 'a group registration registers', file: 'server/areas/people/management/registration.ts', code: `import { subscribe } from '../../../kernel/outbox';\n\nexport const wiring = subscribe;\n` },
  { name: 'a plugin hands the composition lists to a registry', file: 'server/plugins/seeding.ts', code: `export { registerDefaults } from '../kernel/seeding';\n` },
  { name: 'a module calls its own registry', file: 'server/kernel/rules/agreements.ts', code: `export { registerRuleParameter } from './registry';\n` },
  { name: 'an area declares its own keys', file: 'server/areas/time-off/absences/events.ts', code: `export { defineEventType } from '../../../kernel/outbox';\nexport { defineRequestType } from '../../../kernel/approvals';\n` },
  { name: 'a route calls the command registerAgreement', file: 'server/api/huvela/ui/rules/agreements.post.ts', code: `export { registerAgreement } from '../../../../kernel/rules';\n` },
  { name: 'a test registers', file: 'test/kernel/scheduler/kinds.test.ts', code: `export { registerWorkHandler } from '../../../server/kernel/scheduler';\n` },
  // The allow-listed directory query and what directory code may still import.
  { name: 'the allow-listed query reads tables and other groups', file: 'server/areas/people/directory/directory-at.ts', code: `export { sql } from 'drizzle-orm';\nexport * from '../identity/persons/schema';\nexport * from '../../org';\n` },
  { name: 'directory code reads through the query and uses kernel entry points', file: 'server/areas/people/directory/cards.ts', code: `export * from './directory-at';\nexport * from '../../../kernel/http';\nexport type { Person } from '../identity/persons';\n` },
  { name: 'search code of another group reads through the query', file: 'server/areas/people/identity/persons/search.ts', code: `export * from '../../directory/directory-at';\n` },
  { name: 'the directory group declares its tables', file: 'server/areas/people/directory/schema.ts', code: `export { sql } from 'drizzle-orm';\nexport * from '../../../db/schema/columns';\nexport * from '../identity/persons/schema';\n` },
  // The client allowlist (ADR 1000).
  { name: 'the visual module imports dagre for layout', file: 'app/kernel/visual/graph-layout.ts', code: `export { default as dagre } from '@dagrejs/dagre';\n` },
  { name: 'the visual module re-exports an App Shell primitive', file: 'app/kernel/visual/index.ts', code: `import { ImansGraphCanvas as GraphCanvas } from '#components';\n\nexport { GraphCanvas };\n` },
  { name: 'a client area imports VueUse', file: 'app/areas/people/directory/index.ts', code: `export { useDebounceFn, useMediaQuery } from '@vueuse/core';\n` },
  { name: 'a page imports the platform base', file: 'app/pages/huvela/index.vue', code: `<script setup lang="ts">\nimport { computed } from 'vue';\nimport { useI18n } from '#imports';\nimport type { TableColumn } from '@nuxt/ui';\nimport { z } from 'zod';\nimport { today } from '@internationalized/date';\nimport { useImansSession } from '@imans/app-kit';\nimport { useBreakpoints } from '@vueuse/core';\n\nconst columns: TableColumn<unknown>[] = [];\nconst parts = [computed, useI18n, z, today, useImansSession, useBreakpoints, columns];\n</script>\n` },
  { name: 'a client entry imports the visual module through its entry', file: 'app/areas/org/structure/index.ts', code: `export * from '../../../kernel/visual';\n` },
  { name: 'server code keeps its own package rules', file: 'server/kernel/documents/store.ts', code: `export { format } from 'date-fns';\nexport { sql } from 'drizzle-orm';\n` },
];

type StackLists = {
  AREA_ORDER: string[];
  AREA_IMPORTS: Record<string, string[]>;
  KERNEL_ORDER: string[];
  KERNEL_DENIED: Record<string, string[]>;
};

const layoutRuleUrl = pathToFileURL(`${repoRoot}scripts/eslint/huvela-layout.mjs`).href;
const folders = (path: string) => readdirSync(`${repoRoot}packages/huvela/${path}`, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name);

describe('the module stack of the layout lint', () => {
  it('places every module folder of the layer, and keeps the stack\'s rows consistent', async () => {
    const stack = await import(layoutRuleUrl) as StackLists;
    for (const area of [...folders('server/areas'), ...folders('app/areas')]) expect(stack.AREA_ORDER, area).toContain(area);
    for (const module of folders('server/kernel')) expect(stack.KERNEL_ORDER, module).toContain(module);
    expect(Object.keys(stack.AREA_IMPORTS)).toEqual(stack.AREA_ORDER);
    for (const [area, allowed] of Object.entries(stack.AREA_IMPORTS)) {
      for (const other of allowed) expect(stack.AREA_ORDER.indexOf(other), `${area} imports ${other}`).toBeLessThan(stack.AREA_ORDER.indexOf(area));
    }
    const fixed = ['people-port', 'access', 'audience', 'disclosure', 'questionnaire', 'devices', 'tasks', 'agenda', 'action-plans', 'analytics'];
    expect(stack.KERNEL_ORDER.filter(module => fixed.includes(module))).toEqual(fixed);
    expect(stack.KERNEL_DENIED).toEqual({ timeclock: ['rules', 'approvals'] });
  });
});

type ClientLists = {
  CLIENT_PACKAGES: string[];
  VISUAL_PACKAGES: string[];
  VISUAL_MODULE: string;
};

describe('the client allowlist of the layout lint (ADR 1000)', () => {
  it('holds the platform libraries, and the ADR names the same lists', async () => {
    const lists = await import(layoutRuleUrl) as ClientLists;
    expect(lists.VISUAL_PACKAGES).toEqual(['@dagrejs/dagre']);
    expect(lists.CLIENT_PACKAGES).toEqual(expect.arrayContaining(['@imans/app-kit', '@imans/shell', 'vue', '#imports', '@nuxt/ui', '@vueuse/core', 'zod', '@internationalized/date']));
    expect(lists.VISUAL_MODULE).toBe('app/kernel/visual/');
    const adr = readdirSync(`${repoRoot}docs/adr`).find(file => file.startsWith('1000-'));
    expect(adr).toBeDefined();
    const text = readFileSync(`${repoRoot}docs/adr/${adr}`, 'utf8');
    for (const name of [...lists.CLIENT_PACKAGES, ...lists.VISUAL_PACKAGES]) expect(text, name).toContain(`\`${name}\``);
  });
});

describe('the layout lint (ADR 0010)', () => {
  it.each(VIOLATIONS)('refuses: $name', async ({ file, code, rule, messageId }) => {
    const errors = await layoutErrors(file, code);
    expect(errors).toContainEqual(messageId ? { rule, messageId } : expect.objectContaining({ rule }));
  });

  it.each(ALLOWED)('allows: $name', async ({ file, code }) => {
    expect(await layoutErrors(file, code)).toEqual([]);
  });
});
