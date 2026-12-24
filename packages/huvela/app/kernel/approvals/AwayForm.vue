<script setup lang="ts">
/**
 * Names the viewer's Substitute while they are away, in a slideover: who stands in, from when to
 * when, and an optional note. It covers every kind of request; a person who reports to the viewer
 * is refused by the server, which puts the refusal on the Substitute field.
 */
import { computed, ref, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import { type AwayRow, type AwayState, awayInput, awaySchema } from './forms';
import { useApproverSearch } from './queries';

const emit = defineEmits<{ saved: [away: AwayRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const empty = (): AwayState => ({ substitutePersonId: '', from: '', to: '', reason: '' });
const form = useImansForm(awaySchema, empty());
let idempotencyKey = `approvals:${globalThis.crypto.randomUUID()}`;
const substituteText = ref('');

watch(open, (opened) => {
  if (!opened) return;
  form.reset(empty());
  substituteText.value = '';
  idempotencyKey = `approvals:${globalThis.crypto.randomUUID()}`;
});

const matches = useApproverSearch(substituteText);
const items = computed(() => (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));

const command = useHuvelaCommand<ReturnType<typeof awayInput>, AwayRow>('POST', '/api/huvela/ui/approvals/away');

async function onSubmit() {
  const saved = await command.run(awayInput(form.state), { idempotencyKey });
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
    :title="t('huvela.approvals.away.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.approvals.away.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.approvals.away.form.intro') }}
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
        name="substitutePersonId"
        :label="t('huvela.approvals.away.fields.substitute')"
        :description="t('huvela.approvals.away.fields.substitute_help')"
        required
      >
        <USelectMenu
          v-model="form.state.substitutePersonId"
          v-model:search-term="substituteText"
          class="w-full"
          value-key="value"
          ignore-filter
          :items="items"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="from"
          :label="t('huvela.approvals.away.fields.from')"
          required
        >
          <UInput
            v-model="form.state.from"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="to"
          :label="t('huvela.approvals.away.fields.to')"
          required
        >
          <UInput
            v-model="form.state.to"
            class="w-full"
            type="date"
          />
        </UFormField>
      </div>
      <UFormField
        name="reason"
        :label="t('huvela.approvals.away.fields.reason')"
        :hint="t('huvela.approvals.editor.optional')"
      >
        <UInput
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
