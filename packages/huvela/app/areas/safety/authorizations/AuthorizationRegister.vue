<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import ClearanceBadge from './ClearanceBadge.vue';

type Value = 'cleared' | 'not_cleared' | 'pending' | 'unknown';
type State = 'draft' | 'awaiting_acceptance' | 'effective' | 'suspended' | 'expired' | 'revoked';
type RecordRow = { id: string; personName: string | null; activity: string; from: string; until: string; version: number; state: State; value: Value; medical?: Value; attestations: { certificationCode: string; reference: string; from: string; until: string }[] };
type Register = { date: string; activities: { id: string; code: string; name: string; training: string[]; equipment: string[]; medicalRequired: boolean }[]; records: RecordRow[] };
type Action = 'activity' | 'draft' | 'issue' | 'hold' | 'revoke' | 'attest' | 'notice';
type Field = { key: string; type?: 'date' | 'optional-date' | 'optional-text' | 'site' | 'entity' | 'medical' | 'activity' };
const { t } = useI18n();
const base = 'huvela.safety.authorization';
const path = '/api/huvela/ui/safety/authorizations';
const query = useHuvelaQuery<Register>(path);
const write = useHuvelaCommand<{ action: Action; fields: Record<string, string> }, { id: string }>('POST', path);
const action = ref<Action>('activity');
const open = ref(false);
const fields = ref<Record<string, string>>({});
const dirty = ref(false);
const definitions: Record<Action, readonly Field[]> = {
  activity: [{ key: 'code' }, { key: 'name' }, { key: 'from', type: 'date' }, { key: 'training', type: 'optional-text' }, { key: 'equipment', type: 'optional-text' }, { key: 'medical', type: 'medical' }],
  draft: [{ key: 'relationshipId' }, { key: 'activity', type: 'activity' }, { key: 'scopeRef', type: 'site' }, { key: 'from', type: 'date' }, { key: 'until', type: 'date' }],
  issue: [],
  hold: [{ key: 'from', type: 'date' }, { key: 'until', type: 'optional-date' }, { key: 'reason' }],
  revoke: [{ key: 'on', type: 'date' }],
  attest: [{ key: 'code' }, { key: 'from', type: 'date' }, { key: 'until', type: 'date' }, { key: 'reference' }],
  notice: [{ key: 'legalEntityId', type: 'entity' }, { key: 'authority' }, { key: 'reference' }, { key: 'on', type: 'date' }],
};
const activityOptions = computed(() => (query.data?.activities ?? []).map(row => ({ value: row.code, label: row.name })));

function edit(next: Action, row?: RecordRow) {
  action.value = next;
  const day = query.data?.date ?? '';
  fields.value = { scopeKind: 'establishment', from: day, on: day, medical: 'true', ...(row ? { id: row.id, version: String(row.version) } : {}) };
  dirty.value = false;
  open.value = true;
}

function set(key: string, value: string) {
  fields.value[key] = value;
  dirty.value = true;
}

async function submit() {
  if (!await write.run({ action: action.value, fields: { ...fields.value } })) return;
  dirty.value = false;
  open.value = false;
  await query.refresh();
}
</script>

<template>
  <div class="space-y-4">
    <p class="text-muted">
      {{ t(`${base}.warning`) }}
    </p>
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="item in (['activity', 'draft', 'notice'] as const)"
        :key="item"
        :label="t(`${base}.actions.${item}`)"
        @click="edit(item)"
      />
    </div>
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <ul class="space-y-2">
          <li
            v-for="definition in data.activities"
            :key="definition.id"
            class="rounded-md border border-default p-4"
          >
            <p class="font-medium">
              {{ definition.name }}
            </p>
            <p class="text-sm text-muted">
              {{ t(`${base}.training`) }}: {{ definition.training.join(', ') || '—' }} · {{ t(`${base}.equipment`) }}: {{ definition.equipment.join(', ') || '—' }}
            </p>
          </li>
        </ul>
        <ImansEmptyState
          v-if="data.records.length === 0"
          icon="i-lucide-key-round"
          :heading-level="2"
          :title="t(`${base}.empty`)"
        />
        <ul
          v-else
          class="mt-4 space-y-2"
        >
          <li
            v-for="row in data.records"
            :key="row.id"
            class="space-y-2 rounded-md border border-default p-4"
          >
            <p class="font-medium">
              {{ row.activity }} · {{ t(`${base}.${row.state}`) }}
            </p>
            <p class="text-sm text-muted">
              {{ row.personName ?? t('huvela.people.management.unknown_person') }} · {{ row.from }} – {{ row.until }}
            </p>
            <ClearanceBadge :value="row.value" />
            <details>
              <summary>{{ t(`${base}.prerequisites`) }}</summary>
              <p v-if="row.medical">
                {{ t(`${base}.medical`) }}: {{ t(`${base}.${row.medical}`) }}
              </p>
              <ul>
                <li
                  v-for="(attestation, index) in row.attestations"
                  :key="index"
                >
                  {{ t(`${base}.heldOutside`) }} · {{ attestation.certificationCode }} · {{ attestation.reference }} · {{ attestation.from }} – {{ attestation.until }}
                </li>
              </ul>
            </details>
            <div
              v-if="row.state !== 'revoked' && row.state !== 'expired'"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="row.state === 'draft'"
                :label="t(`${base}.actions.issue`)"
                @click="edit('issue', row)"
              />
              <UButton
                v-else
                :label="t(`${base}.actions.hold`)"
                variant="outline"
                @click="edit('hold', row)"
              />
              <UButton
                :label="t(`${base}.actions.attest`)"
                variant="outline"
                @click="edit('attest', row)"
              />
              <UButton
                :label="t(`${base}.actions.revoke`)"
                variant="outline"
                @click="edit('revoke', row)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      form-id="huvela-safety-authorization-form"
      :title="t(`${base}.actions.${action}`)"
      :submit-label="t(`${base}.confirm`)"
      :dirty="dirty"
      :loading="write.pending"
    >
      <form
        id="huvela-safety-authorization-form"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <p v-if="action === 'hold' || action === 'revoke' || action === 'issue'">
          {{ t(`${base}.${action}Consequences`) }}
        </p>
        <template
          v-for="field in definitions[action]"
          :key="field.key"
        >
          <StructurePicker
            v-if="field.type === 'site' || field.type === 'entity'"
            :model-value="fields[field.key] ?? ''"
            :kind="field.type === 'site' ? 'establishment' : 'legal_entity'"
            :name="field.key"
            :label="t(`${base}.${field.key}`)"
            @update:model-value="set(field.key, $event ?? '')"
          />
          <UCheckbox
            v-else-if="field.type === 'medical'"
            :model-value="fields[field.key] === 'true'"
            :label="t(`${base}.medicalRequired`)"
            @update:model-value="set(field.key, String($event === true))"
          />
          <UFormField
            v-else
            :label="t(`${base}.${field.key}`)"
            :name="field.key"
          >
            <USelect
              v-if="field.type === 'activity'"
              :model-value="fields[field.key]"
              :items="activityOptions"
              class="w-full"
              @update:model-value="set(field.key, $event)"
            />
            <UInput
              v-else
              :model-value="fields[field.key] ?? ''"
              :type="field.type === 'date' || field.type === 'optional-date' ? 'date' : 'text'"
              :required="field.type !== 'optional-date' && field.type !== 'optional-text'"
              class="w-full"
              @update:model-value="set(field.key, String($event ?? ''))"
            />
          </UFormField>
        </template>
        <ImansFormError :message="write.message" />
      </form>
    </ImansFormSlideover>
  </div>
</template>
