<script setup lang="ts">
/**
 * Creates a Document Template or publishes a new version of one, in a slideover. The body is plain
 * text with Merge Fields written `{{ field.key }}`; only the registered fields listed here may be
 * named, and nothing else may go between the braces. A published version never changes: saving
 * here always publishes a new one.
 */
import { computed, watch } from 'vue';
import { type TemplateDetail, type TemplateFormState, type TemplateView, fieldPlaceholder, templateSchema, templateState } from './acceptance';
import { useCreateTemplate, useMergeFields, usePublishTemplate } from './acceptance-queries';

const props = withDefaults(defineProps<{ template?: TemplateView | null }>(), { template: null });
const emit = defineEmits<{ saved: [template: TemplateDetail] }>();
const open = defineModel<boolean>('open', { default: false });

/** The classes a template may generate Documents of: the everyday ones; sensitive documents are uploaded, not generated. */
const CLASSES: readonly string[] = ['directory', 'employment', 'compensation', 'time', 'performance'];

const { t } = useI18n();
const editing = computed(() => props.template !== null);
const form = useImansForm(templateSchema, templateState(props.template) as TemplateFormState);
let idempotencyKey = crypto.randomUUID();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(templateState(props.template));
  idempotencyKey = crypto.randomUUID();
});

const fields = useMergeFields();
const classItems = computed(() => CLASSES.map(dataClass => ({ value: dataClass, label: t(`huvela.access.classes.${dataClass}`) })));
const create = useCreateTemplate();
const publish = usePublishTemplate(() => props.template?.id ?? '');
const command = computed(() => (editing.value ? publish : create));

async function onSubmit() {
  form.formError.value = null;
  const saved = editing.value
    ? await publish.run({ title: form.state.title, body: form.state.body }, { expectedVersion: props.template?.version ?? 0 })
    : await create.run({ code: form.state.code, name: form.state.name, dataClass: form.state.dataClass, title: form.state.title, body: form.state.body }, { idempotencyKey });
  if (!saved) {
    form.formError.value = command.value.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(editing ? 'huvela.acceptance.template_form.title_version' : 'huvela.acceptance.template_form.title_create')"
    :form-id="form.id"
    :submit-label="t('huvela.acceptance.template_form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.acceptance.template_form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="!editing">
        <UFormField
          name="name"
          :label="t('huvela.acceptance.template_form.name')"
          required
        >
          <UInput
            v-model="form.state.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="code"
          :label="t('huvela.acceptance.template_form.code')"
          :description="t('huvela.acceptance.template_form.code_help')"
          required
        >
          <UInput
            v-model="form.state.code"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="dataClass"
          :label="t('huvela.acceptance.template_form.data_class')"
          :description="t('huvela.acceptance.template_form.data_class_help')"
          required
        >
          <USelect
            v-model="form.state.dataClass"
            class="w-full"
            :items="classItems"
          />
        </UFormField>
      </template>
      <UFormField
        name="title"
        :label="t('huvela.acceptance.template_form.document_title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="body"
        :label="t('huvela.acceptance.template_form.body')"
        :description="t('huvela.acceptance.template_form.body_help')"
        required
      >
        <UTextarea
          v-model="form.state.body"
          class="w-full font-mono"
          :rows="12"
        />
      </UFormField>
      <div
        v-if="fields.data && fields.data.length > 0"
        class="flex flex-col gap-2"
      >
        <p class="text-sm font-medium text-highlighted">
          {{ t('huvela.acceptance.template_form.fields') }}
        </p>
        <ul
          role="list"
          class="flex flex-col gap-1 text-sm"
        >
          <li
            v-for="field in fields.data"
            :key="field.key"
          >
            <code>{{ fieldPlaceholder(field.key) }}</code> · {{ t(field.labelKey) }}
          </li>
        </ul>
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
