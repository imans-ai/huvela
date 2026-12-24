<script setup lang="ts">
/**
 * Starts a draft of a structure: a copy of the version in force on its date, or a derivation from
 * another structure's version multiplied by a factor (São Paulo × 0.88), whose values are
 * materialised so the source can change later without moving them.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type DraftDetail, NONE, type NewDraftFormState, type StructureRow, newDraftSchema, placeFailure } from './model';

const props = defineProps<{
  structure: StructureRow;
  /** Other structures with the same currency, to derive from. */
  sources: readonly StructureRow[];
  today: string;
}>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): NewDraftFormState => ({ mode: 'copy', name: '', validFrom: props.today, sourceStructureId: NONE, sourceOn: props.today, factor: '' });
const form = useImansForm(newDraftSchema, initial());
let idempotencyKey = newKey();

function newKey(): string {
  return `compensation-draft:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newKey();
});

const modes = computed(() => [
  { value: 'copy', label: t('huvela.compensation.structures.drafts.mode_copy'), description: t('huvela.compensation.structures.drafts.mode_copy_help') },
  { value: 'derive', label: t('huvela.compensation.structures.drafts.mode_derive'), description: t('huvela.compensation.structures.drafts.mode_derive_help') },
]);
const sourceItems = computed(() => [
  { value: NONE, label: t('huvela.compensation.structures.drafts.choose_source') },
  ...props.sources.filter(source => source.id !== props.structure.id && source.currency === props.structure.currency).map(source => ({ value: source.id, label: `${source.code} · ${source.name}` })),
]);

const copy = useHuvelaCommand<{ structureId: string; name: string; validFrom: string }, DraftDetail>('POST', '/api/huvela/ui/compensation/drafts');
const derive = useHuvelaCommand<Record<string, unknown>, DraftDetail>('POST', '/api/huvela/ui/compensation/drafts/derive');
const pending = computed(() => copy.pending || derive.pending);

async function onSubmit() {
  const command = form.state.mode === 'copy' ? copy : derive;
  const created = form.state.mode === 'copy'
    ? await copy.run({ structureId: props.structure.id, name: form.state.name.trim(), validFrom: form.state.validFrom }, { idempotencyKey })
    : await derive.run({
        structureId: props.structure.id,
        sourceStructureId: form.state.sourceStructureId,
        sourceOn: form.state.sourceOn,
        factor: form.state.factor.trim(),
        rounding: { places: 2, multiple: '10' },
        name: form.state.name.trim(),
        validFrom: form.state.validFrom,
      }, { idempotencyKey });
  if (!created) {
    const placed = placeFailure(command.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, command.message ?? ''])));
    if (placed.strip) form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  await navigateTo(`/huvela/compensation/structures/${props.structure.id}/drafts/${created.id}`);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.compensation.structures.drafts.new_title', { name: structure.name })"
    :form-id="form.id"
    :submit-label="t('huvela.compensation.structures.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.drafts.new_intro') }}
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
        name="mode"
        :label="t('huvela.compensation.structures.drafts.mode')"
      >
        <URadioGroup
          v-model="form.state.mode"
          :items="modes"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.compensation.structures.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="t('huvela.compensation.structures.drafts.valid_from')"
        :description="t('huvela.compensation.structures.drafts.valid_from_help')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <template v-if="form.state.mode === 'derive'">
        <UFormField
          name="sourceStructureId"
          :label="t('huvela.compensation.structures.drafts.source')"
          required
        >
          <USelect
            v-model="form.state.sourceStructureId"
            :items="sourceItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="sourceOn"
          :label="t('huvela.compensation.structures.drafts.source_on')"
          required
        >
          <UInput
            v-model="form.state.sourceOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="factor"
          :label="t('huvela.compensation.structures.drafts.factor')"
          :description="t('huvela.compensation.structures.drafts.factor_help')"
          required
        >
          <UInput
            v-model="form.state.factor"
            inputmode="decimal"
            class="w-full"
          />
        </UFormField>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
