<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import { PersonPicker } from '../../../../areas/people';
import { InvestigationForm } from '../../../../areas/safety';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.occurrences', to: '/huvela/safety/occurrences' }, { labelKey: 'huvela.safety.breadcrumbs.occurrence' }],
  permission: 'huvela.safety.occurrences_manage',
});

const { t } = useI18n();
const route = useRoute();
const key = 'huvela.safetyOccurrences';
const id = computed(() => String(route.params.id));
interface OccurrenceDetail {
  id: string;
  version: number;
  account: string;
  state: string;
  kind: string | null;
  investigationNeed: string | null;
  reporter?: { onBehalfOf: string | null };
  investigation?: { version: number; closedAt: string | null; conclusion: string | null; waiver: string | null; method: string | null; timeline: { on: string; fact: string }[] | null; measures: string | null };
  causes?: { level: string; barrier: string; factor: string; text: string }[];
}
const row = useHuvelaQuery<OccurrenceDetail[], OccurrenceDetail | null>('/api/huvela/ui/safety/occurrences', { query: () => ({ id: id.value }), select: rows => rows[0] ?? null, isEmpty: value => value === null });
const classifications = ['accident', 'commuting_accident', 'near_miss', 'unsafe_condition', 'property_damage', 'work_refusal'];
const kind = ref<string>();
const severity = ref<string>();
const reason = ref('');
const consequence = ref('none');
const consequences = ['none', 'first_aid', 'medical_treatment', 'restricted_work', 'lost_time', 'permanent', 'fatal'];
const codeFields = ['accidentType', 'generatingSituation', 'causingAgent', 'placeType'];
const codes = reactive<Record<string, string>>({});
const injured = ref([{ personId: null as string | null, relationshipId: null as string | null, bodyPart: '', side: '', nature: '' }]);
const duplicateOf = ref('');
const triage = useHuvelaCommand<Record<string, unknown>, unknown>('POST', '/api/huvela/ui/safety/occurrence-triage');
const dismiss = useHuvelaCommand<{ id: string; reason: string }, unknown>('POST', '/api/huvela/ui/safety/occurrence-dismiss');
const refer = useHuvelaCommand<{ id: string }, unknown>('POST', '/api/huvela/ui/safety/occurrence-refer');
const close = useHuvelaCommand<{ id: string }, unknown>('POST', '/api/huvela/ui/safety/occurrence-close');
const duplicate = useHuvelaCommand<{ id: string; duplicateOf: string }, unknown>('POST', '/api/huvela/ui/safety/occurrence-duplicate');
const showCodes = computed(() => ['accident', 'commuting_accident'].includes(kind.value ?? ''));
const incompleteCoding = computed(() => injured.value.some(({ bodyPart, side, nature }) => Boolean(bodyPart.trim() || side.trim() || nature.trim()) && !(bodyPart.trim() && nature.trim())));

async function classify(value: OccurrenceDetail) {
  const disease = value.kind === 'occupational_disease';
  const selectedKind = disease ? value.kind : kind.value;
  if (!selectedKind || !severity.value || (consequence.value === 'none' && disease)) return;
  const parties = consequence.value === 'none'
    ? []
    : injured.value.map((party, index) => ({
        relationshipId: party.relationshipId ?? (index === 0 ? value.reporter?.onBehalfOf : null), role: 'worker', injured: true,
        ...(party.bodyPart.trim() && party.nature.trim() ? { injury: { bodyPart: party.bodyPart.trim(), side: party.side.trim() || undefined, nature: party.nature.trim() } } : {}),
      }));
  if (!disease && (parties.some(party => !party.relationshipId) || (consequence.value !== 'none' && incompleteCoding.value))) return;
  const coding = Object.fromEntries(Object.entries(codes).flatMap(([field, code]) => code.trim() ? [[field, code.trim()]] : []));
  if (await triage.run({ id: value.id, kind: selectedKind, consequence: consequence.value, potentialSeverity: severity.value,
    ...(disease ? {} : { parties }), ...(showCodes.value ? { codes: coding } : {}),
  }, { expectedVersion: value.version })) await row.refresh();
}

async function dismissReport(value: OccurrenceDetail) {
  if (await dismiss.run({ id: value.id, reason: reason.value }, { expectedVersion: value.version })) await row.refresh();
}

async function seal(value: OccurrenceDetail) {
  if (await refer.run({ id: value.id }, { expectedVersion: value.version })) await navigateTo('/huvela/safety/occurrences');
}

async function finish(value: OccurrenceDetail) {
  if (await close.run({ id: value.id }, { expectedVersion: value.version })) await row.refresh();
}

