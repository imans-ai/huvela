<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion } from '../../kernel/screens';
import { useStructureChoices } from '../../kernel/structure';
import { useWellbeingCommand, useWellbeingList } from './queries';

const props = defineProps<{ programmeId: string }>();
const { t, n } = useI18n();
const canSave = useImansSession().can('huvela.wellbeing.manage');
const rows = useWellbeingList<{ id: string; year: number; quarter: number; figures: Record<string, number | '<5'> }>('reports', props.programmeId);
const structure = canSave ? useStructureChoices() : null;
const entities = computed(() => (structure?.data?.legalEntities ?? []).map(({ id, name }) => ({ value: id, label: name })));
const open = ref(false);
const schema = z.object({ year: z.number().int().min(1900).max(9999), quarter: z.number().int().min(1).max(4), legalEntityId: z.string().min(1) });
const form = reactive({ year: new Date().getUTCFullYear(), quarter: 1, participants: undefined as number | undefined, sessions: undefined as number | undefined, legalEntityId: '' });
const file = ref<File>();
const fileError = ref(false);
const save = useWellbeingCommand<Record<string, unknown>>('reports');

async function submit() {
  if (!file.value || file.value.size > 5_000_000) {
    fileError.value = true;
    return;
  }
  fileError.value = false;
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file.value!);
  }).catch(() => '');
  if (!content) {
    fileError.value = true;
    return;
  }
  const { year, quarter, legalEntityId, participants, sessions } = form;
  if (await save.run({ programmeId: props.programmeId, year, quarter, figures: { participants, sessions }, sourceFile: { legalEntityId, content } })) {
    open.value = false;
    await rows.refresh();
  }
}
</script>

<template>
  <ImansSectionHeader :title="t('huvela.wellbeing.reports')" />
  <UButton
    v-if="canSave"
    variant="outline"
    @click="open = true"
  >
    {{ t('huvela.wellbeing.add_report') }}
  </UButton>
  <HuvelaRegion
    :query="rows"
    :empty="{ icon: 'i-lucide-file-chart-column', title: t('huvela.wellbeing.no_reports') }"
  >
    <template #default="{ data }">
      <ul class="space-y-2">
        <li
          v-for="row in data"
          :key="row.id"
        >
          <p>{{ t('huvela.wellbeing.quarter', { quarter: row.quarter, year: row.year }) }}</p>
          <p
            v-for="(count, metric) in row.figures"
            :key="metric"
          >
            {{ t(`huvela.wellbeing.fields.${metric}`) }}: {{ count === '<5' ? t('huvela.wellbeing.under_five') : n(count) }}
          </p>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-if="canSave"
    v-model:open="open"
    :title="t('huvela.wellbeing.add_report')"
    form-id="wellbeing-report-form"
    :loading="save.pending"
    :submit-label="t('huvela.wellbeing.save')"
  >
    <UForm
      id="wellbeing-report-form"
      :schema="schema"
      :state="form"
      class="space-y-4"
      @submit="submit"
    >
      <ImansFormError
        v-if="save.message || fileError"
        :message="save.message || t('huvela.wellbeing.errors.file')"
      />
      <UFormField
        name="year"
        :label="t('huvela.wellbeing.fields.year')"
        required
      >
        <UInput
          v-model.number="form.year"
          type="number"
        />
      </UFormField>
      <UFormField
        name="quarter"
        :label="t('huvela.wellbeing.fields.quarter')"
        required
      >
        <USelect
          v-model="form.quarter"
          :items="[1, 2, 3, 4]"
        />
      </UFormField>
      <UFormField :label="t('huvela.wellbeing.fields.participants')">
        <UInput
          v-model.number="form.participants"
          type="number"
          min="0"
        />
      </UFormField>
      <UFormField :label="t('huvela.wellbeing.fields.sessions')">
        <UInput
          v-model.number="form.sessions"
          type="number"
          min="0"
        />
      </UFormField>
      <UFormField
        name="legalEntityId"
        :label="t('huvela.wellbeing.dimensions.legal_entity')"
        required
      >
        <USelectMenu
          v-model="form.legalEntityId"
          :items="entities"
          value-key="value"
        />
      </UFormField>
      <UFormField
        :label="t('huvela.wellbeing.fields.source')"
        :description="t('huvela.wellbeing.source_help')"
        required
      >
        <UFileUpload
          v-model="file"
          accept="application/pdf"
        />
      </UFormField>
    </UForm>
  </ImansFormSlideover>
</template>
