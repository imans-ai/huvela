let installation = false;

/** Only the explicitly bundled Nitro boot plugin calls this in production. */
export function enableDemoInstallation(runtime: unknown): boolean {
  installation = runtime === 'on';
  return installation;
}

export function demoEnabled(): boolean {
  return installation || developmentToolsEnabled();
}

export function developmentToolsEnabled(): boolean {
  return import.meta.dev ?? process.env.NODE_ENV !== 'production';
}

/** Seed-only authority belongs to the outermost transaction, never a request or a nested command. */
export function isDemoLoad(operation: string | undefined): boolean {
  return demoEnabled() && operation === 'demo.load';
}
