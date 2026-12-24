<script setup lang="ts">
/**
 * Records one field of a Statutory Declaration for a Legal Entity, in a slideover: a value from the
 * country's table or "prefer not to say", who declared it (the person, or HR from a document) and
 * when. A new declaration supersedes the current one, which stays as history.
 */
import { computed, ref, watch } from 'vue';
import { useRecordDeclaration } from './queries';
import type { DeclarationAnswer, DeclarationFieldView, DeclarationSource, EntityDeclarations } from './types';

const props = defineProps<{
  personId: string;
  entity: EntityDeclarations | null;
  field: DeclarationFieldView | null;
  sources: readonly DeclarationSource[];
  today: string;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'identity-protected-declaration';
const answer = ref<DeclarationAnswer>('value');
const value = ref('');
const source = ref<DeclarationSource>('self');
const declaredOn = ref(props.today);
const formError = ref<string | null>(null);

const valueItems = computed(() => (props.field?.codes ?? []).map(item => ({ value: item.code, label: t(item.labelKey) })));
const answerItems = computed<{ value: DeclarationAnswer; label: string }[]>(() => [
  { value: 'value', label: t('huvela.people.identity_protected.declarations.answer_value') },
  { value: 'declined', label: t('huvela.people.identity_protected.declarations.answer_declined') },
]);
const sourceItems = computed(() => props.sources.map(item => ({ value: item, label: t(`huvela.people.identity_protected.declarations.sources.${item}`) })));

watch(open, (opened) => {
  if (!opened) return;
  const current = props.field?.current ?? null;
  answer.value = current?.answer ?? 'value';
  value.value = current?.value ?? valueItems.value[0]?.value ?? '';
  source.value = current?.source ?? 'self';
  declaredOn.value = props.today;
  formError.value = null;
});

const record = useRecordDeclaration(() => props.personId);

async function onSubmit() {
  if (!props.entity || !props.field) return;
  const current = props.field.current;
  const saved = await record.run({
    legalEntityId: props.entity.legalEntityId,
    field: props.field.code,
    answer: answer.value,
    value: answer.value === 'value' ? value.value : null,
    source: source.value,
    declaredOn: declaredOn.value,
  }, current ? { expectedVersion: current.version } : {});
  if (!saved) {
    formError.value = record.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="field ? t('huvela.people.identity_protected.declarations.form_title', { field: t(field.labelKey) }) : ''"
    :form-id="formId"
    :submit-label="t('huvela.people.identity_protected.form.save')"
    :loading="record.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.people.identity_protected.declarations.form_intro', { entity: entity?.legalEntityName ?? '' }) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="answer"
        :label="t('huvela.people.identity_protected.declarations.answer')"
        required
      >
        <URadioGroup
          v-model="answer"
          :items="answerItems"
        />
      </UFormField>
      <UFormField
        v-if="answer === 'value'"
        name="value"
        :label="field ? t(field.labelKey) : ''"
        required
      >
        <USelect
          v-model="value"
          class="w-full"
          :items="valueItems"
        />
      </UFormField>
      <UFormField
        name="source"
        :label="t('huvela.people.identity_protected.declarations.source')"
        required
      >
        <USelect
          v-model="source"
          class="w-full"
          :items="sourceItems"
        />
      </UFormField>
      <UFormField
        name="declaredOn"
        :label="t('huvela.people.identity_protected.declarations.declared_on')"
        required
      >
        <UInput
          v-model="declaredOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
