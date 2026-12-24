<script setup lang="ts">
/**
 * Revokes a Device for good, with a reason: its credential stops working at once, and a Device of
 * the same place is enrolled again as a new one.
 */
import { computed, ref, watch } from 'vue';
import { useDeviceCommands } from './queries';
import type { DeviceRow } from './types';

const props = withDefaults(defineProps<{ device?: DeviceRow | null }>(), { device: null });
const emit = defineEmits<{ revoked: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'devices-revoke-form';
const formError = ref<string | null>(null);
const reason = ref('');
const { revoke } = useDeviceCommands(() => props.device?.id ?? '');

watch(open, (opened) => {
  if (!opened) return;
  reason.value = '';
  formError.value = null;
});

const title = computed(() => t('huvela.devices.revoke.title', { name: props.device?.name ?? '' }));

async function onSubmit() {
  if (!props.device) return;
  const revoked = await revoke.run({ reason: reason.value.trim() }, { expectedVersion: props.device.version });
  if (!revoked) {
    formError.value = revoke.message ?? null;
    return;
  }
  open.value = false;
  emit('revoked');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="t('huvela.devices.revoke.submit')"
    :loading="revoke.pending"
    :dirty="reason !== ''"
  >
    <template #intro>
      {{ t('huvela.devices.revoke.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t('huvela.devices.fields.reason')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
          :maxlength="500"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
