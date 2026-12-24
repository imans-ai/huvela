<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery, watchScreenData } from '../../kernel/screens';
import { useStructureChoices } from '../../kernel/structure';
import { useCriterionOptions } from '../../kernel/audience';
import { type BlackoutView, BlackoutForm, useBlackoutPeriods } from './programming';
import { type AbsenceTypeAttributes, type AbsenceTypeView, typeName, useAbsenceTypes } from './types';
import VacationAlertSettings from './VacationAlertSettings.vue';

interface Policy {
  id: string;
  name: string;
  absenceTypeCode: string;
  rules: Rules | null;
  audience: Audience | null;
  validFrom: string | null;
  version: number;
  state: 'draft' | 'active' | 'retired';
}
const methods = ['front_loaded', 'periodic', 'per_hours_worked', 'manual'] as const;
const relationshipKinds = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
const audienceSchema = z.object({ legalEntityIds: z.array(z.uuid()).max(100), establishmentIds: z.array(z.uuid()).max(500), unitIds: z.array(z.uuid()).max(500), relationshipKinds: z.array(z.enum(relationshipKinds)), workerCategories: z.array(z.string().trim().min(1).max(40)).max(100) });
type Audience = z.infer<typeof audienceSchema>;
const scopedFields = [['legalEntityIds', 'legal_entity'], ['establishmentIds', 'establishment'], ['unitIds', 'unit']] as const;
const categories = ['vacation', 'sickness', 'work_accident', 'parental', 'bereavement', 'family_care', 'civic_duty', 'study', 'unpaid', 'unjustified', 'disciplinary_suspension', 'contract_suspension', 'compensatory', 'other'] as const;
const decimal = z.string().regex(/^\d{1,9}(?:\.\d{1,4})?$/);
const rulesSchema = z.object({
  method: z.enum(methods), unit: z.enum(['calendar_days', 'working_days', 'hours']), quantity: decimal.nullable(), ratePerHour: decimal.nullable(),
  frequency: z.enum(['monthly', 'quarterly']).nullable(), rounding: z.object({ mode: z.enum(['nearest', 'up', 'down']), step: decimal }),
  cycle: z.object({ anchor: z.enum(['calendar_date', 'hire_anniversary']), month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(28) }),
  prorate: z.boolean(), seniorityTiers: z.array(z.object({ afterYears: z.number().int().min(1).max(60), extra: decimal })).max(20),
  carryOver: z.object({ cap: decimal.nullable(), expiresAfterMonths: z.number().int().min(1).max(60).nullable() }).nullable(),
  negativeLimit: decimal, waitingDays: z.number().int().min(0).max(730), pausingCategories: z.array(z.enum(categories)).max(20),
});
type Rules = z.infer<typeof rulesSchema>;
interface Simulation {
  total: number;
  asOf: string;
  people: { planned: string; cycleTotal: string; unknownHours: number }[];
}

