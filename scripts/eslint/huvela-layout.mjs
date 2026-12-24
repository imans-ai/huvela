/**
 * The code layout of ADR 0010 as lint rules, for files of `packages/huvela`.
 *
 * - `huvela/boundaries`: the dependency direction. Every relative import is
 *   resolved to the place it lands in the layer (a kernel module, an area, a
 *   Country Pack, the composition root, a route, a page...) and checked against
 *   what the importing place may see. Host aliases (`~`, `@`) are refused
 *   because they resolve against whichever app mounts the layer and would hide
 *   the target from this rule.
 * - `huvela/no-auto-imported-folder`: no file under a folder Nitro or Nuxt
 *   auto-imports, since that turns helpers into globals and bypasses the rule
 *   above.
 * - `huvela/directory-reads`: code of the `people` area's `directory` operation group, and any
 *   search or chart file of `people`, reads only through the directory's allow-listed query file,
 *   so that what colleagues may see about each other is decided in one place.
 *
 * Inside `huvela/boundaries`, the module stack (ADR 0176):
 *
 * - `AREA_ORDER`: an area never imports an area listed after it, and imports
 *   an area listed before it only when `AREA_IMPORTS` (the stack's "May
 *   import" column) lists it; everything else is reached through ports wired
 *   in `server/composition/`. It holds on both sides (`server/areas`,
 *   `app/areas`) and for type-only imports. `org` never importing `people`
 *   (ADR 0016) is a case of it.
 * - `KERNEL_ORDER`: a server kernel module imports only kernel modules listed before it. ADR 0176
 *   fixes the relative order of `people-port`, `access`, `audience`, `disclosure`, `questionnaire`,
 *   `devices`, `tasks`, `agenda`, `action-plans` and `analytics`; the place of every other module
 *   is read from what it imported when the rule was written, a topological order of that graph:
 *
 *     errors, quantities, ids, time      the pure modules
 *     http, audit, seeding, nav,         the request and bookkeeping base
 *     numbering, outbox, scheduler
 *     country, timeline, periods         packs, Timelines, Period Locks
 *     people-port, structure, calendar   people and the employer structure
 *     access                             Access Decisions
 *     audience, disclosure, questionnaire, devices
 *     privacy, notifications, catalog,   what builds on access
 *     custom-fields, documents, rules,
 *     import, approvals
 *     tasks, inbox, agenda               work lists and the DP calendar
 *     action-plans, analytics            Action Plans and analytics
 *
 *   `inbox` sits before `agenda` so that a producer may register an Inbox
 *   source; nothing imports the Inbox's producers through it.
 * - `KERNEL_DENIED`: kernel modules an area never imports, not even a type
 *   (`timeclock`: `rules`, `approvals`, so that the formal record never
 *   depends on interpretation).
 * - A server module listed in neither order is refused (`unlistedModule`), so
 *   a new module takes its place in the stack before its first import. The
 *   lists may name modules whose folder does not exist yet: the rule only
 *   compares places, so they matter from the first file of that folder.
 *
 * `huvela/boundaries` also keeps the wiring of every registry in one place: a
 * registration function (any import named `register<Name>`, and the outbox's
 * `subscribe`; see `isRegistration`) of another module is imported only by
 * `server/composition/`, by a module's `registration.ts` (the function the
 * composition root calls for that module), by the server plugins that hand
 * the composition root's lists to their registries at boot, and by the two
 * built helpers of `REGISTRATION_HELPERS`. Tests may import them. A module
 * calls its own registries freely. `define<Name>` functions declare
 * the caller's own key (an event type, a Timeline, a Request Type) and attach
 * nothing to another module, so they stay importable where the key lives.
 *
 * `huvela/boundaries` also holds the packages client code may import (ADR
 * 1000): `CLIENT_PACKAGES` anywhere under `app/`, `VISUAL_PACKAGES` only under
 * `VISUAL_MODULE` (the client kernel module of visual primitives), and nothing
 * else. Server code keeps the rules above and the deny list of
 * `eslint.config.mjs`.
 *
 * Each message is proved to fire by `packages/huvela/test/lint/layout-rules.test.ts`.
 */
import path from 'node:path';

const LAYER = '/packages/huvela/';

