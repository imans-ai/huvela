<script setup lang="ts">
/**
 * Adds someone to an undisclosed case's Need-to-know List. They are told, in words that name
 * nobody, that a confidential case waits for them; they open it only with
 * `huvela.offboarding.undisclosed`. Every addition is audited.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useOffboardingCommands } from './queries';

const props = defineProps<{ caseId: string; version: number }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.members';

interface MemberState {
  personId: string | null;
}

const schema = z.object({ personId: z.string().min(1) });
const form = useImansForm(schema, { personId: null } as MemberState);

watch(open, (opened) => {
  if (opened) form.reset({ personId: null });
});

async function onSubmit(): Promise<void> {
  if (!form.state.personId) return;
  const saved = await commands.addMember.run({ caseId: props.caseId, personId: form.state.personId }, { expectedVersion: props.version });
  if (!saved) {
    form.formError.value = commands.addMember.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.add_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.add_submit`)"
    :loading="commands.addMember.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.add_intro`) }}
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
        :label="t(`${KEY}.person`)"
        required
      >
        <PersonPicker
          v-model="form.state.personId"
          :label="t(`${KEY}.person`)"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