const { t, locale } = useI18n();
const key = 'huvela.time_off.settings';
const label = (field: string) => t(`${key}.${field}`);
const items = <T extends string>(values: readonly T[]) => values.map(value => ({ value, label: label(value) }));
const confirm = useImansConfirm();
const session = useImansSession();
const policies = useHuvelaQuery<Policy[]>('/api/huvela/ui/time-off/policies', { isEmpty: rows => !rows.length });
const choices = useStructureChoices();
const entityId = ref('');
watchScreenData(() => choices.data?.legalEntities[0]?.id, (first) => {
  if (first && !entityId.value) entityId.value = first;
});
const types = useAbsenceTypes(entityId, null, true);
const criterionOptions = useCriterionOptions();
const blackouts = useBlackoutPeriods({ includeEnded: true });
const editing = shallowRef<BlackoutView | null>(null);
const open = ref(false);
const simulator = useHuvelaCommand<Pick<Policy, 'absenceTypeCode' | 'validFrom' | 'rules' | 'audience'>, Simulation>('POST', '/api/huvela/ui/time-off/policies/simulate');
const result = shallowRef<Simulation | null>(null);
const simulationName = ref('');
const typeOpen = ref(false);
const typeFormId = useId();
const chosenType = shallowRef<AbsenceTypeView>();
const typeScope = ref('');
const newAttributes = (): { -readonly [K in keyof AbsenceTypeAttributes]: AbsenceTypeAttributes[K] } => ({
  category: 'other', unit: 'calendar_days', requestMode: 'hr_only', evidence: 'none', evidenceDocumentType: null, evidenceDeliveryDays: null,
  partialDays: false, openEnd: false, managerVisibility: 'dates_only', protected: false,
});
const typeState = reactive({ code: '', name: '', from: '', active: true, attributes: newAttributes(), effects: null as AbsenceTypeView['effects'] });
const typeSchema = computed(() => z.object({
  code: chosenType.value ? z.string() : z.string().trim().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  name: chosenType.value ? z.string() : z.string().trim().min(1).max(200),
  from: z.iso.date(), attributes: z.object({ evidenceDocumentType: z.string().max(64).nullable(), evidenceDeliveryDays: z.number().int().min(0).max(365).nullable() }),
}));
const saveType = useHuvelaCommand<unknown, unknown>('POST', '/api/huvela/ui/time-off/types');
const policyOpen = ref(false);
const policyFormId = useId();
const chosenPolicy = shallowRef<Policy>();
const policyState = reactive({ name: '', validFrom: '', state: 'draft' as Policy['state'], rules: null as Rules | null, audience: null as Audience | null, note: '' });
const policySchema = z.object({ name: z.string().trim().min(1).max(200), validFrom: z.iso.date(), state: z.enum(['draft', 'active', 'retired']), rules: rulesSchema, audience: audienceSchema, note: z.string().trim().max(1000) });
const savePolicy = useHuvelaCommand<unknown, unknown>('POST', '/api/huvela/ui/time-off/policies');
const reachSchema = z.object({ workerDays: z.number().int().min(0).max(365), managerDays: z.number().int().min(0).max(365) });
type Reach = z.infer<typeof reachSchema>;
const reach = useHuvelaQuery<Reach & { version: number }>('/api/huvela/ui/time-off/reach-settings');
const saveReach = useHuvelaCommand<Reach, unknown>('PUT', '/api/huvela/ui/time-off/reach-settings');
const reachOpen = ref(false);
const reachFormId = useId();
const reachDraft = ref<Reach & { version: number }>({ workerDays: 30, managerDays: 3, version: 0 });
async function submitReach() {
  const { version, ...input } = reachDraft.value;
  if (!await saveReach.run(input, { expectedVersion: version })) return;
  reachOpen.value = false;
  await reach.refresh();
}
let requestKey = '';

function editType(row: AbsenceTypeView | undefined, legalEntityId: string) {
  chosenType.value = row;
  typeScope.value = legalEntityId;
  Object.assign(typeState, { code: row?.code ?? '', name: '', from: '', active: row?.active ?? true,
    attributes: row ? { ...row.attributes } : newAttributes(),
    effects: row ? row.effects && { ...row.effects } : { pay: 'paid', paidFraction: null, countsAsService: true },
  });
  requestKey = crypto.randomUUID();
  typeOpen.value = true;
}

async function submitType() {
  const row = chosenType.value;
  if (!await confirm({ title: label(row ? 'editType' : 'createType'), description: t(`${key}.confirmDate`, { date: typeState.from }) })) return;
  const { attributes, effects, name, ...fields } = typeState;
  if (!await saveType.run({ ...fields, legalEntityId: typeScope.value, ...(row ? {} : { labels: { [locale.value]: name.trim() } }),
    attributes: { ...attributes, evidenceDocumentType: attributes.evidence === 'none' ? null : attributes.evidenceDocumentType || null,
      evidenceDeliveryDays: attributes.evidence === 'none' ? null : attributes.evidenceDeliveryDays },
    effects: effects && { ...effects, paidFraction: effects.pay === 'fraction' ? effects.paidFraction : null },
  }, { ...(row ? { expectedVersion: row.version } : {}), idempotencyKey: requestKey })) return;
  typeOpen.value = false;
  await types.refresh();
}

