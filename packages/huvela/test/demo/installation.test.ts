import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('demo installation build wiring', () => {
  it('ships no production demo entry point when only the runtime variable is set', async () => {
    vi.stubEnv('HUVELA_DEMO_BUILD', '');
    vi.stubEnv('NUXT_HUVELA_DEMO', 'on');
    vi.stubGlobal('defineNuxtConfig', (config: unknown) => config);
    const { default: config } = await import('../../nuxt.config');
    expect(config.nitro?.handlers?.every(handler => handler.env === 'dev')).toBe(true);
    expect(config.nitro?.plugins).toEqual([]);
    expect(config.plugins).toEqual([]);
  });

  it('ships the server and client entry points when opted in at build time, with runtime off by default', async () => {
    vi.stubEnv('HUVELA_DEMO_BUILD', '1');
    vi.stubGlobal('defineNuxtConfig', (config: unknown) => config);
    const { default: config } = await import('../../nuxt.config');
    expect(config.nitro?.handlers?.filter(handler => handler.env !== 'dev')).toHaveLength(5);
    expect(config.nitro?.plugins).toEqual([expect.stringMatching(/\/demo\/boot\.ts$/)]);
    expect(config.plugins).toEqual([expect.stringMatching(/\/access\/demo-plugin\.ts$/)]);
    expect(config.runtimeConfig?.huvelaDemo).toBe('');
  });
});
