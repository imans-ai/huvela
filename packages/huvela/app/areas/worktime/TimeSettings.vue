<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { useStructureChoices } from '../../kernel/structure';

const { t, te } = useI18n();
const key = 'huvela.worktime.settings';
const label = (field: string) => t(`${key}.${field}`);
const items = <T extends string>(values: readonly T[]) => values.map(value => ({ value, label: label(value) }));
const confirm = useImansConfirm();
const session = useImansSession();
const severityLevels = ['blocks_closing', 'needs_treatment', 'warning', 'info'] as const;
const resultSchema = z.object({ graceHours: z.number().int().min(0).max(744), severities: z.record(z.string(), z.enum(severityLevels)) });
type ResultForm = z.infer<typeof resultSchema>;
type ResultSettings = ResultForm & { defaults: Record<string, typeof severityLevels[number]>; version: number };
const results = useHuvelaQuery<ResultSettings>('/api/huvela/ui/worktime/result-settings');
const saveResults = useHuvelaCommand<ResultForm, unknown>('PUT', '/api/huvela/ui/worktime/result-settings');
const resultOpen = ref(false);
const resultId = useId();
const resultDraft = ref<ResultSettings>();
function setSeverity(kind: string, floor: typeof severityLevels[number], value: typeof severityLevels[number] | undefined) {
  if (!resultDraft.value) return;
  if (value && value !== floor) resultDraft.value.severities[kind] = value;
  else resultDraft.value.severities = Object.fromEntries(Object.entries(resultDraft.value.severities).filter(([key]) => key !== kind));
}
const severityLabel = (value: string) => t(`huvela.worktime.results.severities.${value}`);
const findingLabel = (kind: string) => {
  const copy = `huvela.worktime.results.findings.${kind}.title`;
  return te(copy) ? t(copy) : kind.replaceAll('_', ' ');
};
async function submitResults() {
  if (!resultDraft.value || !await confirm({ title: label('resultSettings'), description: label('resultConfirm') })) return;
  const { graceHours, severities, version } = resultDraft.value;
  if (!await saveResults.run({ graceHours, severities }, { expectedVersion: version })) return;
  resultOpen.value = false;
  await results.refresh();
}
const schema = z.object({
  legalEntityId: z.uuid(), effectiveFrom: z.iso.date(), startDay: z.number().int().min(1).max(28),
  competenceRule: z.enum(['start_month', 'end_month']), reviewDays: z.number().int().min(0).max(31),
  closingDays: z.number().int().min(0).max(45), managerReviewGate: z.boolean(),
});
type Calendar = z.infer<typeof schema>;
const calendars = useHuvelaQuery<(Calendar & { id: string; establishmentId: string | null })[]>('/api/huvela/ui/worktime/calendars', { isEmpty: rows => !rows.length });
const methods = ['web', 'mobile', 'kiosk', 'import'] as const;
const locations = ['off', 'zone_only', 'coordinates'] as const;
const photos = ['off', 'kiosk'] as const;
const zoneSchema = z.object({ name: z.string().trim().min(1).max(120), workLocationId: z.uuid(), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radiusMeters: z.number().int().min(1).max(100_000) });
const punchSchema = z.object({ establishmentId: z.uuid(), methods: z.array(z.enum(methods)).min(1), location: z.enum(locations), photo: z.enum(photos), zones: z.array(zoneSchema).max(50), noticeText: z.string().max(4000), assessmentNote: z.string().max(2000), evidenceRetentionMonths: z.number().int().min(4).max(60) });
type PunchForm = z.infer<typeof punchSchema>;
type PunchRow = Omit<PunchForm, 'assessmentNote' | 'noticeText'> & { version: number; noticeText: string | null };
const punches = useHuvelaQuery<{ items: PunchRow[] }>('/api/huvela/ui/timeclock/punch-policies', { isEmpty: data => !data.items.length });
const choices = useStructureChoices();
const open = ref(false);
const formId = useId();
const state = reactive<Calendar>({ legalEntityId: '', effectiveFrom: '', startDay: 1, competenceRule: 'start_month', reviewDays: 0, closingDays: 0, managerReviewGate: false });
const command = useHuvelaCommand<Calendar, unknown>('POST', '/api/huvela/ui/worktime/calendars');
let idempotencyKey = '';
const options = computed(() => choices.data?.legalEntities.map(row => ({ label: row.name, value: row.id })) ?? []);
const establishments = computed(() => choices.data?.establishments.map(row => ({ label: row.name, value: row.id })) ?? []);
const punchOpen = ref(false);
const punchId = useId();
const target = ref('');
const punchState = reactive<PunchForm>({ establishmentId: '', methods: [], location: 'off', photo: 'off', zones: [], noticeText: '', assessmentNote: '', evidenceRetentionMonths: 12 });
let punchVersion = 0;
let punchKey = '';
const savePunch = useHuvelaCommand<PunchForm, unknown>('PUT', '/api/huvela/ui/timeclock/punch-policies');
const workLocations = computed(() => choices.data?.workLocations.filter(row => row.establishmentId === punchState.establishmentId).map(row => ({ label: row.name, value: row.id })) ?? []);
const programSchema = z.object({ legalEntityId: z.uuid(), program: z.enum(['treatment', 'recorder']), details: z.object({
  name: z.string().trim().min(1).max(150), release: z.string().trim().min(1).max(150), developerName: z.string().trim().min(1).max(150),
  developerKind: z.enum(['cpf', 'cnpj']), developerNumber: z.string().regex(/^\d{11}$|^\d{14}$/), email: z.email().max(254),
  inpiNumber: z.string().trim().max(150), buildFingerprint: z.string().trim().max(150),
}) });
type Program = z.infer<typeof programSchema>;
const programOpen = ref(false);
const programId = useId();
const blankDetails = (): Program['details'] => ({ name: '', release: '', developerName: '', developerKind: 'cnpj', developerNumber: '', email: '', inpiNumber: '', buildFingerprint: '' });
const programState = reactive<Program>({ legalEntityId: '', program: 'treatment', details: blankDetails() });
const saveProgram = useHuvelaCommand<Program, unknown>('POST', '/api/huvela/ui/timeclock/program-registrations');
const programHistory = useHuvelaQuery<{ id: string; legalEntityId: string; program: Program['program']; name: string; release: string }[]>('/api/huvela/ui/timeclock/program-registrations', { isEmpty: rows => !rows.length });
let programKey = '';