function editPolicy(row: Policy) {
  chosenPolicy.value = row;
  Object.assign(policyState, { name: row.name, validFrom: '', state: row.state, rules: row.rules ? JSON.parse(JSON.stringify(row.rules)) : null, audience: row.audience ? JSON.parse(JSON.stringify(row.audience)) : null, note: '' });
  result.value = null;
  requestKey = crypto.randomUUID();
  policyOpen.value = true;
}

function proposedPolicy() {
  const row = chosenPolicy.value;
  const rules = policyState.rules;
  if (!rules || !row || !policyState.audience) return;
  return { absenceTypeCode: row.absenceTypeCode, validFrom: policyState.validFrom, rules: { ...rules,
    quantity: rules.method === 'front_loaded' || rules.method === 'periodic' ? rules.quantity : null,
    frequency: rules.method === 'periodic' ? rules.frequency : null,
    ratePerHour: rules.method === 'per_hours_worked' ? rules.ratePerHour : null,
  }, audience: policyState.audience };
}

async function submitPolicy() {
  const row = chosenPolicy.value;
  const input = proposedPolicy();
  if (!row || !input || !await confirm({ title: label('editPolicy'), description: t(`${key}.confirmDate`, { date: input.validFrom }) })) return;
  if (!await savePolicy.run({ ...input, id: row.id, name: policyState.name, state: policyState.state, note: policyState.note }, { expectedVersion: row.version, idempotencyKey: requestKey })) return;
  policyOpen.value = false;
  await policies.refresh();
}

async function simulateDraft() {
  const input = proposedPolicy();
  if (!input || !policySchema.safeParse(policyState).success) return;
  simulationName.value = policyState.name;
  result.value = null;
  result.value = (await simulator.run(input)) ?? null;
}

function editBlackout(row: BlackoutView | null = null) {
  editing.value = row;
  open.value = true;
}

async function simulate(row: Policy) {
  if (!row.rules || !row.audience || !row.validFrom) return;
  result.value = null;
  simulationName.value = row.name;
  result.value = (await simulator.run({ rules: row.rules, audience: row.audience, validFrom: row.validFrom, absenceTypeCode: row.absenceTypeCode })) ?? null;
}
</script>

