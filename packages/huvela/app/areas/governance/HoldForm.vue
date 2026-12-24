<script setup lang="ts">
/**
 * Places a Legal Hold, in a slideover: over a Person, a Legal Entity, a processing activity, or any
 * of them together (none named holds every record of the Organization), with the reason (the
 * dispute or inspection). While it is in force, nothing it covers is disposed of.
 */
import { computed, watch } from 'vue';
import { useLegalEntities } from '../../kernel/structure';
import { useHuvelaCommand } from '../../kernel/screens';
import PersonField from './PersonField.vue';
import { type HoldState, holdInput, holdSchema } from './forms';
import type { HoldRow } from './types';

const props = defineProps<{ activities: readonly { readonly value: string; readonly label: string }[] }>();
const emit = defineEmits<{ saved: [hold: HoldRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const empty = (): HoldState => ({ personId: '', legalEntityId: '', activity: '', reason: '' });
const form = useImansForm(holdSchema, empty());
let idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(empty());
  idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;
});

const entities = useLegalEntities();
const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));
const activityItems = computed(() => [...props.activities]);
const command = useHuvelaCommand<ReturnType<typeof holdInput>, HoldRow>('POST', '/api/huvela/ui/governance/holds');

async function onSubmit() {
  const saved = await command.run(holdInput(form.state), { idempotencyKey });
  if (!saved) {
    form.clearErrors();
    if (command.fields.includes('reason')) form.setServerErrors({ reason: command.message ?? '' });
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
    :title="t('huvela.governance.holds.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.governance.holds.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.holds.form.intro') }}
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
        name="personId"
        :label="t('huvela.governance.fields.person')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <PersonField v-model="form.state.personId" />
      </UFormField>
      <UFormField
        name="legalEntityId"
        :label="t('huvela.governance.fields.legal_entity')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <USelect
          v-model="form.state.legalEntityId"
          class="w-full"
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="activity"
        :label="t('huvela.governance.fields.activity')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <USelect
          v-model="form.state.activity"
          class="w-full"
          :items="activityItems"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.governance.fields.reason')"
        :description="t('huvela.governance.holds.form.reason_help')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
