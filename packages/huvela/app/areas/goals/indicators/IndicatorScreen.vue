<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { ChartFrame } from '../../../kernel/visual';

interface Indicator {
  id: string;
  version: number;
  code: string;
  name: string;
  kind: string;
  direction: string;
  cadence: string;
  unitLabel: string | null;
  currency: string | null;
  ownerUnitId: string | null;
  smallPopulationJustification: string | null;
  mayIdentifyIndividuals: boolean;
  attentionLower: string | null;
  attentionUpper: string | null;
  can: { edit: boolean; record: boolean };
}
interface Reading { id: string; observedOn: string; value: string; reason: string | null }
interface Series { indicator: Indicator; readings: Reading[]; history: Reading[] }

const props = defineProps<{ indicatorId?: string }>();
const { t } = useI18n();
const session = useImansSession();
const router = useRouter();
const base = '/api/huvela/ui/goals/indicators';
const date = new Date().toISOString().slice(0, 10);
const yearAgo = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
const from = ref(yearAgo);
const to = ref(date);
const rows = !props.indicatorId ? useHuvelaQuery<Indicator[]>(base, { isEmpty: data => !data.length }) : null;
const series = props.indicatorId ? useHuvelaQuery<Series>(() => `${base}/${props.indicatorId}`, { query: computed(() => ({ from: from.value || yearAgo, to: to.value || date })) }) : null;
const save = useHuvelaCommand<Record<string, unknown>, Indicator>('POST', base);
const record = useHuvelaCommand<Record<string, unknown>, Reading>('POST', `${base}/readings`);
const correct = useHuvelaCommand<Record<string, unknown>, Reading>('POST', `${base}/corrections`);
const mode = ref<'definition' | 'reading' | 'correction'>('definition');
const formId = useId();
const open = ref(false);
const token = ref('');
const current = ref<Indicator | null>(null);
const fields = reactive({ code: '', name: '', kind: 'percentage', direction: 'higher_better', cadence: 'monthly', unitLabel: '', currency: '', ownerUnitId: '', smallPopulationJustification: '', attentionLower: '', attentionUpper: '', maintainerIds: '', observedOn: date, sourceRef: '', value: '', readingId: '', reason: '' });
const command = computed(() => mode.value === 'definition' ? save : mode.value === 'reading' ? record : correct);
const options = (values: string[]) => values.map(value => ({ value, label: t(`huvela.goals_indicators.${value}`) }));

function show(next: typeof mode.value, indicator?: Indicator, reading?: Reading) {
  mode.value = next;
  current.value = indicator ?? null;
  Object.assign(fields, { code: indicator?.code ?? '', name: indicator?.name ?? '', kind: indicator?.kind ?? 'percentage', direction: indicator?.direction ?? 'higher_better', cadence: indicator?.cadence ?? 'monthly', unitLabel: indicator?.unitLabel ?? '', currency: indicator?.currency ?? '', ownerUnitId: indicator?.ownerUnitId ?? '', smallPopulationJustification: indicator?.smallPopulationJustification ?? '', attentionLower: indicator?.attentionLower ?? '', attentionUpper: indicator?.attentionUpper ?? '', maintainerIds: '', observedOn: date, sourceRef: '', value: reading?.value ?? '', readingId: reading?.id ?? '', reason: '' });
  token.value = crypto.randomUUID();
  open.value = true;
}