/** The areas in the order of the module stack: an area never imports one listed after it. */
export const AREA_ORDER = [
  'org', 'people', 'governance', 'settings',
  'time-off', 'timeclock', 'worktime', 'pay', 'benefits', 'payroll', 'obligations', 'compensation', 'competencies',
  'goals', 'performance', 'learning', 'career', 'succession', 'recruiting', 'journeys', 'assets',
  'safety', 'occupational-health', 'issuance', 'wellbeing', 'services', 'climate', 'recognition', 'assessments',
  'intranet', 'insights',
];

const CORE = ['people', 'org'];

/**
 * The stack's "May import (besides the kernel)" column: the earlier areas each
 * area may import. `settings` is not a row of the stack ("stays as it is") and
 * imports no area.
 */
export const AREA_IMPORTS = {
  'org': [],
  'people': ['org'],
  'governance': CORE,
  'settings': [],
  'time-off': CORE,
  'timeclock': ['people'],
  'worktime': ['timeclock', ...CORE],
  'pay': CORE,
  'benefits': ['pay', ...CORE],
  'payroll': ['benefits', 'pay', ...CORE],
  'obligations': ['payroll', 'benefits', 'pay', ...CORE],
  'compensation': CORE,
  'competencies': CORE,
  'goals': CORE,
  'performance': ['competencies', ...CORE],
  'learning': ['competencies', ...CORE],
  'career': ['learning', 'competencies', ...CORE],
  'succession': ['career', 'learning', 'competencies', ...CORE],
  'recruiting': CORE,
  'journeys': CORE,
  'assets': CORE,
  'safety': ['time-off', ...CORE],
  'occupational-health': ['safety', 'time-off', ...CORE],
  'issuance': CORE,
  'wellbeing': CORE,
  'services': CORE,
  'climate': CORE,
  'recognition': CORE,
  'assessments': CORE,
  'intranet': CORE,
  'insights': CORE,
};

/** The server kernel modules in dependency order: a module imports only modules listed before it (see the header). */
export const KERNEL_ORDER = [
  'errors', 'quantities', 'ids', 'time',
  'http', 'audit', 'seeding', 'nav', 'numbering', 'outbox', 'scheduler',
  'country', 'timeline', 'periods',
  'people-port', 'structure', 'calendar',
  'access',
  'audience', 'disclosure', 'questionnaire', 'devices',
  'privacy', 'notifications', 'catalog', 'custom-fields', 'documents', 'rules', 'import', 'approvals',
  'tasks', 'inbox', 'agenda',
  'action-plans', 'analytics',
];

/** Kernel modules an area never imports, on either side, not even a type. */
export const KERNEL_DENIED = {
  timeclock: ['rules', 'approvals'],
};

/** Exported names that start like a registration but are not one (`registerAgreement` is a command of `rules`). */
export const NOT_REGISTRATIONS = ['registerAgreement'];

/**
 * Built files that import another module's registration function inside a
 * function only their module's registration calls.
 * The calls could move into the module's `registration.ts`.
 */
export const REGISTRATION_HELPERS = [
  'server/kernel/audit/events.ts', // `requireAuditEvents`, called by `composition/audit.ts`
  'server/kernel/notifications/access-notices.ts', // `registerAccessNotices`, called by `registration.ts`
];

/** Whether an imported name is a registration function: `register<Name>` or the outbox's `subscribe`. */
export function isRegistration(name) {
  return (/^register[A-Z]/.test(name) && !NOT_REGISTRATIONS.includes(name)) || name === 'subscribe';
}

/**
 * Kernel modules that are pure in their entirety: `domain/` code anywhere may import their entry
 * points. `disclosure` holds no state, so the suppression of every caller's `domain/` code goes
 * through it.
 */
export const PURE_KERNEL_MODULES = ['ids', 'time', 'quantities', 'errors', 'disclosure'];

/** Folders whose exports Nitro or Nuxt (compatibility version 4) turn into globals. */
export const AUTO_IMPORTED_FOLDERS = ['server/utils/', 'app/composables/', 'app/utils/', 'shared/utils/', 'shared/types/'];

/** The one file through which directory, search and chart code of `people` reads (`directory_at(date)`). */
export const DIRECTORY_QUERY = 'server/areas/people/directory/directory-at.ts';

