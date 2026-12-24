import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { computed, defineComponent, effectScope, ref, watch } from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { expect, it, vi } from 'vitest';

it('opens a new announcement with the Welcome Space selected when an Issuer is available', async () => {
  const filename = 'AnnouncementEditor.vue';
  const source = readFileSync(new URL(`../../app/areas/intranet/publications/${filename}`, import.meta.url), 'utf8');
  const { descriptor } = parse(source, { filename });
  const { content } = compileScript(descriptor, { id: 'announcement-editor', genDefaultAs: 'editor' });
  // Execute the real script setup and its Vue watchers without booting Nuxt or loading UI children.
  const loadEditor = new Function('deps', `
    const { computed, defineComponent: _defineComponent, ref, watch, ...stubs } = deps;
    const {
      useI18n, emptyDraft, useSpaces, useIssuers, useAudienceDescription, useCatalogOptions,
      newIdempotencyKey, keptAttachments, localFromInstant, useAnnouncementCommands,
      VARIANT_LOCALES, attachmentInputs, instantFromLocal, SensitiveTextPrompt,
      AttachmentPicker, IssuerForm, AnnouncementAsksSection,
      imansRichTextToPlainText, watchScreenData,
    } = stubs;
    ${stripTypeScriptTypes(content.replace(/^import .*$/gm, ''))}
    return editor;
  `);
  const create = vi.fn().mockResolvedValue({ id: 'announcement-1' });
  const editor = loadEditor({
    computed, defineComponent, ref, watch,
    useI18n: () => ({ t: (key: string) => key, locale: ref('pt-br') }),
    imansRichTextToPlainText: (value: string) => value.replace(/<[^>]+>/g, ''),
    watchScreenData: (source: () => unknown, update: (value: unknown) => void) => watch(source, update, { immediate: true, flush: 'sync' }),
    emptyDraft: () => ({}),
    useSpaces: () => ({ data: { items: [] } }),
    useIssuers: () => ({ data: [{ id: 'issuer-1', name: 'Communications' }] }),
    useAudienceDescription: () => ref(null),
    useCatalogOptions: () => ({ options: ref([]) }),
    newIdempotencyKey: () => 'new-announcement',
    keptAttachments: () => [],
    localFromInstant: () => '',
    useAnnouncementCommands: () => ({ create: { run: create }, save: {} }),
    VARIANT_LOCALES: ['pt-br', 'en', 'es'],
    attachmentInputs: () => [],
    instantFromLocal: () => null,
  });

  const scope = effectScope();
  try {
    const emit = vi.fn();
    const form = scope.run(() => editor.setup({ draft: null, spaceId: null }, { emit, expose: () => {} }));
    form.variants.value[0].title = '  ';
    form.variants.value[0].bodyHtml = '<p><br></p>';
    await form.onSubmit();
    expect(create).not.toHaveBeenCalled();
    expect(form.variantErrors.value.get('pt-br')).toEqual({
      title: 'huvela.intranet.publications.errors.title_required', body: 'huvela.intranet.publications.errors.body_required',
    });
    form.variants.value[0].title = 'Welcome to the team';
    expect(form.variantErrors.value.get('pt-br').title).toBeUndefined();
    form.variants.value[0].bodyHtml = '<p>Meet your new colleagues.</p>';
    await form.onSubmit();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ welcomeVisible: true }), { idempotencyKey: 'new-announcement' });
    expect(emit).toHaveBeenCalledWith('saved', 'announcement-1');
  }
  finally {
    scope.stop();
  }
});