function beginProgram() {
  Object.assign(programState, { legalEntityId: options.value[0]?.value ?? '', program: 'treatment', details: blankDetails() });
  programKey = crypto.randomUUID();
  programOpen.value = true;
}

async function submitProgram() {
  if (!await confirm({ title: label('registerProgram'), description: label('confirmProgram') })) return;
  if (!await saveProgram.run(programState, { idempotencyKey: programKey })) return;
  programOpen.value = false;
  await programHistory.refresh();
}

function editPunch(id: string) {
  const row = punches.data?.items.find(item => item.establishmentId === id);
  punchVersion = row?.version ?? 0;
  punchKey = crypto.randomUUID();
  Object.assign(punchState, { establishmentId: id, methods: [...row?.methods ?? ['web', 'mobile', 'import']], location: row?.location ?? 'off', photo: row?.photo ?? 'off', zones: row?.zones.map(zone => ({ ...zone })) ?? [], noticeText: row?.noticeText ?? '', assessmentNote: '', evidenceRetentionMonths: row?.evidenceRetentionMonths ?? 12 });
  punchOpen.value = true;
}

async function submitPunch() {
  if (!await confirm({ title: label('editPunch'), description: label('confirmPunch') })) return;
  if (!await savePunch.run(punchState, { expectedVersion: punchVersion, idempotencyKey: punchKey })) return;
  punchOpen.value = false;
  await punches.refresh();
}

function begin() {
  state.legalEntityId = options.value[0]?.value ?? '';
  state.effectiveFrom = '';
  idempotencyKey = crypto.randomUUID();
  open.value = true;
}