/** The `directory` operation group's folder: every file in it obeys `huvela/directory-reads`. */
const DIRECTORY_GROUP = 'server/areas/people/directory/';

/**
 * The group's table declarations (the Visibility Restriction): they declare columns and read
 * nothing, so they may import the schema helpers like any other group's `schema.ts`.
 */
const DIRECTORY_SCHEMA = 'server/areas/people/directory/schema.ts';

/**
 * The packages any client file (`app/**`) may import (ADR 1000): the App Kit, the App Shell, Vue
 * and Nuxt (with Nuxt's virtual modules), Nuxt UI, VueUse, zod and the date library Nuxt UI uses.
 * An entry ending in `/*` names every package of a scope; any other entry also covers its subpaths.
 */
export const CLIENT_PACKAGES = [
  '@imans/app-kit', '@imans/shell',
  'vue', 'nuxt', '#imports', '#app', '#components',
  '@nuxt/ui', '@vueuse/core', 'zod', '@internationalized/date',
];

/** The platform libraries client code imports only inside `VISUAL_MODULE`, whose primitives every page uses instead (ADR 1000). */
export const VISUAL_PACKAGES = ['@dagrejs/dagre'];

/** The client kernel module of generic visual primitives: the one place `VISUAL_PACKAGES` are imported. */
export const VISUAL_MODULE = 'app/kernel/visual/';

/** Whether `source` is one of `packages` (see `CLIENT_PACKAGES` for the form of an entry). */
export function namesPackage(packages, source) {
  return packages.some(entry => (entry.endsWith('/*')
    ? source.startsWith(entry.slice(0, -1))
    : source === entry || source.startsWith(`${entry}/`)));
}

/** The only packages pure code may import: nothing that performs I/O. */
const PURE_PACKAGES = ['zod'];
const PURE_TEST_PACKAGES = ['vitest'];

const HOST_ALIAS = /^(?:~~?|@@?)(?:\/|$)/;
const SOURCE_EXTENSION = /\.(?:[cm]?[jt]s|vue)$/;

/** `packages/huvela`-relative posix path of a file, or `null` outside the layer. */
function layerPath(filename) {
  const posix = filename.split(path.sep).join('/');
  const at = posix.lastIndexOf(LAYER);
  return at === -1 ? null : posix.slice(at + LAYER.length);
}

/**
 * Where a layer path sits. `inner` is the path inside a module without its
 * extension; `''` or `'index'` is the module's entry point.
 */
function locate(rel) {
  const bare = rel.replace(SOURCE_EXTENSION, '');
  const parts = bare.split('/');
  const [top, folder, name] = parts;
  const module = (zone, family = null) => ({ rel, zone, family, module: name, inner: parts.slice(3).join('/') });
  const place = zone => ({ rel, zone, family: null, module: null, inner: parts.slice(2).join('/') });
  if (top === 'server') {
    if (folder === 'kernel' && name) return module('kernel', 'kernel');
    if (folder === 'areas' && name) return module('area', 'area');
    if (folder === 'packs' && name) return module('pack');
    if (folder === 'composition') return place('composition');
    if (folder === 'demo') return place('demo');
    if (folder === 'db') return place('db');
    if (folder === 'api' || folder === 'routes' || folder === 'middleware') return place('route');
    if (folder === 'plugins') return place('plugin');
    return place('server');
  }
  if (top === 'app') {
    if (folder === 'kernel' && name) return module('client-module', 'kernel');
    if (folder === 'areas' && name) return module('client-module', 'area');
    if (folder === 'pages' || folder === 'layouts') return place('page');
    return place('client');
  }
  if (top === 'manifest') return { rel, zone: 'manifest', family: null, module: null, inner: parts.slice(1).join('/') };
  if (top === 'test') return { rel, zone: 'test', family: null, module: null, inner: '' };
  return { rel, zone: 'root', family: null, module: null, inner: bare };
}

