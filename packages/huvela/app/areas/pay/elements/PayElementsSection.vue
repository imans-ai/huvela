<script setup lang="ts">
/**
 * Pay settings › Pay Elements: the Organization's catalogue, and for a chosen Legal Entity each
 * element's classification (proposed, approved, missing, or not applicable where the pack requires
 * none), with the fields left for a specialist. Adding the starter set lands every classification
 * `proposed`, "validate with whoever processes your payroll"; submitting one opens its Approval Case,
 * decided by someone other than the proposer.
 */
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { usePayElements } from './queries';
import { CALCULATION_KINDS, CHANGE_CHANNELS, ELEMENT_KINDS, INPUT_UNITS, type PayElementRow, RECURRENCES } from './types';

const { t, locale } = useI18n();
const legalEntityId = ref('');
const elements = usePayElements(() => legalEntityId.value || null);
const starter = useHuvelaCommand<{ legalEntityId: string }, { elements: number; classifications: number }>('POST', '/api/huvela/ui/pay/elements/starter');
const submitCase = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `/api/huvela/ui/pay/classifications/${submitting.value}/submit`);
const create = useHuvelaCommand<Record<string, unknown>, PayElementRow>('POST', '/api/huvela/ui/pay/elements');
const submitting = ref('');
const formOpen = ref(false);
const state = reactive({ code: '', name: '', kind: 'earning' as (typeof ELEMENT_KINDS)[number], inputUnit: 'amount' as (typeof INPUT_UNITS)[number], calculationKinds: ['fixed_amount'] as (typeof CALCULATION_KINDS)[number][], recurrence: 'one_off' as (typeof RECURRENCES)[number], changeChannel: 'command' as (typeof CHANGE_CHANNELS)[number], fixedPay: false });
const schema = z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{1,48}$/), name: z.string().trim().min(1).max(120) });
let idempotencyKey = '';

const nameOf = (row: PayElementRow) => row.names[locale.value] ?? (row.labelKey ? t(row.labelKey) : row.code);
const items = <T extends string>(list: readonly T[], prefix: string) => list.map(value => ({ value, label: t(`${prefix}.${value}`) }));
const kindItems = computed(() => items(ELEMENT_KINDS, 'huvela.pay.elements.kinds'));
const unitItems = computed(() => items(INPUT_UNITS, 'huvela.pay.elements.input_units'));
const calcItems = computed(() => items(CALCULATION_KINDS, 'huvela.pay.elements.calculation_kinds'));
const recurrenceItems = computed(() => items(RECURRENCES, 'huvela.pay.elements.recurrences'));
const channelItems = computed(() => items(CHANGE_CHANNELS, 'huvela.pay.elements.change_channels'));

function classificationLabel(row: PayElementRow): string {
  const value = row.classification;
  if (value === null) return '';
  if (value === 'missing' || value === 'not_applicable') return t(`huvela.pay.elements.classification.${value}`);
  return t(`huvela.pay.elements.classification.${value.state}`);
}

const classificationColor = (row: PayElementRow) => {
  const value = row.classification;
  if (value && typeof value === 'object') return value.state === 'approved' ? 'success' : 'warning';
  return value === 'missing' ? 'error' : 'neutral';
};

async function addStarter() {
  if (await starter.run({ legalEntityId: legalEntityId.value })) await elements.refresh();
}

async function submit(row: PayElementRow) {
  if (!row.classification || typeof row.classification !== 'object') return;
  submitting.value = row.classification.id;
  if (await submitCase.run({})) await elements.refresh();
}

function openForm() {
  Object.assign(state, { code: '', name: '', kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false });
  idempotencyKey = `pay:${globalThis.crypto.randomUUID()}`;
  formOpen.value = true;
}

