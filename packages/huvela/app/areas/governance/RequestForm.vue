<script setup lang="ts">
/**
 * Registers a data-subject request, in a slideover: who asked, which right, through which channel
 * and when, the Legal Entity that received it and any other it concerns, and what the person asked
 * in their words. The protocol and the deadline come back from the server.
 */
import { computed, watch } from 'vue';
import { useLegalEntities } from '../../kernel/structure';
import { useHuvelaCommand } from '../../kernel/screens';
import PersonField from './PersonField.vue';
import { type RequestState, requestInput, requestSchema } from './forms';
import { REQUEST_CHANNELS, REQUEST_RIGHTS, type RequestRow } from './types';

const emit = defineEmits<{ saved: [request: RequestRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const today = () => new Date().toISOString().slice(0, 10);
const empty = (): RequestState => ({ personId: '', legalEntityId: '', otherLegalEntityIds: [], right: 'access', channel: 'email', receivedOn: today(), details: '' });
const form = useImansForm(requestSchema, empty());
let idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(empty());
  idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;
});

const entities = useLegalEntities();
const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));
const rightItems = computed(() => REQUEST_RIGHTS.map(right => ({ value: right, label: t(`huvela.governance.rights.${right}`) })));
const channelItems = computed(() => REQUEST_CHANNELS.map(channel => ({ value: channel, label: t(`huvela.governance.channels.${channel}`) })));

const command = useHuvelaCommand<ReturnType<typeof requestInput>, RequestRow>('POST', '/api/huvela/ui/governance/requests');

async function onSubmit() {
  const saved = await command.run(requestInput(form.state), { idempotencyKey });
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
    :title="t('huvela.governance.requests.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.governance.requests.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.requests.form.intro') }}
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
        :description="t('huvela.governance.fields.person_help')"
        required
      >
        <PersonField v-model="form.state.personId" />
      </UFormField>
      <UFormField
        name="right"
        :label="t('huvela.governance.fields.right')"
        required
      >
        <USelect
          v-model="form.state.right"
          class="w-full"
          :items="rightItems"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="channel"
          :label="t('huvela.governance.fields.channel')"
          required
        >
          <USelect
            v-model="form.state.channel"
            class="w-full"
            :items="channelItems"
          />
        </UFormField>
        <UFormField
          name="receivedOn"
          :label="t('huvela.governance.fields.received_on')"
          required
        >
          <UInput
            v-model="form.state.receivedOn"
            class="w-full"
            type="date"
          />
        </UFormField>
      </div>
      <UFormField
        name="legalEntityId"
        :label="t('huvela.governance.fields.legal_entity')"
        :description="t('huvela.governance.fields.legal_entity_help')"
        required
      >
        <USelect
          v-model="form.state.legalEntityId"
          class="w-full"
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="otherLegalEntityIds"
        :label="t('huvela.governance.fields.other_legal_entities')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <USelectMenu
          v-model="form.state.otherLegalEntityIds"
          class="w-full"
          value-key="value"
          multiple
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="details"
        :label="t('huvela.governance.fields.details')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UTextarea
          v-model="form.state.details"
          class="w-full"
          :rows="4"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
