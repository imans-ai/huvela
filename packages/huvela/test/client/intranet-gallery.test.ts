import { expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { component, mount, primitive, useI18n } from './component-renderer';

it('opens a focusable image, navigates by arrow keys and restores the opener on Escape', async () => {
  const empty = primitive('div');
  const fetcher = vi.fn(async (_path: string, { query }: { query: { ids: string } }) => ({ [query.ids]: { url: `/${query.ids}-display` } }));
  const gallery = component('areas/intranet/publications/AttachmentGallery.vue', {
    '../../../kernel/screens': { useScreensFetch: () => fetcher },
    '../moderation/AppealSlideover.vue': { default: empty },
    '../moderation/ReportSlideover.vue': { default: empty },
    './attachments': {},
  }, { useI18n });

  // Stand in for Nuxt UI's Dialog: Escape requests close, then runs the focus hook.
  const modal = defineComponent({
    props: ['open', 'content', 'title'],
    emits: ['update:open'],
    setup: (props, { slots, emit }) => () => props.open
      ? h('dialog', {
          'aria-label': props.title,
          'onKeydown': (event: { key: string }) => {
            if (event.key !== 'Escape') return props.content.onKeydown(event);
            emit('update:open', false);
            props.content.onCloseAutoFocus({ preventDefault() {} });
          },
        }, slots.body?.())
      : null,
  });
  const attachments = ['first', 'hidden', 'last'].map(id => ({ id, kind: 'image', fileName: `${id}.jpg`, altText: `Alt: ${id}`, image: id === 'hidden' ? null : { url: `/${id}` } }));
  const { root, unmount } = mount(gallery, { attachments }, { UModal: modal, UButton: primitive('button'), UIcon: empty, ImansFormError: empty, USkeleton: empty });
  try {
    const trigger = root.find('button', node => node.find('img')?.props.alt === 'Alt: first')!;
    expect(trigger.props.type).toBe('button');
    const focus = vi.fn();
    // Native button activation dispatches click for Enter and Space in the browser.
    await trigger.fire('onClick', { currentTarget: { focus } });
    const dialog = () => root.find('dialog')!;
    const shown = () => dialog().find('img')!.props;
    expect(shown()).toMatchObject({ src: '/first-display', alt: 'Alt: first' });
    const key = async (key: string) => dialog().fire('onKeydown', { key, preventDefault() {} });
    await key('ArrowRight');
    expect(shown()).toMatchObject({ src: '/last-display', alt: 'Alt: last' });
    await key('ArrowLeft');
    expect(shown().alt).toBe('Alt: first');
    await dialog().fire('onKeydown', { key: 'Escape' });
    expect(root.find('dialog')).toBeUndefined();
    expect(focus).toHaveBeenCalledOnce();
  }
  finally {
    unmount();
  }
});
