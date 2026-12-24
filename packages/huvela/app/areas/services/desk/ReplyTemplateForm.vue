<script setup lang="ts">
/**
 * Creates or edits one of a Desk's Reply Templates in a slideover: its key and data locale (fixed
 * once created), its title and its text, which may use the four fields listed under it, and whether
 * it is retired. An edit sends the version it was opened on.
 */
import { computed, ref, watch } from 'vue';
import { TEMPLATE_FIELDS, TEMPLATE_LOCALES, type ReplyTemplateView, type TemplateLocale } from './worklist-types';
import { useSaveReplyTemplate } from './worklist-queries';

const props = withDefaults(defineProps<{ deskKey: string; template?: ReplyTemplateView | null }>(), { template: null });
const emit = defineEmits<{ saved: [template: ReplyTemplateView] }>();
const open = defineModel<boolean>('open', { default: false });

interface TemplateState {
  key: string;
  locale: TemplateLocale;
  title: string;
  body: string;
  retired: boolean;
}

const { t } = useI18n();
const toast = useToast();
const KEY = 'huvela.services.worklist.templates';
const formId = 'huvela-services-reply-template-form';
const blank = (): TemplateState => ({ key: '', locale: 'pt-br', title: '', body: '', retired: false });
const state = ref<TemplateState>(blank());
const failure = ref<string | null>(null);
const editing = computed(() => props.template !== null);
const save = useSaveReplyTemplate();
const localeItems = computed(() => TEMPLATE_LOCALES.map(value => ({ value, label: t(`${KEY}.locales.${value}`) })));
const fields = TEMPLATE_FIELDS.map(field => `{${field}}`).join(' · ');

watch(open, (opened) => {
  if (!opened) return;
  const template = props.template;
  state.value = template ? { key: template.key, locale: template.locale, title: template.title, body: template.body, retired: template.retired } : blank();
  failure.value = null;
});

async function onSubmit() {
  failure.value = null;
  const saved = await save.run({ deskKey: props.deskKey, ...state.value }, props.template ? { expectedVersion: props.template.version } : {});
  if (!saved) {
    failure.value = save.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t(`${KEY}.saved`), color: 'success', icon: 'i-lucide-check' });
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t(`${KEY}.edit`, { title: template?.title ?? '' }) : t(`${KEY}.add`)"
    :form-id="formId"
    :submit-label="t(`${KEY}.save`)"
    :loading="save.pending"
  >
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="failure"
        :message="failure"
      />
      <UFormField
        v-if="!editing"
        name="key"
        :label="t(`${KEY}.key`)"
        :description="t(`${KEY}.key_hint`)"
        required
      >
        <UInput
          v-model="state.key"
          class="w-full"
          maxlength="60"
        />
      </UFormField>
      <UFormField
        v-if="!editing"
        name="locale"
        :label="t(`${KEY}.locale`)"
        required
      >
        <USelect
          v-model="state.locale"
          class="w-full"
          :items="localeItems"
        />
      </UFormField>
      <UFormField
        name="title"
        :label="t(`${KEY}.title_field`)"
        required
      >
        <UInput
          v-model="state.title"
          class="w-full"
          maxlength="120"
        />
      </UFormField>
      <UFormField
        name="body"
        :label="t(`${KEY}.body`)"
        :description="t(`${KEY}.fields`, { fields })"
        required
      >
        <UTextarea
          v-model="state.body"
          class="w-full"
          :rows="8"
          :maxlength="5000"
          autoresize
        />
      </UFormField>
      <USwitch
        v-model="state.retired"
        :label="t(`${KEY}.retired`)"
        :description="t(`${KEY}.retired_hint`)"
      />
    </form>
  </ImansFormSlideover>
</template>
