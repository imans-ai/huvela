import { enableDemoInstallation } from '../kernel/http';

// Only registered by an opt-in build. The runtime opt-in is checked at each boot.
export default defineNitroPlugin(() => {
  if (enableDemoInstallation(useRuntimeConfig().huvelaDemo)) {
    console.info('[huvela] Demonstration installation is on: fictional data');
  }
});
