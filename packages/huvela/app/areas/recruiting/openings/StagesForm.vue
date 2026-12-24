<script setup lang="ts">
/**
 * Edits the stages of a running Opening: rename, reorder, add, and remove (a removed stage is
 * retired, never deleted). An existing stage keeps its kind. Each save raises the pipeline revision.
 */
import { ref, watch } from 'vue';
import { type StageRow, StageListEditor } from '../configuration';
import { useOpeningCommands } from './queries';
import type { OpeningDetail } from './types';

const props = defineProps<{ opening: OpeningDetail }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-stages-form';
const formError = ref<string | null>(null);
const stages = ref<StageRow[]>([]);
const commands = useOpeningCommands(() => props.opening.id);

watch(open, (opened) => {
  if (!opened) return;
  stages.value = props.opening.stages.map(stage => ({ key: stage.id, id: stage.id, kind: stage.kind, name: stage.name, expectedDays: stage.expectedDays }));
  formError.value = null;
});

async function onSubmit() {
  const saved = await commands.stages.run(
    { stages: stages.value.map(stage => ({ id: stage.id ?? null, kind: stage.kind, name: stage.name.trim(), expectedDays: stage.expectedDays })) },
    { expectedVersion: props.opening.version },
  );
  if (!saved) {
    formError.value = commands.stages.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.openings.stages.edit_title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.openings.form.save')"
    :loading="commands.stages.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.openings.stages.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <StageListEditor v-model="stages" />
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
