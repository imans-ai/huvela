<script setup lang="ts">
/**
 * The Employment tab of the Person Record: the Person's relationships the viewer may see, one at a
 * time with a switcher when there are two or more (each names its Legal Entity, kind and status, so
 * a person with two contracts is clear at a glance). For the one shown: status and dates, Legal
 * Entity, Registration Number, Worker Category, the contract terms with their history, the work
 * contact and its Custom Fields; for a draft, what blocks its confirmation. Other groups add
 * sections below the facts through the frame's registry (`registerEmploymentSection`).
 *
 * A specialist who manages people drafts a relationship here, confirms a draft as a direct hire,
 * cancels one that has not started (or a no-show while the pack's window is open), edits the work contact and, with its own Permission, corrects
 * a Registration Number. Copy follows the kind. Other groups add draft entries for other kinds
 * through `./sections.ts` (the draft of a contractor or an external worker). Props and events
 * as every Record tab.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { CustomFieldsPanel } from '../../../../kernel/custom-fields';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { employmentSections } from '../../frames';
import type { PersonRecord } from '../../identity/persons/types';
import DraftRelationshipForm from './DraftRelationshipForm.vue';
import RelationshipActionForm from './RelationshipActionForm.vue';
import { useRelationshipFacts } from './queries';
import { draftEntries } from './sections';
import { type ContractTermsEntry, type EmploymentRelationship, type RelationshipAction, STATE_COLORS, defaultRelationship, displayState, isNumberedKind, kindWord } from './types';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const personId = computed(() => props.record.person.id);
const mayManage = computed(() => session.can('huvela.people.manage') && !props.record.self);
const mayCorrect = computed(() => session.can('huvela.registration_number.correct') && !props.record.self);
const today = new Date().toISOString().slice(0, 10);

const employment = useRelationshipFacts(personId);
const selectedId = ref<string>('');
watch(() => employment.data, (data) => {
  if (!data) return;
  if (!data.relationships.some(item => item.id === selectedId.value)) selectedId.value = defaultRelationship(data.relationships)?.id ?? '';
}, { immediate: true });
const selected = computed<EmploymentRelationship | null>(() => employment.data?.relationships.find(item => item.id === selectedId.value) ?? null);
const facts = computed(() => selected.value?.employment ?? null);

const summary = (item: EmploymentRelationship) => {
  const kind = item.employment ? t(`huvela.people.relationships_core.kinds.${item.employment.kind}`) : null;
  const state = item.employment ? t(`huvela.people.relationships_core.states.${displayState(item.employment)}`) : null;
  return [item.legalEntity.name, kind, state].filter(Boolean).join(' · ');
};
const switcherItems = computed(() => (employment.data?.relationships ?? []).map(item => ({ value: item.id, label: summary(item) })));

const period = (from: string | null, to: string | null) => {
  if (from && to) return t('huvela.people.relationships_core.period.between', { from: format.date(from), to: format.date(to) });
  if (from) return t('huvela.people.relationships_core.period.since', { from: format.date(from) });
  if (to) return t('huvela.people.relationships_core.period.until', { to: format.date(to) });
  return '';
};

const notRecorded = computed(() => t('huvela.people.relationships_core.not_recorded'));
const contractLabel = (terms: ContractTermsEntry) => t(`huvela.pack.generic.people.contract_types.${terms.contractType}`);

const details = computed(() => {
  const item = selected.value;
  const data = facts.value;
  if (!item || !data) return [];
  const terms = data.contractTerms;
  return [
    { key: 'legalEntity', label: t('huvela.people.relationships_core.fields.legal_entity'), value: item.legalEntity.name },
    { key: 'kind', label: t('huvela.people.relationships_core.fields.kind'), value: t(`huvela.people.relationships_core.kinds.${data.kind}`) },
    ...(isNumberedKind(data.kind) ? [{ key: 'number', label: t(kindWord(data.kind, 'number')), value: data.registrationNumber ?? t('huvela.people.relationships_core.number_on_confirmation') }] : []),
    { key: 'start', label: t(kindWord(data.kind, 'start')), value: format.date(data.start) },
    { key: 'end', label: t('huvela.people.relationships_core.fields.last_day'), value: data.end ? format.date(data.end) : notRecorded.value },
    { key: 'category', label: t('huvela.people.relationships_core.fields.category'), value: data.category ? t(data.category.labelKey) : notRecorded.value },
    { key: 'contract', label: t('huvela.people.relationships_core.fields.contract_type'), value: terms ? contractLabel(terms) : notRecorded.value },
    { key: 'plannedEnd', label: t('huvela.people.relationships_core.fields.planned_end'), value: terms?.plannedEnd ? format.date(terms.plannedEnd) : notRecorded.value },
    { key: 'hours', label: t('huvela.people.relationships_core.fields.weekly_hours'), value: terms?.weeklyHours ?? notRecorded.value },
  ];
});

const traitList = computed(() => {
  const data = facts.value;
  if (!data) return [];
  return (Object.entries(data.traits) as [keyof typeof data.traits, boolean][]).filter(([, value]) => value).map(([key]) => t(`huvela.people.relationships_core.traits.${key}`));
});

/** The sections other groups add below the relationship's facts (placement), remounted after a change. */
const sections = employmentSections();
const sectionsKey = ref(0);

