import { createSSRApp, defineComponent, h, onServerPrefetch, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it } from 'vitest';
import { blankTableHeader, watchScreenData } from '../../app/kernel/screens/first-render';

it('renders controls initialized by late SSR data exactly like controls initialized by the hydration payload', async () => {
  const render = (cached: boolean) => renderToString(createSSRApp(defineComponent({
    setup() {
      const data = ref(cached ? { space: 'Mural', allowance: 12, cursor: 'next' } : undefined);
      const space = ref('');
      const allowance = ref(10);
      const cursor = ref<string>();
      watchScreenData(() => data.value, (view) => {
        if (!view) return;
        space.value = view.space;
        allowance.value = view.allowance;
        cursor.value = view.cursor;
      });
      onServerPrefetch(async () => {
        data.value ??= { space: 'Mural', allowance: 12, cursor: 'next' };
      });
      return () => h('section', [h('span', space.value), h('input', { value: allowance.value }), cursor.value ? h('button', 'Show more') : null]);
    },
  })));
  const initial = await render(false);
  expect(initial).toContain('<span>Mural</span><input value="12"><button>Show more</button>');
  expect(await render(true)).toBe(initial);
});

it('renders a real child in an otherwise blank table header', async () => {
  const html = await renderToString(createSSRApp({ render: () => h('th', [blankTableHeader()]) }));
  expect(html).toBe('<th><span></span></th>');
});