async function submit() {
  const indicator = current.value;
  if (mode.value === 'definition') {
    const result = await save.run({
      id: indicator?.id, code: fields.code, name: fields.name, kind: fields.kind, direction: fields.direction, cadence: fields.cadence,
      unitLabel: fields.kind === 'number' ? fields.unitLabel : null, currency: fields.kind === 'currency' ? fields.currency : null,
      owner: fields.ownerUnitId ? { kind: 'org_unit', unitId: fields.ownerUnitId } : { kind: 'organization' },
      smallPopulationJustification: fields.smallPopulationJustification || null, attentionLower: fields.attentionLower || null, attentionUpper: fields.attentionUpper || null,
      ...(fields.maintainerIds ? { maintainerIds: fields.maintainerIds.split(',').map(member => member.trim()).filter(Boolean) } : {}),
    }, indicator ? { expectedVersion: indicator.version } : { idempotencyKey: token.value });
    if (!result) return;
    if (!indicator) await router.push(`/huvela/goals/indicators/${result.id}`);
  }
  else if (indicator) {
    const options = { expectedVersion: indicator.version, idempotencyKey: token.value };
    const result = mode.value === 'reading'
      ? await record.run({ indicatorId: indicator.id, observedOn: fields.observedOn, source: { kind: 'manual', ref: fields.sourceRef }, value: fields.value }, options)
      : await correct.run({ indicatorId: indicator.id, readingId: fields.readingId, reason: fields.reason, value: fields.value }, options);
    if (!result) return;
  }
  open.value = false;
  await series?.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-if="rows">
      <UButton
        v-if="session.can('huvela.goals.indicators')"
        class="self-start"
        :label="t('huvela.goals_indicators.create')"
        @click="show('definition')"
      />
      <HuvelaRegion
        :query="rows"
        :empty="{ icon: 'i-lucide-gauge', title: t('huvela.goals_indicators.empty') }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col gap-2">
            <li
              v-for="row in data"
              :key="row.id"
            >
              <NuxtLink
                :to="`/huvela/goals/indicators/${row.id}`"
                class="flex min-h-16 flex-col justify-center rounded-md border border-default p-3 hover:underline"
              >
                <strong>{{ row.name }}</strong>
                <span class="text-sm text-muted">{{ t(`huvela.goals_indicators.${row.cadence}`) }}</span>
              </NuxtLink>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </template>
    <HuvelaRegion
      v-if="series"
      :query="series"
    >
      <template #default="{ data }">
        <h2 class="text-lg font-semibold">
          {{ data.indicator.name }}
        </h2>
        <p class="text-sm text-muted">
          {{ t(`huvela.goals_indicators.${data.indicator.direction}`) }} · {{ t(`huvela.goals_indicators.${data.indicator.cadence}`) }} · {{ data.indicator.currency ?? data.indicator.unitLabel ?? t(`huvela.goals_indicators.${data.indicator.kind}`) }}
        </p>
        <p
          v-if="data.indicator.mayIdentifyIndividuals"
          class="text-sm text-muted"
        >
          {{ t('huvela.goals_indicators.small_population') }}
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="data.indicator.can.edit"
            variant="outline"
            :label="t('huvela.goals_indicators.definition')"
            @click="show('definition', data.indicator)"
          />
          <UButton
            v-if="data.indicator.can.record"
            :label="t('huvela.goals_indicators.reading')"
            @click="show('reading', data.indicator)"
          />
        </div>
        <div class="flex flex-wrap gap-3">
          <UFormField :label="t('huvela.goals_indicators.from')">
            <UInput
              v-model="from"
              type="date"
            />
          </UFormField>
          <UFormField :label="t('huvela.goals_indicators.to')">
            <UInput
              v-model="to"
              type="date"
            />
          </UFormField>
        </div>
        <ChartFrame
          index="index"
          :data="data.readings.map((row, index) => ({ index: String(index), value: Number(row.value) }))"
          :format-index="(index) => data.readings[Number(index)]?.observedOn ?? ''"
          :state="data.readings.length ? 'ready' : 'empty'"
          :categories="[{ key: 'value', label: t('huvela.goals_indicators.value') }]"
          :label="data.indicator.name"
          :info="{ measures: data.indicator.name, period: `${from} – ${to}`, excludes: t('huvela.goals_indicators.excludes') }"
          :table="{ caption: data.indicator.name, index: t('huvela.goals_indicators.observedOn') }"
          :empty="{ title: t('huvela.goals_indicators.no_readings') }"
        />
        <section
          v-if="data.history.length"
          class="flex flex-col gap-2"
        >
          <h3 class="font-semibold">
            {{ t('huvela.goals_indicators.history') }}
          </h3>
          <ul class="flex flex-col gap-2">
            <li
              v-for="row in [...data.history].reverse()"
              :key="row.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-default p-3"
            >
              <span>{{ row.observedOn }} · {{ row.value }} <span
                v-if="row.reason"
                class="text-sm text-muted"
              >· {{ row.reason }}</span></span>
              <UButton
                v-if="data.indicator.can.record && data.readings.some((reading) => reading.id === row.id)"
                variant="outline"
                :label="t('huvela.goals_indicators.correction')"
                @click="show('correction', data.indicator, row)"
              />
            </li>
          </ul>
        </section>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`huvela.goals_indicators.${mode}`)"
      :form-id="formId"
      :loading="command.pending"
    >
      <UForm
        :id="formId"
        :state="fields"
        class="flex flex-col gap-4"
        @submit="submit"
      >
        <ImansFormError
          v-if="command.message"
          :message="command.message"
        />
        <template v-if="mode === 'definition'">
          <UFormField
            v-for="field in ['code', 'name', 'ownerUnitId', 'smallPopulationJustification', 'attentionLower', 'attentionUpper', 'maintainerIds'] as const"
            :key="field"
            :label="t(`huvela.goals_indicators.${field}`)"
          >
            <UInput v-model="fields[field]" />
          </UFormField>
          <UFormField :label="t('huvela.goals_indicators.kind')">
            <USelect
              v-model="fields.kind"
              :disabled="!!current"
              :items="options(['percentage', 'currency', 'number'])"
            />
          </UFormField>
          <UFormField
            v-if="fields.kind === 'number'"
            :label="t('huvela.goals_indicators.unitLabel')"
          >
            <UInput
              v-model="fields.unitLabel"
              :disabled="!!current"
            />
          </UFormField>
          <UFormField
            v-if="fields.kind === 'currency'"
            :label="t('huvela.goals_indicators.currency')"
          >
            <UInput
              v-model="fields.currency"
              :disabled="!!current"
            />
          </UFormField>
          <UFormField :label="t('huvela.goals_indicators.direction')">
            <USelect
              v-model="fields.direction"
              :items="options(['higher_better', 'lower_better', 'band'])"
            />
          </UFormField>
          <UFormField :label="t('huvela.goals_indicators.cadence')">
            <USelect
              v-model="fields.cadence"
              :items="options(['weekly', 'monthly', 'quarterly'])"
            />
          </UFormField>
        </template>
        <template v-else>
          <UFormField
            v-if="mode === 'reading'"
            :label="t('huvela.goals_indicators.observedOn')"
          >
            <UInput
              v-model="fields.observedOn"
              :max="date"
              type="date"
            />
          </UFormField>
          <UFormField
            v-if="mode === 'reading'"
            :label="t('huvela.goals_indicators.sourceRef')"
          >
            <UInput v-model="fields.sourceRef" />
          </UFormField>
          <UFormField :label="t('huvela.goals_indicators.value')">
            <UInput
              v-model="fields.value"
              inputmode="decimal"
            />
          </UFormField>
          <UFormField
            v-if="mode === 'correction'"
            :label="t('huvela.goals_indicators.reason')"
          >
            <UTextarea v-model="fields.reason" />
          </UFormField>
        </template>
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