const draftOpen = ref(false);
const entries = draftEntries();
const entryOpen = ref<string | null>(null);

/** A draft entry's slideover opened or closed (`update:open` of a component the tab does not know). */
function setEntryOpen(id: string, value: unknown) {
  entryOpen.value = value === true ? id : null;
}
const actionOpen = ref(false);
const action = ref<RelationshipAction>('confirm');

function act(next: RelationshipAction) {
  action.value = next;
  actionOpen.value = true;
}

async function saved() {
  await employment.refresh();
  sectionsKey.value += 1;
  emit('changed');
}

const mayCancel = computed(() => {
  const data = facts.value;
  if (!data || !mayManage.value) return false;
  // A started relationship stays cancellable while the pack's no-show window is open.
  return data.recordState === 'draft' || (data.recordState === 'confirmed' && (data.state === 'pre_hire' || data.noShowUntil !== null));
});

const empty = computed(() => ({
  icon: 'i-lucide-briefcase',
  title: t('huvela.people.relationships_core.empty.title'),
  description: mayManage.value ? t('huvela.people.relationships_core.empty.description') : t('huvela.people.relationships_core.empty.description_view'),
}));
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansSectionHeader
      :title="t('huvela.people.relationships_core.title')"
      :description="t('huvela.people.relationships_core.description')"
    >
      <template #actions>
        <UButton
          v-if="mayManage"
          :label="t('huvela.people.relationships_core.draft.open')"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          @click="draftOpen = true"
        />
        <template v-if="mayManage">
          <UButton
            v-for="entry in entries"
            :key="entry.id"
            :label="t(entry.labelKey)"
            :icon="entry.icon"
            color="neutral"
            variant="outline"
            @click="entryOpen = entry.id"
          />
        </template>
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="employment"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UFormField
            v-if="data.relationships.length > 1"
            :label="t('huvela.people.relationships_core.switcher', { count: data.relationships.length })"
            class="w-full @3xl:w-auto @3xl:max-w-xl"
          >
            <USelect
              v-model="selectedId"
              class="w-full"
              :items="switcherItems"
            />
          </UFormField>
          <section
            v-if="selected"
            class="flex flex-col gap-4"
            :aria-label="summary(selected)"
          >
            <ImansSectionHeader
              :title="selected.legalEntity.name"
              :description="facts ? period(facts.stateFrom, facts.stateTo) : undefined"
            >
              <template #actions>
                <div class="flex flex-wrap gap-2">
                  <UBadge
                    v-if="facts"
                    :label="t(`huvela.people.relationships_core.kinds.${facts.kind}`)"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="facts"
                    :label="t(`huvela.people.relationships_core.states.${displayState(facts)}`)"
                    :color="STATE_COLORS[displayState(facts)]"
                    variant="subtle"
                  />
                </div>
              </template>
            </ImansSectionHeader>
            <HuvelaRecordsOnlyNotice
              v-if="facts?.recordsOnly"
              level="partial"
              :notes="['huvela.pack.generic.people.notes.relationship_records_only']"
            />
            <p
              v-if="!facts"
              class="text-muted"
            >
              {{ t('huvela.people.relationships_core.no_employment_class') }}
            </p>
            <template v-else>
              <div
                v-if="facts.draft"
                class="flex flex-col gap-2 rounded-md border border-default p-4"
                role="status"
              >
                <p class="font-medium text-highlighted">
                  {{ facts.draft.findings.some(item => item.severity === 'error') ? t('huvela.people.relationships_core.draft.blocked') : t('huvela.people.relationships_core.draft.ready') }}
                </p>
                <ul
                  v-if="facts.draft.findings.length > 0"
                  class="flex list-disc flex-col gap-1 ps-5 text-sm"
                >
                  <li
                    v-for="(finding, index) in facts.draft.findings"
                    :key="index"
                    :class="finding.severity === 'error' ? 'text-error' : 'text-warning'"
                  >
                    {{ t(finding.labelKey, { ...finding.params }) }}
                  </li>
                </ul>
              </div>
              <p
                v-if="facts.recordState === 'cancelled' && facts.cancelReason"
                class="text-muted"
              >
                {{ t('huvela.people.relationships_core.cancelled_because', { reason: facts.cancelReason }) }}
              </p>
              <div
                v-if="mayManage || mayCorrect"
                class="flex flex-wrap gap-2"
              >
                <UButton
                  v-if="mayManage && facts.recordState === 'draft'"
                  :label="t('huvela.people.relationships_core.actions.confirm_open')"
                  icon="i-lucide-check"
                  color="primary"
                  :disabled="facts.draft?.findings.some(item => item.severity === 'error')"
                  @click="act('confirm')"
                />
                <UButton
                  v-if="mayCancel"
                  :label="t('huvela.people.relationships_core.actions.cancel_open')"
                  color="neutral"
                  variant="outline"
                  @click="act('cancel')"
                />
                <UButton
                  v-if="mayManage && facts.recordState !== 'cancelled'"
                  :label="t('huvela.people.relationships_core.actions.contact_open')"
                  color="neutral"
                  variant="outline"
                  @click="act('contact')"
                />
                <UButton
                  v-if="mayCorrect && facts.registrationNumber"
                  :label="t('huvela.people.relationships_core.actions.correct_open')"
                  color="neutral"
                  variant="outline"
                  @click="act('correct')"
                />
              </div>
              <dl class="grid gap-x-6 @3xl:grid-cols-2">
                <div
                  v-for="field in details"
                  :key="field.key"
                  class="flex flex-col gap-1 border-b border-default py-3"
                >
                  <dt class="text-sm text-muted">
                    {{ field.label }}
                  </dt>
                  <dd class="text-highlighted tabular-nums">
                    {{ field.value }}
                  </dd>
                </div>
              </dl>
              <div
                v-if="traitList.length > 0"
                class="flex flex-col gap-2"
              >
                <h3 class="text-sm font-medium text-highlighted">
                  {{ t('huvela.people.relationships_core.traits.title') }}
                </h3>
                <div class="flex flex-wrap gap-2">
                  <UBadge
                    v-for="trait in traitList"
                    :key="trait"
                    :label="trait"
                    color="neutral"
                    variant="subtle"
                  />
                </div>
              </div>
              <details v-if="facts.contractHistory.length > 0">
                <summary class="cursor-pointer text-sm font-medium text-highlighted">
                  {{ t('huvela.people.relationships_core.terms_history', { count: facts.contractHistory.length }) }}
                </summary>
                <ol class="mt-2 flex flex-col">
                  <li
                    v-for="entry in [...facts.contractHistory].reverse()"
                    :key="entry.rowId"
                    class="flex flex-col gap-1 border-b border-default py-2 last:border-b-0"
                  >
                    <span class="text-highlighted">
                      {{ contractLabel(entry) }}<template v-if="entry.plannedEnd"> · {{ t('huvela.people.relationships_core.ends_on', { date: format.date(entry.plannedEnd) }) }}</template><template v-if="entry.weeklyHours"> · {{ t('huvela.people.relationships_core.hours_per_week', { hours: entry.weeklyHours }) }}</template>
                    </span>
                    <span class="text-sm text-muted">
                      {{ period(entry.from, entry.to) }} · {{ t(`huvela.people.relationships_core.row_kinds.${entry.kind}`) }}<template v-if="entry.reason"> · {{ entry.reason }}</template>
                    </span>
                  </li>
                </ol>
              </details>
            </template>
            <component
              :is="section.component"
              v-for="section in sections"
              :key="`${section.id}:${selected.id}:${sectionsKey}`"
              :person-id="personId"
              :relationship-id="selected.id"
            />
            <dl class="grid gap-x-6 @3xl:grid-cols-2">
              <div class="flex flex-col gap-1 border-b border-default py-3">
                <dt class="text-sm text-muted">
                  {{ t('huvela.people.relationships_core.fields.work_email') }}
                </dt>
                <dd class="break-all text-highlighted">
                  {{ selected.workEmail ?? notRecorded }}
                </dd>
              </div>
              <div class="flex flex-col gap-1 border-b border-default py-3">
                <dt class="text-sm text-muted">
                  {{ t('huvela.people.relationships_core.fields.work_phone') }}
                </dt>
                <dd class="text-highlighted">
                  {{ selected.workPhone ?? notRecorded }}
                </dd>
              </div>
            </dl>
            <section
              v-if="facts"
              class="flex flex-col gap-3"
            >
              <ImansSectionHeader
                :title="t('huvela.people.relationships_core.custom_fields')"
                :description="t('huvela.people.relationships_core.custom_fields_description')"
              />
              <CustomFieldsPanel
                entity="people.relationship"
                :record-id="selected.id"
              />
            </section>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <DraftRelationshipForm
      v-model:open="draftOpen"
      :person-id="personId"
      :today="today"
      @saved="saved"
    />
    <component
      :is="entry.component"
      v-for="entry in entries"
      :key="entry.id"
      :open="entryOpen === entry.id"
      :person-id="personId"
      :today="today"
      @update:open="setEntryOpen(entry.id, $event)"
      @saved="saved"
    />
    <RelationshipActionForm
      v-model:open="actionOpen"
      :relationship="selected"
      :action="action"
      @saved="saved"
    />
  </div>
</template>
