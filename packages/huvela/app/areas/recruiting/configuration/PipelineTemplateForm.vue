<script setup lang="ts">
/**
 * Creates or edits a Pipeline Template: its name, description, whether new Openings may use it and
 * its ordered stages. An Opening copies the stages when it opens, so editing a template never
 * changes a running Opening.
 */
import { ref, watch } from 'vue';
import { newIdempotencyKey, useConfigurationCommands } from './queries';
import StageListEditor from './StageListEditor.vue';
import type { PipelineTemplate, StageRow } from './types';

const props = withDefaults(defineProps<{ template?: PipelineTemplate | null }>(), { template: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-template-form';
const formError = ref<string | null>(null);
const name = ref('');
const description = ref('');
const active = ref(true);
const stages = ref<StageRow[]>([]);
let idempotencyKey = newIdempotencyKey();

const starter = (): StageRow[] => [
  { key: 'application', kind: 'application', name: t('huvela.recruiting.configuration.stage_kinds.application'), expectedDays: null },
  { key: 'interview', kind: 'interview', name: t('huvela.recruiting.configuration.stage_kinds.interview'), expectedDays: 5 },
  { key: 'offer', kind: 'offer', name: t('huvela.recruiting.configuration.stage_kinds.offer'), expectedDays: 3 },
];

watch(open, (opened) => {
  if (!opened) return;
  name.value = props.template?.name ?? '';
  description.value = props.template?.description ?? '';
  active.value = props.template?.active ?? true;
  stages.value = props.template
    ? props.template.stages.map((stage, index) => ({ key: `stage-${index}`, kind: stage.kind, name: stage.name, expectedDays: stage.expectedDays }))
    : starter();
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

const { saveTemplate } = useConfigurationCommands();

async function onSubmit() {
  const input = {
    ...(props.template ? { id: props.template.id } : {}),
    name: name.value.trim(),
    description: description.value.trim() || null,
    active: active.value,
    stages: stages.value.map(stage => ({ kind: stage.kind, name: stage.name.trim(), expectedDays: stage.expectedDays })),
  };
  const saved = props.template
    ? await saveTemplate.run(input, { expectedVersion: props.template.version })
    : await saveTemplate.run(input, { idempotencyKey });
  if (!saved) {
    formError.value = saveTemplate.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="template ? t('huvela.recruiting.configuration.template_form.edit_title') : t('huvela.recruiting.configuration.template_form.create_title')"
    :form-id="formId"
    :submit-label="template ? t('huvela.recruiting.configuration.form.save') : t('huvela.recruiting.configuration.form.create')"
    :loading="saveTemplate.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.configuration.template_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="name"
        :label="t('huvela.recruiting.configuration.fields.template_name')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.recruiting.configuration.fields.description')"
      >
        <UTextarea
          v-model="description"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <UCheckbox
        v-model="active"
        :label="t('huvela.recruiting.configuration.fields.template_active')"
      />
      <ImansSectionHeader :title="t('huvela.recruiting.configuration.template_form.stages')" />
      <StageListEditor v-model="stages" />
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
