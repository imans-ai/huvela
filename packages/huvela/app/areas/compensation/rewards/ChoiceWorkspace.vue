<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

const props = defineProps<{ section: 'programs' | 'windows' | 'elections' | 'life_events'; programId?: string }>();
interface Program { id: string; name: string; legalEntityId: string; draft: object; version: number; versions: { id: string; revision: number }[] }
interface Election { id: string; windowId: string; personName: string | null; closesAt: string; details: { state: string; defaulted?: boolean; reason?: string } }
interface Life { id: string; personName: string | null; version: number; state: string; details?: { kind: string; occurredOn: string; evidenceId: string } }

const route = '/api/huvela/ui/compensation/choices';
const key = 'huvela.compensation.rewards';
const { t } = useI18n();
const time = useTimeFormat();
const query = useHuvelaQuery<{ programs: Program[]; elections: Election[]; lifeEvents: Life[] }>(route);
const command = useHuvelaCommand<Record<string, unknown>, { warnings?: string[] }>('POST', route);
const formError = ref('');
const saved = ref(false);
const warnings = ref<string[]>([]);
const programForm = reactive({ id: '', name: '', legalEntityId: '', terms: '', version: 0 });
const windowForm = reactive({ programVersionId: '', kind: 'annual', relationshipIds: '', opensAt: '', closesAt: '', effectiveFrom: '', categories: '' });
const confirming = ref<Life>();
const split = (value: string) => value.split(/[\s,]+/).filter(Boolean);
const programs = computed(() => (query.data?.programs ?? []).filter(row => !props.programId || row.id === props.programId));
const versions = computed(() => (query.data?.programs ?? []).flatMap(row => row.versions.map(version => ({ value: version.id, label: `${row.name} · ${version.revision}` }))));
const windows = computed(() => [...new Map((query.data?.elections ?? []).map(row => [row.windowId, row])).values()]);