async function submit() {
  if (!await confirm({ title: label('add'), description: t(`${key}.confirmCalendar`, { date: state.effectiveFrom }) })) return;
  if (!await command.run(state, { idempotencyKey })) return;
  open.value = false;
  await calendars.refresh();
}
</script>

<template>
  <section class="mb-6">
    <ImansSectionHeader :title="t(`${key}.calendars`)">
      <template #actions>
        <UButton
          size="sm"
          :label="t(`${key}.add`)"
          :disabled="!options.length"
          @click="begin"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="calendars"
      :empty="{ icon: 'i-lucide-calendar', title: t(`${key}.empty`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="py-3"
          >
            <p class="font-medium">
              {{ choices.data?.establishments.find(place => place.id === row.establishmentId)?.name ?? options.find(option => option.value === row.legalEntityId)?.label }}
            </p>
            <p class="text-sm text-muted">
              {{ t(`${key}.calendarSummary`, { from: row.effectiveFrom, start: row.startDay, review: row.reviewDays, close: row.closingDays }) }}
            </p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
  <section class="mb-6">
    <ImansSectionHeader :title="label('resultSettings')" />
    <HuvelaRegion :query="results">
      <template #default="{ data }">
        <p class="text-sm text-muted">
          {{ t(`${key}.resultSummary`, { hours: data.graceHours, count: Object.keys(data.severities).length }) }}
        </p>
        <UButton
          size="sm"
          variant="outline"
          :label="label('resultEdit')"
          @click="resultDraft = { ...data, severities: { ...data.severities } }; resultOpen = true"
        />
      </template>
    </HuvelaRegion>
  </section>
  <ImansFormSlideover
    v-model:open="resultOpen"
    :title="label('resultSettings')"
    :form-id="resultId"
    :loading="saveResults.pending"
  >
    <UForm
      v-if="resultDraft"
      :id="resultId"
      :schema="resultSchema"
      :state="resultDraft"
      class="space-y-4"
      @submit="submitResults"
    >
      <UFormField
        name="graceHours"
        :label="label('graceHours')"
        :description="label('graceHelp')"
        required
      >
        <UInputNumber
          v-model="resultDraft.graceHours"
          :min="0"
          :max="744"
        />
      </UFormField>
      <fieldset class="space-y-2">
        <legend>{{ label('findingSeverity') }}</legend>
        <p class="text-sm text-muted">
          {{ label('severityHelp') }}
        </p>
        <UFormField
          v-for="(floor, kind) in resultDraft.defaults"
          :key="kind"
          :name="`severities.${kind}`"
          :label="findingLabel(kind)"
        >
          <USelect
            :model-value="resultDraft.severities[kind] ?? floor"
            :disabled="floor === 'blocks_closing'"
            :items="severityLevels.slice(0, severityLevels.indexOf(floor) + 1).map(value => ({ value, label: severityLabel(value) }))"
            @update:model-value="value => setSeverity(kind, floor, value)"
          />
        </UFormField>
      </fieldset>
      <ImansFormError :message="saveResults.message" />
    </UForm>
  </ImansFormSlideover>
  <section v-if="session.can('huvela.timeclock.manage')">
    <ImansSectionHeader :title="t(`${key}.punchPolicies`)" />
    <div
      v-if="punches.data"
      class="mb-3 flex flex-wrap items-end gap-2"
    >
      <UFormField :label="label('establishment')">
        <USelect
          v-model="target"
          :items="establishments"
        />
      </UFormField>
      <UButton
        size="sm"
        :label="label('editPunch')"
        :disabled="!target"
        @click="editPunch(target)"
      />
    </div>
    <HuvelaRegion
      :query="punches"
      :empty="{ icon: 'i-lucide-clock', title: t(`${key}.noPunches`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data.items"
            :key="row.establishmentId"
            class="py-3"
          >
            <p class="font-medium">
              {{ choices.data?.establishments.find(place => place.id === row.establishmentId)?.name }}
            </p>
            <p class="text-sm text-muted">
              {{ t(`${key}.punchSummary`, { version: row.version, zones: row.zones.length }) }}
            </p>
            <UButton
              size="sm"
              variant="outline"
              :label="label('editPunch')"
              @click="editPunch(row.establishmentId)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
  <section class="mt-6 flex flex-wrap gap-2">
    <UButton
      v-if="session.can('huvela.catalog.view')"
      size="sm"
      variant="outline"
      to="/huvela/settings/catalogs/worktime.justification_reason"
      :label="label('reasonCatalog')"
    />
    <UButton
      v-if="session.can('huvela.approvals.manage')"
      size="sm"
      variant="outline"
      to="/huvela/settings/approvals"
      :label="label('approvalRoutes')"
    />
  </section>
  <section
    v-if="session.can('huvela.timeclock.register')"
    class="mt-6"
  >
    <ImansSectionHeader :title="label('programs')">
      <template #actions>
        <UButton
          size="sm"
          :label="label('registerProgram')"
          :disabled="!options.length"
          @click="beginProgram"
        />
      </template>
    </ImansSectionHeader>
    <p class="text-sm text-muted">
      {{ label('confirmProgram') }}
    </p>
    <HuvelaRegion
      :query="programHistory"
      :empty="{ icon: 'i-lucide-file-text', title: label('noPrograms') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="py-2"
          >
            <p class="font-medium">
              {{ row.name }} · {{ row.release }}
            </p>
            <p class="text-sm text-muted">
              {{ label(row.program) }} · {{ options.find(item => item.value === row.legalEntityId)?.label }}
            </p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.add`)"
    :form-id="formId"
    :loading="command.pending"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="space-y-4"
      @submit="submit"
    >
      <UFormField
        name="legalEntityId"
        :label="t(`${key}.entity`)"
        required
      >
        <USelect
          v-model="state.legalEntityId"
          :items="options"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="effectiveFrom"
        :label="t(`${key}.effective`)"
        required
      >
        <UInput
          v-model="state.effectiveFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="startDay"
        :label="t(`${key}.startDay`)"
        required
      >
        <UInputNumber
          v-model="state.startDay"
          :min="1"
          :max="28"
        />
      </UFormField>
      <UFormField
        name="competenceRule"
        :label="t(`${key}.competence`)"
        required
      >
        <USelect
          v-model="state.competenceRule"
          :items="[{ value: 'start_month', label: t(`${key}.startMonth`) }, { value: 'end_month', label: t(`${key}.endMonth`) }]"
        />
      </UFormField>
      <UFormField
        name="reviewDays"
        :label="t(`${key}.reviewDays`)"
        required
      >
        <UInputNumber
          v-model="state.reviewDays"
          :min="0"
          :max="31"
        />
      </UFormField>
      <UFormField
        name="closingDays"
        :label="t(`${key}.closingDays`)"
        required
      >
        <UInputNumber
          v-model="state.closingDays"
          :min="0"
          :max="45"
        />
      </UFormField>
      <USwitch
        v-model="state.managerReviewGate"
        :label="t(`${key}.managerGate`)"
      />
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
  <ImansFormSlideover
    v-model:open="punchOpen"
    :title="label('editPunch')"
    :form-id="punchId"
    :loading="savePunch.pending"
  >
    <UForm
      :id="punchId"
      :schema="punchSchema"
      :state="punchState"
      class="space-y-4"
      @submit="submitPunch"
    >
      <p class="font-medium">
        {{ establishments.find(row => row.value === punchState.establishmentId)?.label }}
      </p>
      <UFormField
        name="methods"
        :label="label('methods')"
        required
      >
        <UCheckboxGroup
          v-model="punchState.methods"
          :items="items(methods)"
        />
      </UFormField>
      <UFormField
        name="location"
        :label="label('location')"
      >
        <USelect
          v-model="punchState.location"
          :items="items(locations)"
        />
      </UFormField>
      <UFormField
        name="photo"
        :label="label('photo')"
      >
        <USelect
          v-model="punchState.photo"
          :items="items(photos)"
        />
      </UFormField>
      <UFormField
        name="noticeText"
        :label="label('noticeText')"
      >
        <UTextarea
          v-model="punchState.noticeText"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="punchState.location === 'coordinates' || punchState.photo === 'kiosk'"
        name="assessmentNote"
        :label="label('assessmentNote')"
        required
      >
        <UTextarea
          v-model="punchState.assessmentNote"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="evidenceRetentionMonths"
        :label="label('evidenceRetentionMonths')"
      >
        <UInputNumber
          v-model="punchState.evidenceRetentionMonths"
          :min="4"
          :max="60"
        />
      </UFormField>
      <fieldset class="space-y-3">
        <legend class="font-medium">
          {{ label('zones') }}
        </legend>
        <div
          v-for="(zone, index) in punchState.zones"
          :key="index"
          class="space-y-2 border-t border-default py-2"
        >
          <UFormField
            :name="`zones.${index}.name`"
            :label="label('zoneName')"
            required
          >
            <UInput
              v-model="zone.name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`zones.${index}.workLocationId`"
            :label="label('workLocation')"
            required
          >
            <USelect
              v-model="zone.workLocationId"
              :items="workLocations"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`zones.${index}.latitude`"
            :label="label('latitude')"
          >
            <UInputNumber
              v-model="zone.latitude"
              :min="-90"
              :max="90"
              :step="0.000001"
            />
          </UFormField>
          <UFormField
            :name="`zones.${index}.longitude`"
            :label="label('longitude')"
          >
            <UInputNumber
              v-model="zone.longitude"
              :min="-180"
              :max="180"
              :step="0.000001"
            />
          </UFormField>
          <UFormField
            :name="`zones.${index}.radiusMeters`"
            :label="label('radius')"
          >
            <UInputNumber
              v-model="zone.radiusMeters"
              :min="1"
              :max="100000"
            />
          </UFormField>
          <UButton
            size="sm"
            variant="ghost"
            :label="label('removeZone')"
            @click="punchState.zones.splice(index, 1)"
          />
        </div>
        <UButton
          size="sm"
          variant="outline"
          :label="label('addZone')"
          :disabled="!workLocations.length || punchState.zones.length >= 50"
          @click="punchState.zones.push({ name: '', workLocationId: workLocations[0]?.value ?? '', latitude: 0, longitude: 0, radiusMeters: 100 })"
        />
      </fieldset>
      <ImansFormError :message="savePunch.message" />
    </UForm>
  </ImansFormSlideover>
  <ImansFormSlideover
    v-model:open="programOpen"
    :title="label('registerProgram')"
    :form-id="programId"
    :loading="saveProgram.pending"
  >
    <UForm
      :id="programId"
      :schema="programSchema"
      :state="programState"
      class="space-y-4"
      @submit="submitProgram"
    >
      <UFormField
        name="legalEntityId"
        :label="label('entity')"
        required
      >
        <USelect
          v-model="programState.legalEntityId"
          :items="options"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="program"
        :label="label('programKind')"
      >
        <USelect
          v-model="programState.program"
          :items="items(['treatment', 'recorder'])"
        />
      </UFormField>
      <UFormField
        v-for="field in (['name', 'release', 'developerName'] as const)"
        :key="field"
        :name="`details.${field}`"
        :label="label(`program_${field}`)"
        required
      >
        <UInput
          v-model="programState.details[field]"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="details.developerKind"
        :label="label('developerKind')"
      >
        <USelect
          v-model="programState.details.developerKind"
          :items="items(['cpf', 'cnpj'])"
        />
      </UFormField>
      <UFormField
        name="details.developerNumber"
        :label="label('developerNumber')"
        required
      >
        <UInput
          v-model="programState.details.developerNumber"
          inputmode="numeric"
        />
      </UFormField>
      <UFormField
        name="details.email"
        :label="label('developerEmail')"
        required
      >
        <UInput
          v-model="programState.details.email"
          type="email"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="details.inpiNumber"
        :label="label('inpiNumber')"
      >
        <UInput v-model="programState.details.inpiNumber" />
      </UFormField>
      <UFormField
        name="details.buildFingerprint"
        :label="label('buildFingerprint')"
      >
        <UInput
          v-model="programState.details.buildFingerprint"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="saveProgram.message" />
    </UForm>
  </ImansFormSlideover>
</template>
