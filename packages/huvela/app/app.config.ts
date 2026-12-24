import { huvelaApp } from '../huvela.app';

// Registers Huvela with whichever Host mounts this layer. Nuxt merges appConfig
// across layers and defu concatenates arrays, so the App Shell's empty
// `imansApps: []` plus this one yields `[huvelaApp]`.
//
// Assigned to a variable rather than inlined: the extra `dbSchema` /
// `migrationsAsset` / `uiLocales` keys would otherwise trip the excess-property
// check against the shell's `ImansAppManifest[]`.
const imansApps = [huvelaApp];

export default defineAppConfig({ imansApps });
