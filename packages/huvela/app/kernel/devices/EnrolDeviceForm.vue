<script setup lang="ts">
/**
 * Enrols a Device for an Establishment: its name, its kind (a kiosk or a Notice Screen) and the
 * Device Capabilities it may use, among those registered that fit the kind. On success the page
 * shows the credential, once. No idempotency key: a replay would keep the secret.
 */
import { computed, ref, watch } from 'vue';
import { StructurePicker } from '../structure';
import { useEnrolDevice } from './queries';
import { DEVICE_KINDS, type DeviceKind, type IssuedCredential, type RegisteredCapability } from './types';

const props = defineProps<{ capabilities: readonly RegisteredCapability[] }>();
const emit = defineEmits<{ issued: [issued: IssuedCredential] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'devices-enrol-form';
const formError = ref<string | null>(null);
const name = ref('');
const establishmentId = ref('');
const kind = ref<DeviceKind>('kiosk');
const chosen = ref<string[]>([]);
const enrol = useEnrolDevice();

watch(open, (opened) => {
  if (!opened) return;
  name.value = '';
  establishmentId.value = '';
  kind.value = 'kiosk';
  chosen.value = [];
  formError.value = null;
});

const fitting = computed(() => props.capabilities.filter(capability => capability.kinds.includes(kind.value)));
watch(kind, () => {
  chosen.value = chosen.value.filter(code => fitting.value.some(capability => capability.code === code));
});

const kindItems = computed(() => DEVICE_KINDS.map(value => ({
  value,
  label: t(`huvela.devices.kinds.${value}`),
  description: t(`huvela.devices.kinds.${value}_description`),
})));

function toggle(code: string, on: boolean | 'indeterminate') {
  chosen.value = on === true ? [...chosen.value, code] : chosen.value.filter(item => item !== code);
}

async function onSubmit() {
  const issued = await enrol.run({ name: name.value.trim(), establishmentId: establishmentId.value, kind: kind.value, capabilities: [...chosen.value] });
  if (!issued) {
    formError.value = enrol.message ?? null;
    return;
  }
  open.value = false;
  emit('issued', issued);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.devices.enrol.title')"
    :form-id="formId"
    :submit-label="t('huvela.devices.enrol.submit')"
    :loading="enrol.pending"
    :dirty="name !== '' || chosen.length > 0"
  >
    <template #intro>
      {{ t('huvela.devices.enrol.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="name"
        :label="t('huvela.devices.fields.name')"
        :description="t('huvela.devices.enrol.name_help')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
          :maxlength="80"
        />
      </UFormField>
      <StructurePicker
        v-model="establishmentId"
        kind="establishment"
        name="establishmentId"
        :label="t('huvela.devices.fields.establishment')"
        required
      />
      <UFormField
        name="kind"
        :label="t('huvela.devices.fields.kind')"
        required
      >
        <URadioGroup
          v-model="kind"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="capabilities"
        :label="t('huvela.devices.fields.capabilities')"
        :description="t('huvela.devices.enrol.capabilities_help')"
        required
      >
        <div
          v-if="fitting.length > 0"
          class="flex flex-col gap-2"
        >
          <UCheckbox
            v-for="capability in fitting"
            :key="capability.code"
            :model-value="chosen.includes(capability.code)"
            :label="t(capability.labelKey)"
            :description="capability.identifiesWorker ? t('huvela.devices.enrol.identifies_worker') : undefined"
            @update:model-value="toggle(capability.code, $event)"
          />
        </div>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('huvela.devices.enrol.no_fitting_capability') }}
        </p>
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
