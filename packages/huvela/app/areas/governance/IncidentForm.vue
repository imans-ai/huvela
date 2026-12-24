<script setup lang="ts">
/**
 * Records an incident that affected personal data, in a slideover: what happened (without naming
 * the people affected), when it was detected and when the controller learned of it (the deadlines
 * count from that day), the Legal Entities and Data Classes concerned and how many people.
 */
import { computed, watch } from 'vue';
import { useLegalEntities } from '../../kernel/structure';
import { useHuvelaCommand } from '../../kernel/screens';
import { type IncidentState, incidentInput, incidentSchema } from './forms';
import { DATA_CLASSES, type IncidentRow } from './types';

const emit = defineEmits<{ saved: [incident: IncidentRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const today = () => new Date().toISOString().slice(0, 10);
const empty = (): IncidentState => ({ legalEntityIds: [], title: '', description: '', detectedAt: '', awareOn: today(), dataClasses: [], subjectsAffected: '' });
const form = useImansForm(incidentSchema, empty());
let idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(empty());
  idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;
});

const entities = useLegalEntities();
const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));
const classItems = computed(() => DATA_CLASSES.map(item => ({ value: item, label: t(`huvela.access.classes.${item}`) })));

const command = useHuvelaCommand<ReturnType<typeof incidentInput>, IncidentRow>('POST', '/api/huvela/ui/governance/incidents');

async function onSubmit() {
  const saved = await command.run(incidentInput(form.state), { idempotencyKey });
  if (!saved) {
    const known = command.fields.filter(field => field in form.state);
    form.clearErrors();
    if (known.length > 0) form.setServerErrors(Object.fromEntries(known.map(field => [field, command.message ?? ''])));
    else form.formError.value = command.message ?? '';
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
    :title="t('huvela.governance.incidents.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.governance.incidents.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.incidents.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="title"
        :label="t('huvela.governance.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.governance.fields.description')"
        :description="t('huvela.governance.fields.description_help')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UTextarea
          v-model="form.state.description"
          class="w-full"
          :rows="4"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="detectedAt"
          :label="t('huvela.governance.fields.detected_at')"
          required
        >
          <UInput
            v-model="form.state.detectedAt"
            class="w-full"
            type="datetime-local"
          />
        </UFormField>
        <UFormField
          name="awareOn"
          :label="t('huvela.governance.fields.aware_on')"
          :description="t('huvela.governance.fields.aware_on_help')"
          required
        >
          <UInput
            v-model="form.state.awareOn"
            class="w-full"
            type="date"
          />
        </UFormField>
      </div>
      <UFormField
        name="legalEntityIds"
        :label="t('huvela.governance.fields.legal_entities')"
        required
      >
        <USelectMenu
          v-model="form.state.legalEntityIds"
          class="w-full"
          value-key="value"
          multiple
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="dataClasses"
        :label="t('huvela.governance.fields.data_classes')"
      >
        <USelectMenu
          v-model="form.state.dataClasses"
          class="w-full"
          value-key="value"
          multiple
          :items="classItems"
        />
      </UFormField>
      <UFormField
        name="subjectsAffected"
        :label="t('huvela.governance.fields.subjects_affected')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UInput
          v-model="form.state.subjectsAffected"
          class="w-full"
          inputmode="numeric"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