const isServer = place => place.rel.startsWith('server/');
const isClient = place => place.rel.startsWith('app/');
const isModule = place => place.zone === 'kernel' || place.zone === 'area';
const isEntry = place => (isModule(place) || place.zone === 'pack' || place.zone === 'client-module') && (place.inner === '' || place.inner === 'index');
const isPureModule = place => place.zone === 'kernel' && PURE_KERNEL_MODULES.includes(place.module);
const isDomain = place => (isModule(place) || place.zone === 'pack') && place.inner.split('/').includes('domain');
const sameModule = (a, b) => a.zone === b.zone && a.family === b.family && a.module !== null && a.module === b.module;
const isSchemaIndex = place => place.zone === 'db' && (place.inner === 'schema' || place.inner === 'schema/index');
const isTestFile = rel => /\.test\.[cm]?[jt]s$/.test(rel);
/** A module's demo seed: its `demo.ts`, or an operation group's part (`<group>/demo.ts`) of an area's list. */
const isDemoSeed = place => place.inner === 'demo' || place.inner.endsWith('/demo');
/** A module's registration function, called only by the composition root: `<module>/registration.ts` or `<module>/<group>/registration.ts`. */
const isModuleRegistration = place => isModule(place) && (place.inner === 'registration' || place.inner.endsWith('/registration'));

/**
 * The module stack's verdict for an import between two modules on one side
 * (`AREA_ORDER`, `AREA_IMPORTS`, `KERNEL_ORDER`, `KERNEL_DENIED`), or `null`.
 * Type-only imports obey it too.
 */
function stackVerdict(from, to) {
  if (from.family === null || to.family === null || isServer(from) !== isServer(to) || sameModule(from, to)) return null;
  if (from.family === 'area' && to.family === 'area') {
    if (!AREA_ORDER.includes(from.module) || !AREA_ORDER.includes(to.module)) return isServer(from) ? 'unlistedModule' : null;
    if (AREA_ORDER.indexOf(to.module) > AREA_ORDER.indexOf(from.module)) return 'areaImportsLaterArea';
    return AREA_IMPORTS[from.module]?.includes(to.module) ? null : 'areaNotAllowed';
  }
  if (from.family === 'area' && to.family === 'kernel') {
    return KERNEL_DENIED[from.module]?.includes(to.module) ? 'kernelDenied' : null;
  }
  if (from.family === 'kernel' && to.family === 'kernel' && isServer(from)) {
    if (!KERNEL_ORDER.includes(from.module) || !KERNEL_ORDER.includes(to.module)) return 'unlistedModule';
    return KERNEL_ORDER.indexOf(to.module) > KERNEL_ORDER.indexOf(from.module) ? 'kernelImportsLaterKernel' : null;
  }
  return null;
}

/** The message id for an import from `from` to `to`, or `null` when the layout allows it. */
function verdict(from, to, typeOnly) {
  if (from.zone === 'test') return null;
  if ((isClient(from) || from.zone === 'manifest') && isServer(to)) return 'clientImportsServer';
  const pureViolation = isPureModule(from) && !isDomain(from) && !sameModule(from, to) && !(isEntry(to) && isPureModule(to));
  if (pureViolation) return 'pureModuleImport';
  const stack = stackVerdict(from, to);
  if (stack) return stack;

  if (isDomain(from)) {
    if (sameModule(from, to) && (isDomain(to) || typeOnly)) return null;
    if (isEntry(to) && (isPureModule(to) || (typeOnly && isModule(to)))) return null;
    return 'domainImport';
  }
  if (isPureModule(from)) {
    if (sameModule(from, to) || (isEntry(to) && isPureModule(to))) return null;
    return 'pureModuleImport';
  }

  switch (from.zone) {
    case 'kernel':
      if (sameModule(from, to)) return null;
      if (to.zone === 'kernel') return isEntry(to) ? null : 'notThroughEntry';
      if (to.zone === 'db' && !isSchemaIndex(to)) return null;
      if (from.inner === 'demo' && to.zone === 'demo' && (to.inner === '' || to.inner === 'index')) return null;
      return 'kernelImportsOutward';
    case 'area':
      if (sameModule(from, to)) return null;
      if (isModule(to)) return isEntry(to) ? null : 'notThroughEntry';
      if (to.zone === 'db' && !isSchemaIndex(to)) return null;
      if (isDemoSeed(from) && to.zone === 'demo' && (to.inner === '' || to.inner === 'index')) return null;
      return 'areaImport';
    case 'pack':
      if (sameModule(from, to)) return null;
      if (isModule(to) && to.inner === 'ports') return null;
      if (isEntry(to) && isPureModule(to)) return null;
      return 'packImport';
    case 'composition':
      return isServer(to) ? null : 'compositionImport';
    case 'demo':
      if (to.zone === 'demo') return null;
      if (isModule(to) && (isEntry(to) || to.inner === 'demo')) return null;
      if (to.zone === 'db' && !isSchemaIndex(to)) return null;
      return 'demoImport';
    case 'db':
      if (to.zone === 'db') return null;
      if (isSchemaIndex(from)) return isModule(to) && to.inner === 'schema' ? null : 'schemaIndexImport';
      return isEntry(to) && isPureModule(to) ? null : 'schemaIndexImport';
    case 'route':
      return isModule(to) && isEntry(to) ? null : 'routeImport';
    case 'plugin':
      if (isModule(to) && isEntry(to)) return null;
      if ((to.zone === 'composition' || to.zone === 'demo') && (to.inner === '' || to.inner === 'index')) return null;
      return 'pluginImport';
    case 'page':
      return to.zone === 'client-module' && isEntry(to) ? null : 'pageImport';
    case 'client-module':
      if (sameModule(from, to)) return null;
      if (to.zone === 'client-module') return isEntry(to) ? null : 'notThroughEntry';
      return isClient(to) ? null : 'clientModuleImport';
    case 'manifest':
      return to.zone === 'manifest' ? null : 'manifestImport';
    default:
      return null;
  }
}

