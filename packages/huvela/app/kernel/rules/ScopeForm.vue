<script setup lang="ts">
/**
 * Adds a scope line to a Collective Agreement, in a slideover: a Legal Entity of the agreement's
 * country, every Establishment of it or one, and the professional category the agreement declares
 * there (the pack then proposes "uncertain" until a person checks the category).
 */
import { computed, watch } from 'vue';
import { useAddScope } from './agreements-queries';
import { type AgreementDetail, EVERY_ESTABLISHMENT, type LegalEntityChoice, type ScopeState, scopeInput, scopeSchema, showRefusal } from './agreements-types';

const props = defineProps<{ agreement: AgreementDetail; legalEntities: readonly LegalEntityChoice[] }>();
const emit = defineEmits<{ saved: [agreement: AgreementDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): ScopeState => ({ legalEntityId: '', establishmentId: EVERY_ESTABLISHMENT, category: '' });
const form = useImansForm(scopeSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const entities = computed(() => props.legalEntities.filter(item => item.country === props.agreement.country));
const entityItems = computed(() => entities.value.map(item => ({ value: item.id, label: item.name })));
const establishmentItems = computed(() => [
  { value: EVERY_ESTABLISHMENT, label: t('huvela.agreements.form.every_establishment') },
  ...(entities.value.find(item => item.id === form.state.legalEntityId)?.establishments ?? []).map(item => ({ value: item.id, label: item.name })),
]);

const command = useAddScope();

async function onSubmit() {
  const saved = await command.run(scopeInput(form.state, props.agreement.id), { expectedVersion: props.agreement.version });
  if (!saved) {
    showRefusal(form, command, Object.keys(form.state));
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
    :title="t('huvela.agreements.scope.add_title')"
    :form-id="form.id"
    :submit-label="t('huvela.agreements.form.save')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.agreements.scope.intro') }}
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
        name="legalEntityId"
        :label="t('huvela.agreements.fields.legal_entity')"
        required
      >
        <USelect
          v-model="form.state.legalEntityId"
          class="w-full"
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="establishmentId"
        :label="t('huvela.agreements.fields.establishment')"
      >
        <USelect
          v-model="form.state.establishmentId"
          class="w-full"
          :items="establishmentItems"
        />
      </UFormField>
      <UFormField
        name="category"
        :label="t('huvela.agreements.fields.category')"
        :description="t('huvela.agreements.form.category_help')"
        :hint="t('huvela.agreements.fields.optional')"
      >
        <UInput
          v-model="form.state.category"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
