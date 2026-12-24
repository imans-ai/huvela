import { useMediaQuery } from '@vueuse/core';
import { describe, expect, it } from 'vitest';
import { createSSRApp, h, onServerPrefetch, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { blankTableHeader, installShellViewport, watchScreenData } from '../../app/kernel/screens/first-render';
import { holdPreferences, restorePreferences } from '../../app/kernel/screens/hydration';

function memoryStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('shell preferences during hydration', () => {
  it('hides stored preferences from the first render and gives them back', () => {
    const storage = memoryStorage({ 'imans-nav-groups': '{"people":true}', 'other': 'x' });
    const held = holdPreferences(storage, ['imans-nav-groups', 'imans-sidebar-collapsed']);
    expect(storage.getItem('imans-nav-groups')).toBeNull();
    expect(storage.getItem('other')).toBe('x');
    expect(held).toEqual([{ key: 'imans-nav-groups', value: '{"people":true}' }]);
    restorePreferences(storage, held);
    expect(storage.getItem('imans-nav-groups')).toBe('{"people":true}');
  });

  it('holds nothing when nothing is stored', () => {
    expect(holdPreferences(memoryStorage({}), ['imans-nav-groups'])).toEqual([]);
  });
});

describe('initial screen HTML', () => {
  it('initializes editable data identically for server prefetch and a preloaded payload', async () => {
    const render = (cached?: number) => renderToString(createSSRApp({
      setup() {
        const data = ref(cached);
        const days = ref('');
        watchScreenData(() => data.value, (value) => {
          if (value !== undefined) days.value = String(value);
        });
        onServerPrefetch(async () => {
          data.value = 5;
        });
        return () => h('input', { value: days.value });
      },
    }));
    expect(await render()).toBe('<input value="5">');
    expect(await render(5)).toBe(await render());
  });

  it('keeps the wide breadcrumb at setup even when the browser reports a phone', async () => {
    const render = (window?: Window) => {
      const app = createSSRApp({
        setup() {
          const small = useMediaQuery('(max-width: 639px)', { window });
          return () => h('nav', small.value ? 'Pay / Accounts' : 'Administration / Pay / Accounts');
        },
      });
      installShellViewport(app);
      return renderToString(app);
    };
    const phone = { matchMedia: () => ({ matches: true }) } as unknown as Window;
    expect(await render(phone)).toBe('<nav>Administration / Pay / Accounts</nav>');
    expect(await render()).toBe(await render(phone));
  });

  it('serializes a real child instead of an empty text vnode for an unlabeled header', async () => {
    const app = createSSRApp({ render: () => h('th', [h(blankTableHeader)]) });
    expect(await renderToString(app)).toBe('<th><span></span></th>');
  });
});