async function linkDuplicate(value: OccurrenceDetail) {
  if (await duplicate.run({ id: value.id, duplicateOf: duplicateOf.value.trim() }, { expectedVersion: value.version })) await row.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-safety-occurrences-id"
    width="full"
  >
    <HuvelaRegion :query="row">
      <template #default="{ data }">
        <div
          v-if="data"
          class="grid gap-4"
        >
          <p>{{ t(`${key}.states.${data.state}`) }}</p>
          <p>{{ data.account }}</p>
          <p v-if="data.investigationNeed">
            {{ t(`${key}.investigationNeeds.${data.investigationNeed}`) }}
          </p>
          <InvestigationForm
            v-if="data.state === 'triaged' || data.investigation?.closedAt"
            :id="data.id"
            :investigation="data.investigation"
            :recorded-causes="data.causes"
            @saved="row.refresh()"
          />
          <UButton
            v-if="data.state === 'triaged' && data.investigation?.closedAt"
            :label="t(`${key}.close`)"
            :loading="close.pending"
            @click="finish(data)"
          />
          <p
            v-if="close.message"
            role="alert"
          >
            {{ close.message }}
          </p>
          <template v-if="data.state === 'reported'">
            <UFormField
              v-if="data.kind !== 'occupational_disease'"
              :label="t(`${key}.classification`)"
            >
              <USelect
                v-model="kind"
                :items="classifications.map(value => ({ value, label: t(`${key}.kinds.${value}`) }))"
              />
            </UFormField>
            <UFormField :label="t(`${key}.consequence`)">
              <USelect
                v-model="consequence"
                :items="consequences.filter(value => data.kind !== 'occupational_disease' || value !== 'none').map(value => ({ value, label: t(`${key}.consequences.${value}`) }))"
              />
            </UFormField>
            <template v-if="showCodes">
              <UFormField
                v-for="field in codeFields"
                :key="field"
                :label="t(`${key}.codes.${field}`)"
              >
                <UInput
                  v-model="codes[field]"
                  class="w-full"
                />
              </UFormField>
            </template>
            <div
              v-if="consequence !== 'none' && data.kind !== 'occupational_disease'"
              class="grid gap-4"
            >
              <div
                v-for="(party, index) in injured"
                :key="index"
                class="grid gap-2"
              >
                <PersonPicker
                  v-model="party.personId"
                  :label="t(`${key}.injuredWorker`)"
                  @select="party.relationshipId = $event?.relationshipId ?? null"
                />
                <p v-if="index === 0 && data.reporter?.onBehalfOf && !party.relationshipId">
                  {{ t(`${key}.onBehalfDefault`) }}
                </p>
                <UFormField :label="t(`${key}.codes.bodyPart`)">
                  <UInput
                    v-model="party.bodyPart"
                    class="w-full"
                  />
                </UFormField>
                <UFormField :label="t(`${key}.codes.side`)">
                  <UInput
                    v-model="party.side"
                    class="w-full"
                  />
                </UFormField>
                <UFormField :label="t(`${key}.codes.nature`)">
                  <UInput
                    v-model="party.nature"
                    class="w-full"
                  />
                </UFormField>
                <UButton
                  v-if="injured.length > 1"
                  variant="ghost"
                  :label="t(`${key}.remove`)"
                  @click="injured.splice(index, 1)"
                />
              </div>
              <UButton
                variant="outline"
                :label="t(`${key}.addInjuredWorker`)"
                @click="injured.push({ personId: null, relationshipId: null, bodyPart: '', side: '', nature: '' })"
              />
            </div>
            <UFormField :label="t(`${key}.severity`)">
              <USelect
                v-model="severity"
                :items="['low', 'medium', 'high'].map(value => ({ value, label: t(`${key}.severities.${value}`) }))"
              />
            </UFormField>
            <UButton
              :label="t(`${key}.classify`)"
              :disabled="(!kind && data.kind !== 'occupational_disease') || !severity || (data.kind === 'occupational_disease' ? consequence === 'none' : consequence !== 'none' && (incompleteCoding || injured.some((party, index) => !party.relationshipId && !(index === 0 && data.reporter?.onBehalfOf))))"
              :loading="triage.pending"
              @click="classify(data)"
            />
            <UFormField :label="t(`${key}.dismissReason`)">
              <UInput v-model="reason" />
            </UFormField>
            <UButton
              :label="t(`${key}.dismiss`)"
              variant="outline"
              :disabled="!reason.trim()"
              :loading="dismiss.pending"
              @click="dismissReport(data)"
            />
            <UButton
              :label="t(`${key}.refer`)"
              variant="outline"
              :loading="refer.pending"
              @click="seal(data)"
            />
            <UFormField
              v-if="data.kind !== 'occupational_disease'"
              :label="t(`${key}.duplicateOf`)"
            >
              <UInput v-model="duplicateOf" />
            </UFormField>
            <UButton
              v-if="data.kind !== 'occupational_disease'"
              variant="outline"
              :disabled="!duplicateOf.trim()"
              :label="t(`${key}.markDuplicate`)"
              :loading="duplicate.pending"
              @click="linkDuplicate(data)"
            />
            <p
              v-if="triage.message || dismiss.message || refer.message || duplicate.message"
              role="alert"
            >
              {{ triage.message || dismiss.message || refer.message || duplicate.message }}
            </p>
          </template>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
