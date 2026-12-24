/**
 * @imans/huvela — the Huvela app layer.
 *
 * Depends only on @imans/app-kit and the App Shell its Host mounts. Pages live
 * under /huvela/*, the screens' own API under /api/huvela/ui/*, data under the
 * Postgres schema `huvela`. The Host that mounts this layer supplies session,
 * permissions, database, storage and jobs through the App Kit seams
 * (docs/adr/0001).
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { huvelaApp } from './huvela.app';

const demoBuild = process.env.HUVELA_DEMO_BUILD === '1';
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const demoClient = local('./app/kernel/access/demo-plugin.ts');
const personaRoute = '/api/huvela/ui/access/personas';
const demoHandlers = [
  { middleware: true as const, handler: local('./server/demo/middleware.ts') },
  { route: personaRoute, method: 'get' as const, handler: local('./server/demo/personas.get.ts') },
  { route: `${personaRoute}/permissions`, method: 'get' as const, handler: local('./server/demo/persona-permissions.get.ts') },
  { route: `${personaRoute}/switch`, method: 'post' as const, handler: local('./server/demo/persona-switch.post.ts') },
  { route: `${personaRoute}/leave`, method: 'post' as const, handler: local('./server/demo/persona-leave.post.ts') },
];

/**
 * The UI languages the layer ships, mapped to their BCP 47 tag. The tags match
 * the Host's and the shell's exactly: @nuxtjs/i18n merges layer locales by
 * `code` and silently drops a file whose tags disagree.
 */
const HUVELA_UI_LOCALES = { 'en': 'en-US', 'es': 'es-ES', 'pt-br': 'pt-BR' } as const;

/** Every `<module>.json` of one locale, relative to the layer's `i18n/locales/`, in a stable order. */
function localeFiles(code: string): string[] {
  const dir = fileURLToPath(new URL(`./i18n/locales/${code}/`, import.meta.url));
  return readdirSync(dir).filter(file => file.endsWith('.json')).sort().map(file => `${code}/${file}`);
}

export default defineNuxtConfig({

  plugins: demoBuild ? [demoClient] : [],
  $development: { plugins: demoBuild ? [] : [demoClient] },
  $meta: { name: 'huvela' },

  runtimeConfig: {
    huvelaDemo: '',
    huvelaDemoSuggestedRoles: huvelaApp.suggestedRoles,
  },

  nitro: {
    /**
     * The committed migrations travel in the server bundle, not as a folder on
     * disk: `.output/` has no `packages/huvela/drizzle/`. The Host reads them
     * back as `assets:huvela-db` — the manifest's `migrationsAsset`.
     */
    serverAssets: [{ baseName: 'huvela-db', dir: fileURLToPath(new URL('./drizzle', import.meta.url)) }],
    // `@imans/app-kit` ships TypeScript source from a vendored tarball
    // (node_modules): bundle it...
    externals: { inline: ['@imans/app-kit'] },
    // Unlisted in a default production bundle: there is nothing a runtime flag can activate.
    handlers: demoBuild ? demoHandlers : demoHandlers.map(handler => ({ ...handler, env: 'dev' as const })),
    plugins: demoBuild ? [local('./server/demo/boot.ts')] : [],
  },

  hooks: {
    /**
     * ...and transpile it: Nuxt excludes every node_modules path that is not a
     * layer from Nitro's esbuild. Carved out here rather than in the Host
     * config so any Host that mounts this layer gets it.
     */
    'nitro:config'(nitro) {
      const options = (nitro.esbuild ??= {}).options ??= {};
      // The server runs on Node 22. Nitro's default target (es2019) cannot express
      // the BigInt literals the exact-arithmetic kernel uses.
      options.target = 'es2022';
      const patterns = [options.exclude ?? [/node_modules/]].flat().filter((item): item is RegExp => item instanceof RegExp);
      options.exclude = patterns.map(pattern => new RegExp(
        `^(?![\\s\\S]*[\\\\/]@imans[\\\\/]app-kit[\\\\/])[\\s\\S]*?(?:${pattern.source})`,
        pattern.flags.replace('g', ''),
      ));
    },
    /**
     * Keeps the screens API out of Nitro's typed route map (`InternalApi`). Every route there is
     * matched against every other inside the type of a `$fetch` call that names its response type
     * (`$fetch<T>(path, opts)`), so the cost grows with the square of the route count; past about
     * 250 routes the Host's own call in `useHostContext` failed typecheck with TS2589. Huvela's
     * routes add nothing to that map: `defineHuvelaRoute` returns an untyped `EventHandler` and the
     * client reads them through `useScreensFetch`, typed by each screen. Every later route is
     * covered without further work.
     */
    'nitro:init'(nitro) {
      nitro.hooks.hook('types:extend', (types) => {
        types.routes = Object.fromEntries(Object.entries(types.routes).filter(([route]) => !route.startsWith('/api/huvela/')));
      });
    },
  },

  /**
   * One locale file per module so parallel work never edits the same JSON.
   * Files are discovered from `i18n/locales/<code>/`, so adding a module's file
   * needs no edit here; `scripts/i18n-parity.mjs` holds the three locales to
   * the same files and keys.
   */
  i18n: {
    locales: Object.entries(HUVELA_UI_LOCALES).map(([code, language]) => ({
      code,
      language,
      files: localeFiles(code),
    })),
  },

  /**
   * The Huvela mark ("Broto": a stem and two leaves from one point) as an icon
   * collection, so the manifest, the shell and any Host refer to it by name
   * (`i-huvela-mark`) and it takes the colour of the text around it.
   */
  icon: { customCollections: [{ prefix: 'huvela', dir: local('./icons') }] },
});
