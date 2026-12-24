<script setup lang="ts">
/**
 * Configures the Ethics channel, in a slideover: where a person reports (the address every area
 * shows), and whether the channel is receiving Ethics Referrals from the areas now. One channel
 * serves every Legal Entity of the Organization.
 */
import { watch } from 'vue';
import { useHuvelaCommand } from '../../kernel/screens';
import { type EthicsChannelState, ethicsChannelSchema } from './forms';
import type { EthicsChannel } from './types';

const props = defineProps<{ channel: EthicsChannel | null }>();
const emit = defineEmits<{ saved: [channel: EthicsChannel] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): EthicsChannelState => ({ address: props.channel?.address ?? '', receiving: props.channel?.receiving ?? true });
const form = useImansForm(ethicsChannelSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const command = useHuvelaCommand<EthicsChannelState, EthicsChannel>('POST', '/api/huvela/ui/governance/ethics/channel');

async function onSubmit() {
  const saved = await command.run({ address: form.state.address.trim(), receiving: form.state.receiving }, { expectedVersion: props.channel?.version ?? 0 });
  if (!saved) {
    form.clearErrors();
    if (command.fields.includes('address')) form.setServerErrors({ address: command.message ?? '' });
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
    :title="t('huvela.governance.ethics.channel.title')"
    :form-id="form.id"
    :submit-label="t('huvela.governance.ethics.channel.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.ethics.channel.form_intro') }}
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
        name="address"
        :label="t('huvela.governance.ethics.channel.address')"
        :description="t('huvela.governance.ethics.channel.address_help')"
        required
      >
        <UInput
          v-model="form.state.address"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="receiving"
        :description="t('huvela.governance.ethics.channel.receiving_help')"
      >
        <USwitch
          v-model="form.state.receiving"
          :label="t('huvela.governance.ethics.channel.receiving')"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
