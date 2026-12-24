/**
 * Huvela standalone — the OSS Host with the Huvela app mounted.
 *
 * The App Shell is deliberately *not* named here: `@imans/host` extends it.
 * Naming it as well mounts the shell twice under pnpm's isolated layout (the
 * app's copy and the Host's resolve to two store paths, and Nuxt dedupes
 * layers by resolved `rootDir`). `pnpm shell:doctor` therefore points at the
 * vendored Host until doctor follows a layer's own `extends`.
 */
export default defineNuxtConfig({
  extends: ['@imans/host', '@imans/huvela'],

  devtools: { enabled: false },

  app: {
    head: {
      title: 'Huvela',
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },

  runtimeConfig: {
    // The Host's default is another app's directory.
    pgliteDir: '.data/huvela',
  },

  future: { compatibilityVersion: 4 },
  compatibilityDate: '2026-08-01',

  // The vendored @imans/app-kit and @imans/host ship TypeScript source. Installed
  // from tarballs they sit under node_modules, which Nitro's esbuild transform skips by default.
  nitro: {
    esbuild: { options: { exclude: /node_modules\/(?!\.pnpm\/@imans\+|@imans\/)/ } },
  },

  typescript: {
    strict: true,
    tsConfig: {
      // The vendored Host's Team page binds `z.string()`
      // form state to a `USelect` typed `HostRole`, which fails under
      // this workspace's dependencies. Vendored code is typechecked upstream.
      exclude: ['../../../node_modules/.pnpm/@imans+host@*/node_modules/@imans/host/app/pages/settings/users.vue'],
    },
  },

  // Huvela's domain is Brazilian labour administration: pt-BR until the user
  // picks a language, never the browser's.
  i18n: { defaultLocale: 'pt-br', detectBrowserLanguage: false },
});