async function onSubmit() {
  const created = await create.run({ ...state, names: { [locale.value]: state.name.trim() } }, { idempotencyKey });
  if (!created) return;
  formOpen.value = false;
  await elements.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.pay.elements.title')"
      :description="t('huvela.pay.elements.description')"
    >
      <template #actions>
        <UButton
          icon="i-lucide-plus"
          :label="t('huvela.pay.elements.add')"
          @click="openForm"
        />
      </template>
    </ImansSectionHeader>
    <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-end">
      <StructurePicker
        v-model="legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.pay.elements.legal_entity')"
      />
      <UButton
        v-if="legalEntityId"
        color="neutral"
        variant="outline"
        icon="i-lucide-package-plus"
        :loading="starter.pending"
        :label="t('huvela.pay.elements.add_starter')"
        @click="addStarter"
      />
    </div>
    <p
      v-if="legalEntityId"
      class="text-sm text-muted"
    >
      {{ t('huvela.pay.elements.validate_with_processor') }}
    </p>
    <HuvelaRegion
      :query="elements"
      :empty="{ icon: 'i-lucide-list', title: t('huvela.pay.elements.empty_title'), description: t('huvela.pay.elements.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex min-h-12 flex-col gap-1 border-b border-default py-2 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <div class="flex flex-col">
              <span class="font-medium">{{ nameOf(row) }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.pay.elements.kinds.${row.kind}`) }} · {{ t('huvela.pay.elements.code', { code: row.code }) }}</span>
              <span
                v-if="row.classification && typeof row.classification === 'object' && row.classification.needsSpecialist.length > 0"
                class="text-sm text-warning"
              >{{ t('huvela.pay.elements.needs_specialist', { fields: row.classification.needsSpecialist.join(', ') }) }}</span>
            </div>
            <div class="flex items-center gap-2">
              <UBadge
                v-if="row.classification"
                variant="subtle"
                :color="classificationColor(row)"
                :label="classificationLabel(row)"
              />
              <UButton
                v-if="row.classification && typeof row.classification === 'object' && row.classification.state === 'proposed' && !row.classification.approvalCaseId"
                color="neutral"
                variant="outline"
                :label="t('huvela.pay.elements.submit_classification')"
                @click="submit(row)"
              />
            </div>
          </li>
        </ul>
        <ImansFormError :message="(starter.message ?? submitCase.message) ?? ''" />
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="formOpen"
      :title="t('huvela.pay.elements.form.title')"
      form-id="pay-element"
      :submit-label="t('huvela.pay.elements.form.submit')"
      :loading="create.pending"
      :dirty="state.code !== ''"
    >
      <template #intro>
        {{ t('huvela.pay.elements.form.intro') }}
      </template>
      <UForm
        id="pay-element"
        :schema="schema"
        :state="state"
        class="flex flex-col gap-4"
        @submit="onSubmit"
      >
        <UFormField
          name="name"
          :label="t('huvela.pay.elements.form.name')"
          required
        >
          <UInput
            v-model="state.name"
            class="w-full"
            maxlength="120"
          />
        </UFormField>
        <UFormField
          name="code"
          :label="t('huvela.pay.elements.form.code')"
          :description="t('huvela.pay.elements.form.code_help')"
          required
        >
          <UInput
            v-model="state.code"
            class="w-full"
            maxlength="49"
          />
        </UFormField>
        <UFormField
          name="kind"
          :label="t('huvela.pay.elements.form.kind')"
        >
          <USelect
            v-model="state.kind"
            class="w-full"
            :items="kindItems"
          />
        </UFormField>
        <UFormField
          name="inputUnit"
          :label="t('huvela.pay.elements.form.input_unit')"
        >
          <USelect
            v-model="state.inputUnit"
            class="w-full"
            :items="unitItems"
          />
        </UFormField>
        <UFormField
          name="calculationKinds"
          :label="t('huvela.pay.elements.form.calculation_kinds')"
          :description="t('huvela.pay.elements.form.calculation_kinds_help')"
        >
          <USelect
            v-model="state.calculationKinds"
            class="w-full"
            multiple
            :items="calcItems"
          />
        </UFormField>
        <UFormField
          name="recurrence"
          :label="t('huvela.pay.elements.form.recurrence')"
        >
          <USelect
            v-model="state.recurrence"
            class="w-full"
            :items="recurrenceItems"
          />
        </UFormField>
        <UFormField
          name="changeChannel"
          :label="t('huvela.pay.elements.form.change_channel')"
        >
          <USelect
            v-model="state.changeChannel"
            class="w-full"
            :items="channelItems"
          />
        </UFormField>
        <UFormField name="fixedPay">
          <USwitch
            v-model="state.fixedPay"
            :label="t('huvela.pay.elements.form.fixed_pay')"
          />
        </UFormField>
        <ImansFormError :message="create.message ?? ''" />
      </UForm>
    </ImansFormSlideover>
  </section>
</template>