function isTypeOnly(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return true;
  const specifiers = node.specifiers ?? [];
  return specifiers.length > 0 && specifiers.every(s => s.importKind === 'type' || s.exportKind === 'type');
}

/** The first registration function a declaration imports or re-exports by name, or `null`. */
function registrationName(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return null;
  for (const specifier of node.specifiers ?? []) {
    if (specifier.importKind === 'type' || specifier.exportKind === 'type') continue;
    const imported = specifier.type === 'ImportSpecifier' ? specifier.imported : specifier.type === 'ExportSpecifier' ? specifier.local : null;
    const name = imported?.name ?? imported?.value;
    if (typeof name === 'string' && isRegistration(name)) return name;
  }
  return null;
}

const boundaries = {
  meta: {
    type: 'problem',
    docs: { description: 'Enforce the dependency direction of ADR 0010 inside packages/huvela.' },
    schema: [],
    messages: {
      hostAlias: 'Use a relative import: `{{source}}` resolves against the app that mounts the layer, not against Huvela (ADR 0010).',
      clientImportsServer: 'Client code never imports server code (ADR 0010): `{{source}}`.',
      areaImportsLaterArea: 'Module stack (AREA_ORDER, ADR 0176): the area `{{from}}` never imports `{{to}}`, which comes after it, not even a type (`org` never imports `people`, ADR 0016). Declare a port in `{{from}}` and let `{{to}}` register its answer from `server/composition/`: `{{source}}`.',
      areaNotAllowed: 'Module stack (AREA_IMPORTS, ADR 0176): the area `{{from}}` may import only {{allowed}} of the areas; reach `{{to}}` through a port wired in `server/composition/`: `{{source}}`.',
      kernelImportsLaterKernel: 'Module stack (KERNEL_ORDER, ADR 0176): the kernel module `{{from}}` imports only kernel modules listed before it, and `{{to}}` comes after it. Declare a port in `{{from}}` and register the answer from `server/composition/`: `{{source}}`.',
      kernelDenied: 'Module stack (KERNEL_DENIED, ADR 0176): the area `{{from}}` never imports the kernel module `{{to}}`, not even a type: `{{source}}`.',
      unlistedModule: 'Module stack (ADR 0176): `{{from}}` and `{{to}}` must both be listed in AREA_ORDER or KERNEL_ORDER of `scripts/eslint/huvela-layout.mjs`; give a new module its place in the stack before it imports or is imported: `{{source}}`.',
      registrationOutsideComposition: 'Registration functions (`{{name}}`) are imported only by `server/composition/` and a module\'s `registration.ts`, so that a registry\'s wiring lives in one place (ADR 0176): `{{source}}`.',
      notThroughEntry: 'Import another module only through its entry point (`server/kernel/<module>`, `server/areas/<area>`, `app/<kernel|areas>/<module>`), not `{{source}}`.',
      domainImport: '`domain/` code is pure: it imports its own module\'s `domain/` files, the entry points of the pure kernel modules ({{pure}}) and `import type` from module entry points, never `{{source}}`.',
      pureModuleImport: 'The pure kernel modules ({{pure}}) import only each other\'s entry points: `{{source}}`.',
      domainPackage: '`{{source}}` is not allowed in pure code; it may import only: {{allowed}}.',
      kernelImportsOutward: 'A kernel module never imports areas, Country Packs, the composition root, the demo, routes or pages; declare a port and register the handler in `server/composition/` (ADR 0010): `{{source}}`.',
      areaImport: 'An area imports kernel modules and other areas through their entry points and the schema column helpers, nothing else; Country Packs reach it through the composition root: `{{source}}`.',
      packImport: 'A Country Pack imports only its own files, `ports.ts` of a module and the pure kernel modules ({{pure}}), never a store or an entry point: `{{source}}`.',
      compositionImport: 'The composition root wires server code only: `{{source}}`.',
      demoImport: 'The demo imports module entry points and their `demo.ts` seeds only: `{{source}}`.',
      schemaIndexImport: 'The schema index re-exports each module\'s `schema.ts`; column helpers import only the pure kernel modules: `{{source}}`.',
      routeImport: 'Routes are thin: they import only module entry points (`server/kernel/<module>`, `server/areas/<area>`), not `{{source}}`.',
      pluginImport: 'Server plugins import the composition root, the demo runner or module entry points only: `{{source}}`.',
      pageImport: 'Pages and layouts are thin: they import only client entry points (`app/kernel/<module>`, `app/areas/<area>`), not `{{source}}`.',
      clientModuleImport: 'A client entry imports its own files, other client entry points and client code only: `{{source}}`.',
      visualPackage: '`{{source}}` is imported only inside `app/kernel/visual` (ADR 1000); use or add a primitive there and import it through `app/kernel/visual`.',
      clientPackage: 'Client code imports only the App Kit, the App Shell and the platform libraries of ADR 1000 ({{allowed}}), not `{{source}}`; propose a new library by amending that ADR.',
      manifestImport: 'A Manifest fragment is data: it imports only from `manifest/` and `@imans/app-kit`, not `{{source}}`.',
    },
  },
  create(context) {
    const rel = layerPath(context.filename);
    if (rel === null) return {};
    const from = locate(rel);
    const pureCode = isDomain(from) || isPureModule(from);
    const allowedPackages = isTestFile(rel) ? [...PURE_PACKAGES, ...PURE_TEST_PACKAGES] : PURE_PACKAGES;
    const pure = PURE_KERNEL_MODULES.join(', ');

    function check(node, sourceNode) {
      if (!sourceNode || typeof sourceNode.value !== 'string') return;
      const source = sourceNode.value;
      if (HOST_ALIAS.test(source)) {
        context.report({ node: sourceNode, messageId: 'hostAlias', data: { source } });
        return;
      }
      if (!source.startsWith('.')) {
        const root = source.startsWith('@') ? source.split('/').slice(0, 2).join('/') : source.split('/')[0];
        if (pureCode && !allowedPackages.includes(root)) {
          context.report({ node: sourceNode, messageId: 'domainPackage', data: { source, allowed: allowedPackages.join(', ') } });
        }
        else if (isClient(from) && !isTestFile(rel)) checkClientPackage(sourceNode, source);
        return;
      }
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), source));
      if (target.startsWith('../')) return;
      const to = locate(target);
      const messageId = verdict(from, to, isTypeOnly(node));
      if (messageId) {
        const allowed = (AREA_IMPORTS[from.module] ?? []).map(area => `\`${area}\``).join(', ') || 'none';
        context.report({ node: sourceNode, messageId, data: { source, pure, from: from.module, to: to.module, allowed } });
        return;
      }
      const registration = registrationName(node);
      if (registration && registersOutsideComposition(to)) {
        context.report({ node: sourceNode, messageId: 'registrationOutsideComposition', data: { source, name: registration } });
      }
    }

    /** The client allowlist of ADR 1000: `CLIENT_PACKAGES` anywhere, `VISUAL_PACKAGES` only in `VISUAL_MODULE`. */
    function checkClientPackage(sourceNode, source) {
      if (namesPackage(CLIENT_PACKAGES, source)) return;
      if (namesPackage(VISUAL_PACKAGES, source)) {
        if (!rel.startsWith(VISUAL_MODULE)) context.report({ node: sourceNode, messageId: 'visualPackage', data: { source } });
        return;
      }
      context.report({ node: sourceNode, messageId: 'clientPackage', data: { source, allowed: CLIENT_PACKAGES.join(', ') } });
    }

    /** Whether this file may not import a registration function from `to`. */
    function registersOutsideComposition(to) {
      if (!isServer(from) || isTestFile(rel) || REGISTRATION_HELPERS.includes(rel)) return false;
      if (from.zone === 'composition' || from.zone === 'plugin' || isModuleRegistration(from)) return false;
      return isModule(to) && !sameModule(from, to);
    }

    return {
      ImportDeclaration: node => check(node, node.source),
      ExportNamedDeclaration: node => check(node, node.source),
      ExportAllDeclaration: node => check(node, node.source),
      ImportExpression: node => check(node, node.source),
    };
  },
};