function edit(row: Program) {
  Object.assign(programForm, { id: row.id, name: row.name, legalEntityId: row.legalEntityId, terms: JSON.stringify(row.draft, null, 2), version: row.version });
}
async function run(input: Record<string, unknown>) {
  formError.value = '';
  saved.value = false;
  warnings.value = [];
  const result = await command.run(input);
  if (!result) return false;
  warnings.value = result.warnings ?? [];
  saved.value = true;
  await query.refresh();
  return true;
}
async function save() {
  let terms: unknown;
  try {
    terms = JSON.parse(programForm.terms);
  }
  catch {
    formError.value = t(`${key}.invalid_terms`);
    return;
  }
  if (await run({ ...programForm, id: programForm.id || undefined, terms, action: 'program' })) {
    Object.assign(programForm, { id: '', name: '', legalEntityId: '', terms: '', version: 0 });
  }
}
async function open() {
  const { programVersionId, effectiveFrom, kind, relationshipIds, categories } = windowForm;
  const start = Date.parse(windowForm.opensAt);
  const end = Date.parse(windowForm.closesAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    formError.value = t(`${key}.invalid_dates`);
    return;
  }
  const common = { programVersionId, effectiveFrom, opensAt: new Date(start).toISOString(), closesAt: new Date(end).toISOString() };
  const event = confirming.value;
  if (await run(event
    ? { ...common, action: 'confirm', lifeEventId: event.id, version: event.version, categories: split(categories) }
    : { ...common, action: 'window', kind, relationshipIds: split(relationshipIds) })) confirming.value = undefined;
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansFormError
      v-if="formError || command.message"
      :message="formError || command.message"
    />
    <p
      v-if="saved"
      role="status"
    >
      {{ t(`${key}.saved`) }}
    </p>
    <p
      v-for="warning in warnings"
      :key="warning"
      class="text-warning"
    >
      {{ t(`${key}.warning.${warning}`) }}
    </p>
    <HuvelaRegion :query="query">
      <ul
        v-if="section === 'programs'"
        class="divide-y divide-default"
      >
        <li
          v-for="row in programs"
          :key="row.id"
          class="flex flex-wrap items-center gap-3 py-3"
        >
          <ULink :to="`/huvela/compensation/benefits/${row.id}`">{{ row.name }}</ULink>
          <UButton
            variant="soft"
            :label="t(`${key}.edit`)"
            @click="edit(row)"
          />
          <UButton
            :label="t(`${key}.publish`)"
            :loading="command.pending"
            @click="run({ action: 'publish', programId: row.id, version: row.version })"
          />
        </li>
      </ul>
      <UForm
        v-if="section === 'programs'"
        :state="programForm"
        class="flex max-w-2xl flex-col gap-3"
        @submit="save"
      >
        <UFormField :label="t(`${key}.name`)">
          <UInput
            v-model="programForm.name"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.legal_entity`)">
          <UInput
            v-model="programForm.legalEntityId"
            :disabled="!!programForm.id"
            required
          />
        </UFormField>
        <UFormField
          :label="t(`${key}.terms`)"
          :hint="t(`${key}.terms_hint`)"
        >
          <UTextarea
            v-model="programForm.terms"
            class="w-full"
            :rows="12"
            required
          />
        </UFormField>
        <UButton
          class="self-start"
          type="submit"
          :label="t(`${key}.save`)"
          :loading="command.pending"
        />
      </UForm>
      <ul
        v-if="section === 'windows' || section === 'elections'"
        class="divide-y divide-default"
      >
        <li
          v-for="row in section === 'windows' ? windows : query.data?.elections ?? []"
          :key="row.id"
          class="flex min-h-16 flex-wrap items-center gap-3 py-3"
        >
          <span>{{ t(`${key}.deadline`, { date: time.instant(row.closesAt) }) }}</span>
          <template v-if="section === 'elections'">
            <UBadge variant="soft">
              {{ t(`${key}.states.${row.details.state}`) }}
            </UBadge>
            <span v-if="row.details.defaulted">{{ t(`${key}.defaulted`) }}</span>
            <span v-if="row.details.reason">{{ t(`${key}.result.${row.details.reason.split('.').at(-1)}`, t(`${key}.unavailable_option`)) }}</span>
            <span class="text-sm text-muted">{{ row.personName ?? t('huvela.people.management.unknown_person') }}</span>
          </template>
          <UButton
            v-else
            variant="soft"
            :label="t(`${key}.apply_defaults`)"
            :loading="command.pending"
            @click="run({ action: 'defaults', windowId: row.windowId })"
          />
        </li>
      </ul>
      <ul
        v-if="section === 'life_events'"
        class="divide-y divide-default"
      >
        <li
          v-for="row in query.data?.lifeEvents ?? []"
          :key="row.id"
          class="flex min-h-16 flex-wrap items-center gap-3 py-3"
        >
          <template v-if="row.details">
            <span>{{ t(`${key}.kinds.${row.details.kind}`) }} · {{ time.date(row.details.occurredOn) }}</span>
            <span>{{ row.personName ?? t('huvela.people.management.unknown_person') }}</span>
            <span class="break-all text-sm text-muted">{{ t('huvela.compensation.rewards.evidence') }}: {{ row.details.evidenceId }}</span>
            <UButton
              v-if="row.state === 'declared'"
              variant="soft"
              :label="t(`${key}.confirm`)"
              @click="confirming = row"
            />
            <UBadge
              v-else
              variant="soft"
            >
              {{ t(`${key}.states.confirmed`) }}
            </UBadge>
          </template>
        </li>
      </ul>
      <UForm
        v-if="section === 'windows' || confirming"
        :state="windowForm"
        class="flex max-w-2xl flex-col gap-3"
        @submit="open"
      >
        <UFormField :label="t(`${key}.published_version`)">
          <USelect
            v-model="windowForm.programVersionId"
            :items="versions"
          />
        </UFormField>
        <template v-if="!confirming">
          <UFormField :label="t(`${key}.window_kind`)">
            <USelect
              v-model="windowForm.kind"
              :items="['annual', 'new_hire'].map((value) => ({ value, label: t(`${key}.${value}`) }))"
            />
          </UFormField>
          <UFormField :label="t(`${key}.roster`)">
            <UTextarea
              v-model="windowForm.relationshipIds"
              required
            />
          </UFormField>
        </template>
        <UFormField
          v-else
          :label="t(`${key}.categories`)"
        >
          <UInput
            v-model="windowForm.categories"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.opens_at`)">
          <UInput
            v-model="windowForm.opensAt"
            type="datetime-local"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.closes_at`)">
          <UInput
            v-model="windowForm.closesAt"
            type="datetime-local"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.effective_from`)">
          <UInput
            v-model="windowForm.effectiveFrom"
            type="date"
            required
          />
        </UFormField>
        <UButton
          class="self-start"
          type="submit"
          :label="t(`${key}.${confirming ? 'confirm' : 'open'}`)"
          :loading="command.pending"
        />
      </UForm>
    </HuvelaRegion>
  </section>
</template>
