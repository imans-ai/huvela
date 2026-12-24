<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { DeskView } from './types';
import { useServiceRouting } from './worklist-queries';

const props = defineProps<{ desks: readonly DeskView[] }>();
const { t } = useI18n();
const toast = useToast();
const key = 'huvela.services.levels';
const base = '/api/huvela/ui/services';
const deskKey = ref<string | undefined>();
const organization = useHuvelaQuery<{ enabled: boolean; reopenDays: number; version: number }>(`${base}/level-settings`);
type DeskSettings = { legalEntityId: string | null; establishmentId: string | null; escalationPersonId: string | null; escalationDays: number | null; version: number };
const desk = useHuvelaQuery<DeskSettings>(`${base}/level-settings`, { query: () => ({ deskKey: deskKey.value }) });
const routing = useServiceRouting();
const orgSave = useHuvelaCommand<{ enabled: boolean; reopenDays: number }, { version: number }>('PUT', `${base}/level-settings`);
const deskSave = useHuvelaCommand<Omit<DeskSettings, 'version'> & { deskKey: string }, DeskSettings>('PUT', `${base}/desk-level-settings`);
const enabled = ref(true);
const reopenDays = ref('5');
const calendar = ref('request');
const escalationPerson = ref('none');
const escalationDays = ref('');

const calendars = computed(() => [
  { value: 'request', label: t(`${key}.request_calendar`) },
  ...(routing.data?.places.legalEntities ?? []).map(({ id, name }) => ({ value: `entity:${id}`, label: name })),
  ...(routing.data?.places.establishments ?? []).map(({ id, name }) => ({ value: `site:${id}`, label: name })),
]);
const escalationPeople = computed(() => {
  const current = props.desks.find(({ key }) => key === deskKey.value);
  const people = new Map([...(current?.leads ?? []), ...(current?.members ?? [])].map(({ personId, name }) => [personId, name]));
  return [{ value: 'none', label: '—' }, ...[...people].map(([value, label]) => ({ value, label }))];
});

watch(() => organization.data, (data) => {
  if (!data) return;
  enabled.value = data.enabled;
  reopenDays.value = String(data.reopenDays);
}, { immediate: true });
watch(() => desk.data, (data) => {
  if (!data || !deskKey.value) return;
  calendar.value = data.establishmentId ? `site:${data.establishmentId}` : data.legalEntityId ? `entity:${data.legalEntityId}` : 'request';
  escalationPerson.value = data.escalationPersonId ?? 'none';
  escalationDays.value = data.escalationDays?.toString() ?? '';
}, { immediate: true });

async function saveOrganization() {
  const data = organization.data;
  if (!data || !await orgSave.run({ enabled: enabled.value, reopenDays: Number(reopenDays.value) }, { expectedVersion: data.version })) return;
  toast.add({ title: t(`${key}.saved`), color: 'success' });
  await organization.refresh();
}

async function saveDesk() {
  const data = desk.data;
  if (!data || !deskKey.value) return;
  const [kind, id] = calendar.value.split(':');
  const person = escalationPerson.value === 'none' ? null : escalationPerson.value;
  if (!await deskSave.run({ deskKey: deskKey.value, legalEntityId: kind === 'entity' ? id ?? null : null,
    establishmentId: kind === 'site' ? id ?? null : null, escalationPersonId: person, escalationDays: person ? Number(escalationDays.value) : null,
  }, { expectedVersion: data.version })) return;
  toast.add({ title: t(`${key}.saved`), color: 'success' });
  await desk.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <HuvelaRegion :query="organization">
      <form
        class="flex flex-col gap-4"
        @submit.prevent="saveOrganization"
      >
        <ImansFormError
          v-if="orgSave.message"
          :message="orgSave.message"
        />
        <USwitch
          v-model="enabled"
          :label="t(`${key}.enabled`)"
        />
        <UFormField
          name="reopenDays"
          :label="t(`${key}.reopen_days`)"
        >
          <UInput
            v-model="reopenDays"
            inputmode="numeric"
          />
        </UFormField>
        <UButton
          type="submit"
          class="self-start"
          :loading="orgSave.pending"
          :label="t(`${key}.save`)"
        />
      </form>
    </HuvelaRegion>
    <UFormField
      name="desk"
      :label="t('huvela.services.desk.settings.services.desk')"
    >
      <USelect
        v-model="deskKey"
        class="w-full"
        :items="desks.map(({ key, name }) => ({ value: key, label: name }))"
      />
    </UFormField>
    <HuvelaRegion
      v-if="deskKey"
      :query="desk"
    >
      <form
        class="flex flex-col gap-4"
        @submit.prevent="saveDesk"
      >
        <ImansFormError
          v-if="deskSave.message"
          :message="deskSave.message"
        />
        <UFormField
          name="calendar"
          :label="t(`${key}.desk_calendar`)"
        >
          <USelect
            v-model="calendar"
            class="w-full"
            :items="calendars"
          />
        </UFormField>
        <UFormField
          name="escalationPerson"
          :label="t(`${key}.escalation_person`)"
        >
          <USelect
            v-model="escalationPerson"
            class="w-full"
            :items="escalationPeople"
          />
        </UFormField>
        <UFormField
          v-if="escalationPerson !== 'none'"
          name="escalationDays"
          :label="t(`${key}.escalation_days`)"
        >
          <UInput
            v-model="escalationDays"
            inputmode="numeric"
          />
        </UFormField>
        <UButton
          type="submit"
          class="self-start"
          :loading="deskSave.pending"
          :label="t(`${key}.save`)"
        />
      </form>
    </HuvelaRegion>
  </div>
</template>