const noAutoImportedFolder = {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse files under folders Nitro and Nuxt auto-import.' },
    schema: [],
    messages: {
      autoImported: '`{{folder}}` is auto-imported by Nitro/Nuxt, which turns its exports into globals and defeats the boundary lint. Put this file in its module (`server/kernel/<module>`, `server/areas/<area>`, `app/<kernel|areas>/<module>`; ADR 0010).',
    },
  },
  create(context) {
    const rel = layerPath(context.filename);
    const folder = rel && AUTO_IMPORTED_FOLDERS.find(prefix => rel.startsWith(prefix));
    if (!folder) return {};
    return {
      Program: node => context.report({ node, messageId: 'autoImported', data: { folder } }),
    };
  },
};

/** Directory, search or chart code of `people`, other than the allow-listed query itself. */
function readsThroughDirectory(rel) {
  if (rel === DIRECTORY_QUERY || rel === DIRECTORY_SCHEMA || isTestFile(rel)) return false;
  if (rel.startsWith(DIRECTORY_GROUP)) return true;
  const base = rel.slice(rel.lastIndexOf('/') + 1).replace(SOURCE_EXTENSION, '');
  return rel.startsWith('server/areas/people/') && /(?:search|chart)/.test(base);
}

const directoryReads = {
  meta: {
    type: 'problem',
    docs: { description: 'Directory, search and chart code of the people area reads only through the allow-listed directory query.' },
    schema: [],
    messages: {
      directoryRead: 'Directory, search and chart code reads only through the allow-listed directory query (`{{query}}`), never `{{source}}`. Add what the screen needs to that query, where the allow-list and the access projection apply.',
    },
  },
  create(context) {
    const rel = layerPath(context.filename);
    if (rel === null || !readsThroughDirectory(rel)) return {};
    const query = DIRECTORY_QUERY;

    function check(node, sourceNode) {
      if (!sourceNode || typeof sourceNode.value !== 'string' || isTypeOnly(node)) return;
      const source = sourceNode.value;
      let refused;
      if (!source.startsWith('.')) {
        refused = source === 'drizzle-orm' || source.startsWith('drizzle-orm/');
      }
      else {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), source));
        const place = locate(target);
        if (place.zone === 'db') refused = true;
        else if (place.zone === 'area' && place.module === 'people') refused = !`${target}/`.startsWith(DIRECTORY_GROUP);
        else refused = place.zone === 'area';
      }
      if (refused) context.report({ node: sourceNode, messageId: 'directoryRead', data: { source, query } });
    }

    return {
      ImportDeclaration: node => check(node, node.source),
      ExportNamedDeclaration: node => check(node, node.source),
      ExportAllDeclaration: node => check(node, node.source),
      ImportExpression: node => check(node, node.source),
    };
  },
};

export default {
  meta: { name: 'huvela-layout' },
  rules: {
    'boundaries': boundaries,
    'no-auto-imported-folder': noAutoImportedFolder,
    'directory-reads': directoryReads,
  },
};
