/**
 * Server entry point of the `http` kernel module: the request context, the route wrapper and the
 * command runner (ADR 0010).
 *
 * The module's only public surface. What it hides: transaction handling, idempotency storage and
 * replay, version comparison, the error-to-HTTP mapping and how a context is built from a Host.
 *
 * - Routes: `defineHuvelaRoute({ permission, input, operation })` is the whole route file.
 * - Entry points: `defineCommand(name, run)` and `defineQuery(name, run)`; `run(ctx, input)`
 *   gets the context with its transaction (`ctx.tx`). A command called with `{ expectedVersion }`
 *   compares it through `ctx.expectVersion(current)`; with `{ idempotencyKey }` a repeat returns
 *   the first result.
 * - Other kernel modules: `defineContribution` (a per-request value built lazily, such as the
 *   access context), `defineTransactionState` and `registerCommitCheck` (run before every
 *   outermost command commits), and `afterCommit` (work queued for after the commit).
 * - List reads: `listParams`, `listOf`, `listOfText`, `listOfIds` and `periodParams` for their input; `pageOf`,
 *   `searchWords`, `matchesWords` and `inPeriod` to filter and page rows already read (`ListPage`).
 * - Contexts are built by the wrapper, by `contextForJob` for background jobs and by the test
 *   harness through `createContext`; operations never build one. `withClock(ctx, clock)` gives a
 *   copy that reads another clock, for the demo story's past and tests; `withActor(ctx, actor,
 *   permissions)` a copy acting as another Host User, for a demo seed that reads as a persona
 *   would and tests (both refused in production).
 */
export { contextForJob, createContext, defineContribution, defineTransactionState, withActor, withClock, withJobAuthority } from './context';
export type {
  Actor, CommandContext, Context, ContextInput, Contribution, MachineActor, OperationContext, Provision, RequestOrigin, Transaction,
  TransactionState, UserActor,
} from './context';
export { afterCommit, commandSavepoint, defineCommand, defineQuery, registerCommitCheck } from './operations';
export type { Command, CommandOptions, CommitCheck, Query } from './operations';
export { ANY_SESSION, configureRequestContext, defineHuvelaRoute, describeHuvelaRoute, httpStatusOf, registerDemoPermissionSource } from './route';
export { demoEnabled, enableDemoInstallation, isDemoLoad } from './demo-mode';
export type { HuvelaRoute, InternalErrorBody, RequestSettings } from './route';
export { health } from './health';
export { LIST_PAGE_SIZE, foldForSearch, inPeriod, listOf, listOfIds, listOfText, listParams, matchesWords, pageOf, pageWindow, periodParams, searchWords } from './lists';
export type { ListPage } from './lists';
