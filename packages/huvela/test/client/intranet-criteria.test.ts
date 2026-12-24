import { it, expect, vi } from 'vitest';
import { computed, watch } from 'vue';
import * as builder from '../../app/kernel/audience/builder';
import { component, mount, primitive, useI18n } from './component-renderer';

it('opens criteria mode and saves an audience that excludes an organisational unit', async () => {
  const empty = primitive('div');
  const queries = {
    useCriterionOptions: () => computed(() => ({ items: { unit: [{ value: 'plant', label: 'Plant' }, { value: 'warehouse', label: 'Warehouse' }] }, labels: {}, ready: true })),
    useNamedAudiences: () => ({}),
    useReadAudience: vi.fn(),
    useAudiencePreview: () => ({}),
  };
  const imports = { './builder': builder, '#imports': { useI18n } };
  const groups = component('kernel/audience/AudienceGroups.vue', imports);
  const picker = component('kernel/audience/AudiencePicker.vue', {
    ...imports, './queries': queries, './AudienceGroups.vue': { default: groups }, './AudiencePersons.vue': { default: empty },
  });
  const create = vi.fn().mockResolvedValue({ id: 'announcement-1' });
  const editor = component('areas/intranet/publications/AnnouncementEditor.vue', {
    '../../../kernel/audience': { ...builder, AudiencePicker: picker, AudienceSummary: empty, useAudienceDescription: () => computed(() => null) },
    '@imans/shell/app/utils/richText': { imansRichTextToPlainText: (html: string | null | undefined) => (html ?? '').replace(/<[^>]+>/g, '') },
    '../../../kernel/catalog': { useCatalogOptions: () => ({ options: { value: [] } }) },
    '../../../kernel/screens': { watchScreenData: <T>(source: () => T, update: (value: T) => void) => watch(source, update, { immediate: true, flush: 'sync' }) },
    '../spaces/queries': { useSpaces: () => ({}) },
    '../announcements/AnnouncementAsksSection.vue': { default: empty },
    './AttachmentPicker.vue': { default: empty },
    './SensitiveTextPrompt.vue': { default: empty },
    './IssuerForm.vue': { default: empty },
    './attachments': { keptAttachments: () => [], attachmentInputs: () => [] },
    './labels': { localeName: (locale: string) => locale, spaceName: (space: { name?: string } | null) => space?.name ?? '' },
    './dates': { localFromInstant: () => '', instantFromLocal: () => null },
    './queries': { newIdempotencyKey: () => 'new', useAnnouncementCommands: () => ({ create: { run: create }, save: {} }), useIssuers: () => ({}) },
    './types': { PRIORITIES: ['normal', 'important'], VARIANT_LOCALES: ['pt-br'] },
  }, { useI18n });
  const { root, unmount } = mount(editor, { spaceId: 'company' }, {
    ImansFormSection: empty, ImansFormError: empty, UFormField: empty, ImansSectionHeader: empty, ImansIconButton: primitive('button'),
    UButton: primitive('button'), UCheckbox: primitive('checkbox'), UInput: primitive('input'), ImansRichText: primitive('rich-text'),
    URadioGroup: primitive('radio'), USelect: primitive('select'), USelectMenu: primitive('select-menu'), UInputTags: empty, USwitch: primitive('switch'), USkeleton: empty,
  });
  try {
    const mode = root.find('radio', node => (node.props.items as { value: string }[]).some(item => item.value === 'custom'))!;
    await mode.fire('onUpdate:modelValue', 'custom');
    const selectors = (label: string) => root.find('select', node => node.props['aria-label'] === 'criterion' && node.props['model-value'] === label)!;
    await selectors('legal_entity').fire('onUpdate:modelValue', 'unit');
    await root.find('select-menu', node => node.props['aria-label'] === 'values')!.fire('onUpdate:modelValue', ['plant']);
    await root.find('button', node => node.props.label === 'add_exclusion_group')!.fire('onClick');
    await selectors('legal_entity').fire('onUpdate:modelValue', 'unit');
    const exclusion = root.find('select-menu', node => node.props['aria-label'] === 'values' && (node.props['model-value'] as string[]).length === 0)!;
    expect(exclusion.props.items).toContainEqual({ value: 'warehouse', label: 'Warehouse' });
    await exclusion.fire('onUpdate:modelValue', ['warehouse']);
    const comments = root.find('checkbox', node => node.props.label === 'allow_comments')!;
    expect(comments.props.modelValue).toBe(false);
    await comments.fire('onUpdate:modelValue', true);
    await root.find('input', node => node.props.lang === 'pt-br')!.fire('onUpdate:modelValue', 'Shift change');
    await root.find('rich-text')!.fire('onUpdate:modelValue', '<p>The night shift starts at 22:00.</p>');
    await root.find('form')!.fire('onSubmit', { preventDefault() {} });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      commentsOpen: true,
      audience: expect.objectContaining({ exclusions: expect.objectContaining({ groups: [[{ kind: 'unit', values: ['warehouse'], descendants: true }]] }) }),
    }), { idempotencyKey: 'new' });
  }
  finally {
    unmount();
  }
});
