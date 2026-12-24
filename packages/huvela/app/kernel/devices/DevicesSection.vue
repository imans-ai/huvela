<script setup lang="ts">
/**
 * The Organization's Devices: enrol one for an Establishment, see its kind, capabilities and
 * credential (its last four characters only), rotate the credential or revoke the Device. A new
 * credential is shown once, right after enrolment or rotation, to install on the Device; it is
 * never shown again.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../screens';
import EnrolDeviceForm from './EnrolDeviceForm.vue';
import RevokeDeviceForm from './RevokeDeviceForm.vue';
import { useDeviceCapabilities, useDeviceCommands, useDevices } from './queries';
import type { DeviceRow, IssuedCredential } from './types';

const { t, locale } = useI18n();
const confirm = useImansConfirm();
const toast = useToast();

const includeRevoked = ref(false);
const rows = useDevices(() => ({ includeRevoked: includeRevoked.value }));
const capabilities = useDeviceCapabilities();
const registered = computed(() => capabilities.data ?? []);
const canEnrol = computed(() => registered.value.length > 0);

const enrolOpen = ref(false);
const revokeOpen = ref(false);
const revoking = ref<DeviceRow | null>(null);
const issued = ref<IssuedCredential | null>(null);
const target = ref('');
const { rotate } = useDeviceCommands(() => target.value);

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }));
const formatDate = (at: string) => dateFormat.value.format(new Date(at));

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.devices.fields.name') },
  { accessorKey: 'establishmentName', header: t('huvela.devices.fields.establishment') },
  { accessorKey: 'kind', header: t('huvela.devices.fields.kind') },
  { accessorKey: 'capabilities', header: t('huvela.devices.fields.capabilities') },
  { accessorKey: 'credentialHint', header: t('huvela.devices.fields.credential') },
  { accessorKey: 'state', header: t('huvela.devices.fields.state') },
  { id: 'actions', header: t('huvela.devices.list.actions') },
]);

const capabilityText = (row: DeviceRow) => row.capabilities.map(capability => t(capability.labelKey)).join(', ') || '—';
const credentialText = (row: DeviceRow) => t('huvela.devices.list.credential_line', { hint: row.credentialHint, date: formatDate(row.credentialIssuedAt) });
const stateText = (row: DeviceRow) => (row.state === 'revoked' && row.revokedAt
  ? t('huvela.devices.states.revoked_on', { date: formatDate(row.revokedAt) })
  : t(`huvela.devices.states.${row.state}`));

function onIssued(answer: IssuedCredential) {
  issued.value = answer;
  void rows.refresh();
}

function dismiss() {
  issued.value = null;
}

async function rotateDevice(row: DeviceRow) {
  const confirmed = await confirm({
    title: t('huvela.devices.rotate.title', { name: row.name }),
    description: t('huvela.devices.rotate.description'),
    confirmLabel: t('huvela.devices.rotate.confirm'),
    destructive: true,
  });
  if (!confirmed) return;
  target.value = row.id;
  const answer = await rotate.run({}, { expectedVersion: row.version });
  if (!answer) {
    toast.add({ title: rotate.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  onIssued(answer);
}

function revokeDevice(row: DeviceRow) {
  revoking.value = row;
  revokeOpen.value = true;
}

const actionsOf = (row: DeviceRow) => [[
  { label: t('huvela.devices.rotate.action'), icon: 'i-lucide-refresh-cw', onSelect: () => rotateDevice(row) },
  { label: t('huvela.devices.revoke.action'), icon: 'i-lucide-ban', color: 'error' as const, onSelect: () => revokeDevice(row) },
]];
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.devices.list.title')"
      :description="t('huvela.devices.list.description')"
    >
      <template #actions>
        <UButton
          icon="i-lucide-plus"
          :label="t('huvela.devices.enrol.title')"
          :disabled="!canEnrol"
          @click="enrolOpen = true"
        />
      </template>
    </ImansSectionHeader>
    <UAlert
      v-if="capabilities.data && !canEnrol"
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      :title="t('huvela.devices.list.no_capability_title')"
      :description="t('huvela.devices.list.no_capability_description')"
    />
    <UAlert
      v-if="issued"
      color="info"
      variant="subtle"
      icon="i-lucide-key-round"
      :title="t('huvela.devices.credential.title', { name: issued.device.name })"
      :actions="[{ label: t('huvela.devices.credential.done'), color: 'neutral', variant: 'outline', onClick: dismiss }]"
    >
      <template #description>
        <span class="flex flex-col gap-2">
          <span>{{ t('huvela.devices.credential.description') }}</span>
          <ImansCodePanel
            :code="issued.credential"
            :title="t('huvela.devices.fields.credential')"
          />
        </span>
      </template>
    </UAlert>
    <USwitch
      v-model="includeRevoked"
      :label="t('huvela.devices.list.include_revoked')"
    />
    <HuvelaRegion
      :query="rows"
      :empty="{ icon: 'i-lucide-tablet-smartphone', title: t('huvela.devices.list.empty_title'), description: t('huvela.devices.list.empty_description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.devices.list.title')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.devices.list.title')"
            >
              <template #name-cell="{ row }">
                <span class="font-medium text-highlighted">{{ row.original.name }}</span>
              </template>
              <template #establishmentName-cell="{ row }">
                {{ row.original.establishmentName ?? '—' }}
              </template>
              <template #kind-cell="{ row }">
                {{ t(`huvela.devices.kinds.${row.original.kind}`) }}
              </template>
              <template #capabilities-cell="{ row }">
                {{ capabilityText(row.original) }}
              </template>
              <template #credentialHint-cell="{ row }">
                {{ credentialText(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :color="row.original.state === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                  :icon="row.original.state === 'active' ? 'i-lucide-circle-check' : 'i-lucide-ban'"
                  :label="stateText(row.original)"
                />
              </template>
              <template #actions-cell="{ row }">
                <UDropdownMenu
                  v-if="row.original.state === 'active'"
                  :items="actionsOf(row.original)"
                >
                  <UButton
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-ellipsis"
                    :aria-label="t('huvela.devices.list.actions_of', { name: row.original.name })"
                  />
                </UDropdownMenu>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex min-h-16 flex-col gap-1 py-3">
              <span class="font-medium text-highlighted">{{ row.name }}</span>
              <span class="text-sm text-muted">{{ row.establishmentName ?? '—' }} · {{ t(`huvela.devices.kinds.${row.kind}`) }}</span>
              <span class="text-sm text-muted">{{ capabilityText(row) }}</span>
              <span class="text-sm text-muted">{{ credentialText(row) }} · {{ stateText(row) }}</span>
              <div
                v-if="row.state === 'active'"
                class="flex flex-wrap gap-2 pt-1"
              >
                <UButton
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-refresh-cw"
                  :label="t('huvela.devices.rotate.action')"
                  @click="rotateDevice(row)"
                />
                <UButton
                  color="error"
                  variant="outline"
                  icon="i-lucide-ban"
                  :label="t('huvela.devices.revoke.action')"
                  @click="revokeDevice(row)"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <EnrolDeviceForm
      v-model:open="enrolOpen"
      :capabilities="registered"
      @issued="onIssued"
    />
    <RevokeDeviceForm
      v-model:open="revokeOpen"
      :device="revoking"
      @revoked="rows.refresh()"
    />
  </section>
</template>