<template>
  <section class="mb-6">
    <ImansSectionHeader :title="t(`${key}.types`)" />
    <HuvelaRegion :query="choices">
      <template #default="{ data }">
        <UFormField :label="t(`${key}.entity`)">
          <USelect
            :model-value="entityId || undefined"
            :items="data.legalEntities.map(entity => ({ label: entity.name, value: entity.id }))"
            @update:model-value="entityId = $event ?? ''"
          />
        </UFormField>
        <UButton
          v-if="entityId"
          class="my-2"
          size="sm"
          :label="label('createType')"
          @click="editType(undefined, entityId)"
        />
        <HuvelaRegion :query="types">
          <template #default="{ data: catalogue }">
            <ul class="divide-y divide-default">
              <li
                v-for="row in catalogue.types"
                :key="row.code"
                class="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>{{ typeName(row, locale, t) }}</span>
                <UBadge
                  variant="subtle"
                  color="neutral"
                >
                  {{ label(row.active ? row.attributes.managerVisibility : 'inactiveType') }}
                </UBadge>
                <UButton
                  size="sm"
                  variant="outline"
                  :label="label('editType')"
                  @click="editType(row, catalogue.legalEntityId)"
                />
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </template>
    </HuvelaRegion>
  </section>
  <section class="mb-6">
    <ImansSectionHeader :title="t(`${key}.policies`)" />
    <HuvelaRegion
      :query="policies"
      :empty="{ icon: 'i-lucide-calendar-cog', title: t(`${key}.noPolicies`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span>{{ row.name }}</span>
            <UButton
              size="sm"
              variant="outline"
              :label="t(`${key}.simulate`)"
              :disabled="simulator.pending || !row.rules || !row.validFrom"
              @click="simulate(row)"
            />
            <UButton
              v-if="row.rules && row.audience"
              size="sm"
              variant="outline"
              :label="label('editPolicy')"
              @click="editPolicy(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormError :message="simulator.message" />
    <UCard
      v-if="result"
      class="mt-3"
      aria-live="polite"
    >
      <p class="font-medium">
        {{ simulationName }}
      </p>
      <p>{{ t(`${key}.result`, { count: result.total, date: result.asOf }) }}</p>
      <ul
        v-if="result.people.length"
        class="mt-2 text-sm"
      >
        <li
          v-for="(person, index) in result.people"
          :key="index"
        >
          {{ t(`${key}.projection`, { planned: person.planned, total: person.cycleTotal, unknown: person.unknownHours }) }}
        </li>
      </ul>
    </UCard>
  </section>
  <VacationAlertSettings v-if="session.can('huvela.policies.view')" />
  <section class="mb-6">
    <ImansSectionHeader :title="label('reachTitle')" />
    <HuvelaRegion :query="reach">
      <template #default="{ data }">
        <p class="text-sm text-muted">
          {{ t(`${key}.reachSummary`, data) }}
        </p>
        <UButton
          size="sm"
          variant="outline"
          :label="label('edit')"
          @click="reachDraft = { ...data }; reachOpen = true"
        />
      </template>
    </HuvelaRegion>
  </section>
  <ImansFormSlideover
    v-model:open="reachOpen"
    :title="label('reachTitle')"
    :form-id="reachFormId"
    :loading="saveReach.pending"
  >
    <UForm
      :id="reachFormId"
      :schema="reachSchema"
      :state="reachDraft"
      class="space-y-4"
      @submit="submitReach"
    >
      <UFormField
        name="workerDays"
        :label="label('workerDays')"
      >
        <UInputNumber
          v-model="reachDraft.workerDays"
          :min="0"
          :max="365"
        />
      </UFormField>
      <UFormField
        name="managerDays"
        :label="label('managerDays')"
      >
        <UInputNumber
          v-model="reachDraft.managerDays"
          :min="0"
          :max="365"
        />
      </UFormField>
      <p class="text-sm text-muted">
        {{ label('reachHelp') }}
      </p>
      <ImansFormError :message="saveReach.message" />
    </UForm>
  </ImansFormSlideover>
  <section>
    <ImansSectionHeader :title="t(`${key}.blackouts`)">
      <template #actions>
        <UButton
          size="sm"
          :label="t(`${key}.addBlackout`)"
          @click="editBlackout()"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="blackouts"
      :empty="{ icon: 'i-lucide-calendar-off', title: t(`${key}.noBlackouts`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data.items"
            :key="row.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <div>
              <p class="font-medium">
                {{ row.name }}
              </p>
              <p class="text-sm text-muted">
                {{ row.scopeName }} · {{ row.startsOn }} – {{ row.endsOn }}
              </p>
            </div>
            <UButton
              v-if="row.active"
              size="sm"
              variant="outline"
              :label="t(`${key}.edit`)"
              @click="editBlackout(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
  <BlackoutForm
    v-model:open="open"
    :blackout="editing"
    @saved="blackouts.refresh()"
  />
  <ImansFormSlideover
    v-model:open="typeOpen"
    :title="label(chosenType ? 'editType' : 'createType')"
    :form-id="typeFormId"
    :loading="saveType.pending"
  >
    <UForm
      :id="typeFormId"
      :schema="typeSchema"
      :state="typeState"
      class="space-y-4"
      @submit="submitType"
    >
      <p
        v-if="chosenType"
        class="font-medium"
      >
        {{ typeName(chosenType, locale, t) }}
      </p>
      <template v-else>
        <UFormField
          name="name"
          :label="label('typeName')"
          required
        >
          <UInput
            v-model="typeState.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="code"
          :label="label('typeCode')"
          required
        >
          <UInput
            v-model="typeState.code"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        name="from"
        :label="label('effectiveFrom')"
        required
      >
        <UInput
          v-model="typeState.from"
          type="date"
        />
      </UFormField>
      <UFormField
        name="attributes.managerVisibility"
        :label="label('managerVisibility')"
      >
        <USelect
          v-model="typeState.attributes.managerVisibility"
          :items="items(['dates_only', 'category'] as const)"
        />
      </UFormField>
      <template v-if="chosenType?.source !== 'pack'">
        <UFormField :label="label('absenceCategory')">
          <USelect
            v-model="typeState.attributes.category"
            :items="items(categories)"
          />
        </UFormField>
        <UFormField :label="label('absenceUnit')">
          <USelect
            v-model="typeState.attributes.unit"
            :items="items(['calendar_days', 'working_days', 'hours'] as const)"
          />
        </UFormField>
        <UFormField :label="label('requestMode')">
          <USelect
            v-model="typeState.attributes.requestMode"
            :items="items(['approval', 'notification', 'hr_only', 'none'] as const)"
          />
        </UFormField>
        <UFormField :label="label('evidence')">
          <USelect
            v-model="typeState.attributes.evidence"
            :items="items(['none', 'optional', 'required'] as const)"
          />
        </UFormField>
        <template v-if="typeState.attributes.evidence !== 'none'">
          <UFormField
            name="attributes.evidenceDocumentType"
            :label="label('documentTypeCode')"
          >
            <UInput
              :model-value="typeState.attributes.evidenceDocumentType ?? ''"
              @update:model-value="typeState.attributes.evidenceDocumentType = $event || null"
            />
          </UFormField>
          <UFormField
            name="attributes.evidenceDeliveryDays"
            :label="label('deliveryDays')"
          >
            <UInputNumber
              :model-value="typeState.attributes.evidenceDeliveryDays ?? undefined"
              :min="0"
              :max="365"
              @update:model-value="typeState.attributes.evidenceDeliveryDays = $event ?? null"
            />
          </UFormField>
        </template>
        <USwitch
          v-model="typeState.attributes.partialDays"
          :label="label('partialDays')"
        />
        <USwitch
          v-model="typeState.attributes.openEnd"
          :label="label('openEnd')"
        />
        <USwitch
          v-model="typeState.attributes.protected"
          :label="label('protected')"
        />
        <USwitch
          v-model="typeState.active"
          :label="label('active')"
        />
        <template v-if="typeState.effects">
          <UFormField :label="label('payEffect')">
            <USelect
              v-model="typeState.effects.pay"
              :items="items(['paid', 'unpaidPay', 'fraction'] as const).map(item => ({ ...item, value: item.value === 'unpaidPay' ? 'unpaid' : item.value }))"
            />
          </UFormField>
          <UFormField
            v-if="typeState.effects.pay === 'fraction'"
            :label="label('paidFraction')"
          >
            <UInput
              :model-value="typeState.effects.paidFraction ?? ''"
              inputmode="decimal"
              @update:model-value="typeState.effects.paidFraction = $event || null"
            />
          </UFormField>
          <USwitch
            v-model="typeState.effects.countsAsService"
            :label="label('countsAsService')"
          />
        </template>
      </template>
      <ImansFormError :message="saveType.message" />
    </UForm>
  </ImansFormSlideover>
  <ImansFormSlideover
    v-model:open="policyOpen"
    :title="label('editPolicy')"
    :form-id="policyFormId"
    :loading="savePolicy.pending"
  >
    <UForm
      :id="policyFormId"
      :schema="policySchema"
      :state="policyState"
      class="space-y-4"
      @submit="submitPolicy"
    >
      <UFormField
        name="name"
        :label="label('policyName')"
        required
      >
        <UInput
          v-model="policyState.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="label('effectiveFrom')"
        required
      >
        <UInput
          v-model="policyState.validFrom"
          type="date"
        />
      </UFormField>
      <UFormField
        name="state"
        :label="label('policyState')"
      >
        <USelect
          v-model="policyState.state"
          :items="(['draft', 'active', 'retired'] as const).map(value => ({ value, label: label(value) }))"
        />
      </UFormField>
      <template v-if="policyState.rules">
        <UFormField
          name="rules.method"
          :label="label('method')"
        >
          <USelect
            v-model="policyState.rules.method"
            :items="items(methods)"
          />
        </UFormField>
        <UFormField
          v-if="policyState.rules.method === 'front_loaded' || policyState.rules.method === 'periodic'"
          name="rules.quantity"
          :label="label('quantity')"
          required
        >
          <UInput
            :model-value="policyState.rules.quantity ?? ''"
            inputmode="decimal"
            @update:model-value="policyState.rules.quantity = $event || null"
          />
        </UFormField>
        <UFormField
          v-if="policyState.rules.method === 'per_hours_worked'"
          name="rules.ratePerHour"
          :label="label('ratePerHour')"
          required
        >
          <UInput
            :model-value="policyState.rules.ratePerHour ?? ''"
            inputmode="decimal"
            @update:model-value="policyState.rules.ratePerHour = $event || null"
          />
        </UFormField>
        <template v-if="policyState.rules.method === 'periodic'">
          <UFormField
            name="rules.frequency"
            :label="label('frequency')"
            required
          >
            <USelect
              :model-value="policyState.rules.frequency ?? undefined"
              :items="items(['monthly', 'quarterly'] as const)"
              @update:model-value="policyState.rules.frequency = $event ?? null"
            />
          </UFormField>
          <UFormField
            name="rules.pausingCategories"
            :label="label('pausingCategories')"
          >
            <USelect
              v-model="policyState.rules.pausingCategories"
              :items="items(categories)"
              multiple
            />
          </UFormField>
        </template>
        <UFormField
          name="rules.cycle.anchor"
          :label="label('cycleAnchor')"
        >
          <USelect
            v-model="policyState.rules.cycle.anchor"
            :items="items(['calendar_date', 'hire_anniversary'] as const)"
          />
        </UFormField>
        <div
          v-if="policyState.rules.cycle.anchor === 'calendar_date'"
          class="flex flex-wrap gap-3"
        >
          <UFormField
            name="rules.cycle.month"
            :label="label('cycleMonth')"
          >
            <UInputNumber
              v-model="policyState.rules.cycle.month"
              :min="1"
              :max="12"
            />
          </UFormField>
          <UFormField
            name="rules.cycle.day"
            :label="label('cycleDay')"
          >
            <UInputNumber
              v-model="policyState.rules.cycle.day"
              :min="1"
              :max="28"
            />
          </UFormField>
        </div>
        <USwitch
          v-model="policyState.rules.prorate"
          :label="label('prorate')"
        />
        <UFormField
          name="rules.rounding.mode"
          :label="label('roundingMode')"
        >
          <USelect
            v-model="policyState.rules.rounding.mode"
            :items="items(['nearest', 'up', 'down'] as const)"
          />
        </UFormField>
        <UFormField
          name="rules.rounding.step"
          :label="label('roundingStep')"
        >
          <UInput
            v-model="policyState.rules.rounding.step"
            inputmode="decimal"
          />
        </UFormField>
        <UFormField
          name="rules.negativeLimit"
          :label="label('negativeLimit')"
        >
          <UInput
            v-model="policyState.rules.negativeLimit"
            inputmode="decimal"
          />
        </UFormField>
        <UFormField
          name="rules.waitingDays"
          :label="label('waitingDays')"
        >
          <UInputNumber
            v-model="policyState.rules.waitingDays"
            :min="0"
            :max="730"
          />
        </UFormField>
        <fieldset class="space-y-2">
          <legend>{{ label('seniorityTiers') }}</legend>
          <div
            v-for="(tier, index) in policyState.rules.seniorityTiers"
            :key="index"
            class="flex flex-wrap items-end gap-2"
          >
            <UFormField
              :name="`rules.seniorityTiers.${index}.afterYears`"
              :label="label('afterYears')"
            >
              <UInputNumber
                v-model="tier.afterYears"
                :min="1"
                :max="60"
              />
            </UFormField>
            <UFormField
              :name="`rules.seniorityTiers.${index}.extra`"
              :label="label('tierExtra')"
            >
              <UInput
                v-model="tier.extra"
                inputmode="decimal"
              />
            </UFormField>
            <ImansIconButton
              icon="i-lucide-x"
              :label="label('removeTier')"
              @click="policyState.rules.seniorityTiers.splice(index, 1)"
            />
          </div>
          <UButton
            size="sm"
            variant="outline"
            :label="label('addTier')"
            :disabled="policyState.rules.seniorityTiers.length >= 20"
            @click="policyState.rules.seniorityTiers.push({ afterYears: 1, extra: '' })"
          />
        </fieldset>
        <USwitch
          :model-value="!!policyState.rules.carryOver"
          :label="label('carryOver')"
          @update:model-value="policyState.rules.carryOver = $event ? { cap: null, expiresAfterMonths: null } : null"
        />
        <template v-if="policyState.rules.carryOver">
          <UFormField
            name="rules.carryOver.cap"
            :label="label('carryCap')"
          >
            <UInput
              :model-value="policyState.rules.carryOver.cap ?? ''"
              inputmode="decimal"
              @update:model-value="policyState.rules.carryOver.cap = $event || null"
            />
          </UFormField>
          <UFormField
            name="rules.carryOver.expiresAfterMonths"
            :label="label('carryExpiry')"
          >
            <UInputNumber
              :model-value="policyState.rules.carryOver.expiresAfterMonths ?? undefined"
              :min="1"
              :max="60"
              @update:model-value="policyState.rules.carryOver.expiresAfterMonths = $event ?? null"
            />
          </UFormField>
        </template>
      </template>
      <fieldset
        v-if="policyState.audience"
        class="space-y-3"
      >
        <legend>{{ label('policyAudience') }}</legend>
        <p class="text-sm text-muted">
          {{ label('policyAudienceHelp') }}
        </p>
        <UFormField
          v-for="[field, source] in scopedFields"
          :key="field"
          :name="`audience.${field}`"
          :label="t(`huvela.audience.criteria.${source}`)"
        >
          <USelectMenu
            v-model="policyState.audience[field]"
            :items="[...criterionOptions.items[source] ?? []]"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="audience.relationshipKinds"
          :label="t('huvela.audience.criteria.relationship_kind')"
        >
          <USelect
            v-model="policyState.audience.relationshipKinds"
            :items="relationshipKinds.map(value => ({ value, label: t(`huvela.audience.values.relationship_kind.${value}`) }))"
            multiple
          />
        </UFormField>
        <UFormField
          name="audience.workerCategories"
          :label="t('huvela.audience.criteria.worker_category')"
        >
          <UInputTags v-model="policyState.audience.workerCategories" />
        </UFormField>
      </fieldset>
      <UFormField
        name="note"
        :label="label('note')"
      >
        <UTextarea
          v-model="policyState.note"
          class="w-full"
        />
      </UFormField>
      <UButton
        size="sm"
        variant="outline"
        :label="label('simulate')"
        :disabled="simulator.pending || !policySchema.safeParse(policyState).success"
        @click="simulateDraft"
      />
      <p
        v-if="result && simulationName === policyState.name"
        aria-live="polite"
      >
        {{ t(`${key}.result`, { count: result.total, date: result.asOf }) }}
      </p>
      <ImansFormError :message="savePolicy.message || simulator.message" />
    </UForm>
  </ImansFormSlideover>
</template>
