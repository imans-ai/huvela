<script setup lang="ts">
/**
 * One action on a relationship, in a slideover, with the version the tab read:
 *
 * - `confirm`: confirms a draft as a direct hire. The Registration Number comes from the Legal
 *   Entity's series unless one that already exists is typed; the series then continues above it.
 * - `cancel`: cancels a relationship that has not started, with a reason.
 * - `correct`: corrects a Registration Number recorded wrongly, with a reason (its own Permission;
 *   the country's rules may refuse it).
 * - `contact`: the work e-mail and phone.
 */
import { computed, ref, watch } from 'vue';
import { useCancelRelationship, useChangeWorkContact, useConfirmRelationship, useCorrectRegistrationNumber } from './queries';
import { type EmploymentRelationship, type RelationshipAction, kindWord } from './types';

const props = defineProps<{ relationship: EmploymentRelationship | null; action: RelationshipAction }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const number = ref('');
const reason = ref('');
const workEmail = ref('');
const workPhone = ref('');
const formError = ref<string | null>(null);
const formId = 'relationships-core-action';

watch(open, (opened) => {
  if (!opened) return;
  number.value = '';
  reason.value = '';
  workEmail.value = props.relationship?.workEmail ?? '';
  workPhone.value = props.relationship?.workPhone ?? '';
  formError.value = null;
});

const id = () => props.relationship?.id ?? '';
const confirm = useConfirmRelationship(id);
const cancel = useCancelRelationship(id);
const correct = useCorrectRegistrationNumber(id);
const contact = useChangeWorkContact(id);
const command = computed(() => ({ confirm, cancel, correct, contact })[props.action]);
const kind = computed(() => props.relationship?.employment?.kind ?? 'employee');

const title = computed(() => t(`huvela.people.relationships_core.actions.${props.action}_title`));
const submitLabel = computed(() => t(`huvela.people.relationships_core.actions.${props.action}_submit`));

async function onSubmit() {
  const version = props.relationship?.version;
  if (version === undefined) return;
  let saved: unknown;
  if (props.action === 'confirm') saved = await confirm.run({ registrationNumber: number.value.trim() || null }, { expectedVersion: version });
  else if (props.action === 'cancel') saved = await cancel.run({ reason: reason.value.trim() }, { expectedVersion: version });
  else if (props.action === 'correct') saved = await correct.run({ registrationNumber: number.value.trim(), reason: reason.value.trim() }, { expectedVersion: version });
  else saved = await contact.run({ workEmail: workEmail.value.trim() || null, workPhone: workPhone.value.trim() || null }, { expectedVersion: version });
  if (!saved) {
    formError.value = command.value.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="submitLabel"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`huvela.people.relationships_core.actions.${action}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-if="action === 'confirm' || action === 'correct'"
        name="registrationNumber"
        :label="t(kindWord(kind, 'number'))"
        :description="action === 'confirm' ? t('huvela.people.relationships_core.actions.typed_number_help') : undefined"
        :hint="action === 'confirm' ? t('huvela.people.relationships_core.form.optional') : undefined"
        :required="action === 'correct'"
      >
        <UInput
          v-model="number"
          class="w-full"
          autocomplete="off"
          spellcheck="false"
        />
      </UFormField>
      <UFormField
        v-if="action === 'cancel' || action === 'correct'"
        name="reason"
        :label="t('huvela.people.relationships_core.fields.reason')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <template v-if="action === 'contact'">
        <UFormField
          name="workEmail"
          :label="t('huvela.people.relationships_core.fields.work_email')"
        >
          <UInput
            v-model="workEmail"
            type="email"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="workPhone"
          :label="t('huvela.people.relationships_core.fields.work_phone')"
        >
          <UInput
            v-model="workPhone"
            type="tel"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
      </template>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
