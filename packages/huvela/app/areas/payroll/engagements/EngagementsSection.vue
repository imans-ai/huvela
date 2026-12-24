<script setup lang="ts">
/**
 * Payroll settings › Processors: the dated Processor Engagements of each Legal Entity (who processes
 * the payroll, from when, for which Run Kinds), with a form to add or change one, and each
 * engagement's Processor Codes (the processor's code of each Pay Element, from a date). An engine
 * of the pack is not offered: it is admitted only after shadow mode and a parallel run.
 */
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';
import { usePayElements } from '../../pay';
import { PAYROLL_API, useEngagements, useProcessorCodes } from '../runs/queries';
import type { EngagementRow } from '../runs/types';

const { t, locale } = useI18n();
const dates = useTimeFormat();
const engagements = useEngagements();
const formOpen = ref(false);
const editing = ref<EngagementRow | null>(null);
const codesFor = ref('');
const state = reactive({ legalEntityId: '', processorName: '', validFrom: '', validUntil: '', note: '' });
const create = useHuvelaCommand<Record<string, unknown>, EngagementRow>('POST', `${PAYROLL_API}/engagements`);
const change = useHuvelaCommand<Record<string, unknown>, EngagementRow>('PATCH', () => `${PAYROLL_API}/engagements/${editing.value?.id ?? ''}`);
const codes = useProcessorCodes(codesFor);
const elements = usePayElements(null);
const codeState = reactive<{ validFrom: string; values: Record<string, string> }>({ validFrom: '', values: {} });
const saveCodes = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `${PAYROLL_API}/engagements/${codesFor.value}/codes`);
const schema = z.object({ legalEntityId: z.string().min(1), processorName: z.string().trim().min(1).max(160), validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
let idempotencyKey = '';

function openForm(row: EngagementRow | null) {
  editing.value = row;
  Object.assign(state, { legalEntityId: row?.legalEntityId ?? '', processorName: row?.processorName ?? '', validFrom: row?.validFrom ?? new Date().toISOString().slice(0, 10), validUntil: row?.validUntil ?? '', note: row?.note ?? '' });
  idempotencyKey = `payroll:${globalThis.crypto.randomUUID()}`;
  formOpen.value = true;
}

async function onSubmit() {
  const body = { ...state, kind: 'external', validUntil: state.validUntil || null, note: state.note || null };
  const saved = editing.value ? await change.run(body, { expectedVersion: editing.value.version }) : await create.run(body, { idempotencyKey });
  if (!saved) return;
  formOpen.value = false;
  await engagements.refresh();
}

watch(() => codes.data, (rows) => {
  codeState.values = Object.fromEntries((rows ?? []).filter(row => row.validUntil === null).map(row => [row.elementId, row.code]));
  codeState.validFrom = new Date().toISOString().slice(0, 8) + '01';
});

async function onSaveCodes() {
  const list = (elements.data ?? []).map(element => ({ elementId: element.id, code: codeState.values[element.id]?.trim() || null }));
  if (await saveCodes.run({ engagementId: codesFor.value, validFrom: codeState.validFrom, codes: list })) {
    await codes.refresh();
    await engagements.refresh();
  }
}

const elementLabel = (element: { names: Readonly<Record<string, string>>; labelKey: string | null; code: string }) => element.names[locale.value] ?? (element.labelKey ? t(element.labelKey) : element.code);
const pending = computed(() => create.pending || change.pending);
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.engagements.title')"
      :description="t('huvela.payroll.engagements.description')"
    >
      <template #actions>
        <UButton
          icon="i-lucide-plus"
          :label="t('huvela.payroll.engagements.add')"
          @click="openForm(null)"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="engagements"
      :empty="{ icon: 'i-lucide-briefcase', title: t('huvela.payroll.engagements.empty_title'), description: t('huvela.payroll.engagements.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-3">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <UCard>
              <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between">
                <div class="flex flex-col gap-1">
                  <span class="font-medium text-highlighted">{{ row.processorName }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.payroll.engagements.valid', { from: dates.date(row.validFrom), until: row.validUntil ? dates.date(row.validUntil) : t('huvela.payroll.engagements.open_ended') }) }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.payroll.engagements.codes_count', row.codes) }}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.payroll.engagements.codes')"
                    @click="codesFor = row.id"
                  />
                  <UButton
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    :label="t('huvela.payroll.engagements.edit')"
                    @click="openForm(row)"
                  />
                </div>
              </div>
            </UCard>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <UCard v-if="codesFor">
      <div class="flex flex-col gap-3">
        <span class="font-medium">{{ t('huvela.payroll.engagements.codes_title') }}</span>
        <UFormField
          name="validFrom"
          :label="t('huvela.payroll.fields.valid_from')"
        >
          <UInput
            v-model="codeState.validFrom"
            type="date"
          />
        </UFormField>
        <ul class="flex flex-col gap-2">
          <li
            v-for="element in elements.data ?? []"
            :key="element.id"
            class="flex flex-col gap-1 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <span class="text-sm">{{ elementLabel(element) }}</span>
            <UInput
              v-model="codeState.values[element.id]"
              class="w-40"
              maxlength="30"
              :aria-label="t('huvela.payroll.engagements.code_for', { element: elementLabel(element) })"
            />
          </li>
        </ul>
        <ImansFormError :message="saveCodes.message ?? ''" />
        <UButton
          class="self-start"
          :loading="saveCodes.pending"
          :label="t('huvela.payroll.engagements.save_codes')"
          @click="onSaveCodes"
        />
      </div>
    </UCard>
    <ImansFormSlideover
      v-model:open="formOpen"
      :title="editing ? t('huvela.payroll.engagements.edit_title') : t('huvela.payroll.engagements.create_title')"
      form-id="payroll-engagement"
      :submit-label="t('huvela.payroll.engagements.save')"
      :loading="pending"
      :dirty="state.processorName !== ''"
    >
      <template #intro>
        {{ t('huvela.payroll.engagements.intro') }}
      </template>
      <UForm
        id="payroll-engagement"
        :schema="schema"
        :state="state"
        class="flex flex-col gap-4"
        @submit="onSubmit"
      >
        <StructurePicker
          v-if="!editing"
          v-model="state.legalEntityId"
          kind="legal_entity"
          name="legalEntityId"
          :label="t('huvela.payroll.fields.legal_entity')"
          required
        />
        <UFormField
          name="processorName"
          :label="t('huvela.payroll.engagements.processor')"
          :description="t('huvela.payroll.engagements.processor_help')"
          required
        >
          <UInput
            v-model="state.processorName"
            class="w-full"
            maxlength="160"
          />
        </UFormField>
        <UFormField
          name="validFrom"
          :label="t('huvela.payroll.fields.valid_from')"
          required
        >
          <UInput
            v-model="state.validFrom"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="validUntil"
          :label="t('huvela.payroll.fields.valid_until')"
        >
          <UInput
            v-model="state.validUntil"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="note"
          :label="t('huvela.payroll.fields.note')"
        >
          <UTextarea
            v-model="state.note"
            class="w-full"
            :rows="2"
          />
        </UFormField>
        <ImansFormError :message="(editing ? change.message : create.message) ?? ''" />
      </UForm>
    </ImansFormSlideover>
  </section>
</template>
