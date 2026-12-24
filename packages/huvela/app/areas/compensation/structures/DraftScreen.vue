<script setup lang="ts">
/**
 * A draft of a Pay Structure (`/huvela/compensation/structures/[id]/drafts/[draftId]`): the ranges
 * to edit (one row per grade, Steps as `code=value` lines), the uplift tool (a percentage with
 * per-grade overrides and a rounding rule), the comparison with the version in force before the
 * draft's date, the impact simulation and publication (`huvela.pay_structures.publish`). Publishing
 * changes nobody's pay. A desktop screen; on a phone it reads as a summary.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import RangeBar from './RangeBar.vue';
import SimulationSummary from './SimulationSummary.vue';
import {
  type DraftDetail, NONE, type RangeRowState, type StructureContent, contentInput, proposedMidpoint, rangeRows, upliftInput,
} from './model';
import { useDraft, useGrades } from './queries';

const props = defineProps<{ structureId: string; draftId: string }>();

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.pay_structures.manage'));
const canPublish = computed(() => session.can('huvela.pay_structures.publish'));
const draft = useDraft(() => props.draftId);
const grades = useGrades();
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const rows = ref<RangeRowState[]>([]);
const name = ref('');
const validFrom = ref('');
const percent = ref('');
const places = ref<'0' | '2'>('2');
const multiple = ref('10');
const overrides = ref<Record<string, string>>({});
watch(() => draft.data, (data) => {
  if (!data) return;
  rows.value = rangeRows(data.content);
  name.value = data.name;
  validFrom.value = data.validFrom;
}, { immediate: true });

const editable = computed(() => canManage.value && draft.data?.closedAs === null);
const gradeItems = computed(() => [
  { value: NONE, label: t('huvela.compensation.structures.drafts.choose_grade') },
  ...(grades.data ?? []).map(grade => ({ value: grade.id, label: `${grade.code} · ${grade.name}` })),
]);
const gradeLabel = (id: string) => {
  const grade = (grades.data ?? []).find(item => item.id === id);
  return grade ? `${grade.code} · ${grade.name}` : id;
};

function addRow() {
  rows.value = [...rows.value, { gradeId: NONE, min: '', midpoint: '', max: '', steps: '' }];
}

function removeRow(index: number) {
  rows.value = rows.value.filter((_, position) => position !== index);
}

function fillMidpoint(row: RangeRowState) {
  if (row.midpoint === '') row.midpoint = proposedMidpoint(row.min, row.max);
}

const message = ref('');
const save = useHuvelaCommand<{ structureId: string; name: string; validFrom: string; content: StructureContent }, DraftDetail>('PATCH', () => `/api/huvela/ui/compensation/drafts/${props.draftId}`);
const uplift = useHuvelaCommand<ReturnType<typeof upliftInput>, DraftDetail>('POST', () => `/api/huvela/ui/compensation/drafts/${props.draftId}/uplift`);
const simulate = useHuvelaCommand<{ on: string | null }, DraftDetail>('POST', () => `/api/huvela/ui/compensation/drafts/${props.draftId}/simulate`);
const publish = useHuvelaCommand<Record<string, never>, DraftDetail>('POST', () => `/api/huvela/ui/compensation/drafts/${props.draftId}/publish`);
const discard = useHuvelaCommand<{ reason: string | null }, DraftDetail>('POST', () => `/api/huvela/ui/compensation/drafts/${props.draftId}/discard`);
const busy = computed(() => save.pending || uplift.pending || simulate.pending || publish.pending || discard.pending);

async function after(result: DraftDetail | undefined, command: { message: string | undefined }) {
  message.value = result ? '' : command.message ?? '';
  if (result) await draft.refresh();
}

async function saveDraft() {
  if (!draft.data) return;
  await after(await save.run({ structureId: props.structureId, name: name.value.trim(), validFrom: validFrom.value, content: contentInput(rows.value) }, { expectedVersion: draft.data.version }), save);
}

async function applyUplift() {
  if (!draft.data) return;
  await after(await uplift.run(upliftInput({ percent: percent.value, places: places.value, multiple: multiple.value }, overrides.value), { expectedVersion: draft.data.version }), uplift);
}

async function runSimulation() {
  if (!draft.data) return;
  await after(await simulate.run({ on: null }, { expectedVersion: draft.data.version }), simulate);
}

async function publishDraft() {
  if (!draft.data) return;
  const published = await publish.run({}, { expectedVersion: draft.data.version });
  await after(published, publish);
  if (published) await navigateTo(`/huvela/compensation/structures/${props.structureId}`);
}

const confirm = useImansConfirm();

async function discardDraft() {
  if (!draft.data) return;
  const confirmed = await confirm({
    title: t('huvela.compensation.structures.drafts.discard_confirm.title', { name: draft.data.name }),
    description: t('huvela.compensation.structures.drafts.discard_confirm.description'),
    confirmLabel: t('huvela.compensation.structures.drafts.discard'),
    destructive: true,
  });
  if (!confirmed || !draft.data) return;
  await after(await discard.run({ reason: null }, { expectedVersion: draft.data.version }), discard);
}

const placesItems = computed(() => [
  { value: '2', label: t('huvela.compensation.structures.drafts.places_cents') },
  { value: '0', label: t('huvela.compensation.structures.drafts.places_units') },
]);
</script>

<template>
  <HuvelaRegion
    :query="draft"
    :not-found="{ icon: 'i-lucide-file-pen-line', title: t('huvela.compensation.structures.drafts.not_found.title'), description: t('huvela.compensation.structures.drafts.not_found.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <section>
          <ImansSectionHeader
            :title="data.name"
            :description="t('huvela.compensation.structures.drafts.header', { structure: data.structureName, date: formatDate(data.validFrom) })"
            :level="2"
          >
            <template
              v-if="editable"
              #actions
            >
              <div class="flex flex-wrap gap-2">
                <UButton
                  :label="t('huvela.compensation.structures.drafts.save')"
                  icon="i-lucide-save"
                  color="neutral"
                  variant="outline"
                  :loading="save.pending"
                  :disabled="busy"
                  @click="saveDraft"
                />
                <UButton
                  :label="t('huvela.compensation.structures.drafts.simulate')"
                  icon="i-lucide-calculator"
                  color="neutral"
                  variant="outline"
                  :loading="simulate.pending"
                  :disabled="busy"
                  @click="runSimulation"
                />
                <UButton
                  v-if="canPublish"
                  :label="t('huvela.compensation.structures.drafts.publish')"
                  icon="i-lucide-send"
                  color="primary"
                  :loading="publish.pending"
                  :disabled="busy"
                  @click="publishDraft"
                />
                <UButton
                  :label="t('huvela.compensation.structures.drafts.discard')"
                  icon="i-lucide-trash-2"
                  color="neutral"
                  variant="ghost"
                  :loading="discard.pending"
                  :disabled="busy"
                  @click="discardDraft"
                />
              </div>
            </template>
          </ImansSectionHeader>
          <UAlert
            v-if="data.closedAs"
            color="neutral"
            variant="subtle"
            :title="t(`huvela.compensation.structures.drafts.closed_${data.closedAs}`)"
          />
          <UAlert
            v-if="message"
            color="error"
            variant="subtle"
            :description="message"
          />
          <p class="mt-2 text-sm text-muted">
            {{ t('huvela.compensation.structures.drafts.publish_note') }}
          </p>
        </section>

        <section v-if="editable">
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.drafts.settings')"
            :level="3"
          />
          <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
            <UFormField
              name="name"
              :label="t('huvela.compensation.structures.fields.name')"
            >
              <UInput
                v-model="name"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="validFrom"
              :label="t('huvela.compensation.structures.drafts.valid_from')"
            >
              <UInput
                v-model="validFrom"
                type="date"
                class="w-full"
              />
            </UFormField>
          </div>
        </section>

        <section>
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.ranges.title')"
            :description="editable ? t('huvela.compensation.structures.drafts.ranges_help') : undefined"
            :level="3"
          />
          <div
            v-if="editable"
            class="flex flex-col gap-4"
          >
            <div
              v-for="(row, index) in rows"
              :key="index"
              class="grid grid-cols-1 gap-2 rounded-md border border-default p-3 @3xl:grid-cols-[12rem_repeat(3,8rem)_1fr_auto]"
            >
              <USelect
                v-model="row.gradeId"
                :items="gradeItems"
                :aria-label="t('huvela.compensation.structures.ranges.grade')"
                class="w-full"
              />
              <UInput
                v-model="row.min"
                inputmode="decimal"
                :aria-label="t('huvela.compensation.structures.ranges.min')"
                :placeholder="t('huvela.compensation.structures.ranges.min')"
              />
              <UInput
                v-model="row.midpoint"
                inputmode="decimal"
                :aria-label="t('huvela.compensation.structures.ranges.midpoint')"
                :placeholder="t('huvela.compensation.structures.ranges.midpoint')"
                @focus="fillMidpoint(row)"
              />
              <UInput
                v-model="row.max"
                inputmode="decimal"
                :aria-label="t('huvela.compensation.structures.ranges.max')"
                :placeholder="t('huvela.compensation.structures.ranges.max')"
              />
              <UTextarea
                v-model="row.steps"
                :rows="2"
                :aria-label="t('huvela.compensation.structures.ranges.steps')"
                :placeholder="t('huvela.compensation.structures.ranges.steps_placeholder')"
              />
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                :aria-label="t('huvela.compensation.structures.ranges.remove')"
                @click="removeRow(index)"
              />
            </div>
            <div>
              <UButton
                :label="t('huvela.compensation.structures.ranges.add')"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                @click="addRow"
              />
            </div>
          </div>
          <ul
            v-else
            class="flex flex-col gap-4"
          >
            <li
              v-for="range in data.content.ranges"
              :key="range.gradeId"
              class="grid grid-cols-1 gap-2 @3xl:grid-cols-[12rem_1fr] @3xl:items-center"
            >
              <span class="font-medium text-highlighted">{{ gradeLabel(range.gradeId) }}</span>
              <RangeBar
                :range="range"
                :currency="data.currency"
              />
            </li>
          </ul>
        </section>

        <section v-if="editable">
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.drafts.uplift_title')"
            :description="t('huvela.compensation.structures.drafts.uplift_help')"
            :level="3"
          />
          <div class="grid grid-cols-1 gap-4 @md:grid-cols-4 @md:items-end">
            <UFormField
              name="percent"
              :label="t('huvela.compensation.structures.drafts.percent')"
            >
              <UInput
                v-model="percent"
                inputmode="decimal"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="places"
              :label="t('huvela.compensation.structures.drafts.places')"
            >
              <USelect
                v-model="places"
                :items="placesItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="multiple"
              :label="t('huvela.compensation.structures.drafts.multiple')"
              :hint="t('huvela.compensation.structures.fields.optional')"
            >
              <UInput
                v-model="multiple"
                inputmode="decimal"
                class="w-full"
              />
            </UFormField>
            <UButton
              :label="t('huvela.compensation.structures.drafts.apply_uplift')"
              color="neutral"
              variant="outline"
              :loading="uplift.pending"
              :disabled="busy || percent.trim() === ''"
              @click="applyUplift"
            />
          </div>
          <details class="mt-4 text-sm">
            <summary class="cursor-pointer text-muted">
              {{ t('huvela.compensation.structures.drafts.overrides') }}
            </summary>
            <div class="mt-2 grid grid-cols-1 gap-2 @md:grid-cols-3">
              <UFormField
                v-for="range in data.content.ranges"
                :key="range.gradeId"
                :name="`override-${range.gradeId}`"
                :label="gradeLabel(range.gradeId)"
              >
                <UInput
                  :model-value="overrides[range.gradeId] ?? ''"
                  inputmode="decimal"
                  class="w-full"
                  @update:model-value="overrides = { ...overrides, [range.gradeId]: String($event) }"
                />
              </UFormField>
            </div>
          </details>
        </section>

        <section>
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.drafts.comparison')"
            :level="3"
          />
          <ul class="flex flex-col divide-y divide-default text-sm">
            <li
              v-for="delta in data.comparison"
              :key="delta.gradeId"
              class="flex flex-col gap-1 py-2 @md:flex-row @md:items-center @md:gap-4"
            >
              <span class="w-48 font-medium text-highlighted">{{ gradeLabel(delta.gradeId) }}</span>
              <span class="flex-1 text-muted tabular-nums">
                {{ delta.delta
                  ? t('huvela.compensation.structures.drafts.delta', { min: delta.delta.min, midpoint: delta.delta.midpoint, max: delta.delta.max })
                  : t(`huvela.compensation.structures.drafts.change_${delta.change}`) }}
              </span>
              <UBadge
                v-if="delta.minimumFalls"
                :label="t('huvela.compensation.structures.drafts.minimum_falls')"
                color="warning"
                variant="subtle"
              />
            </li>
          </ul>
        </section>

        <section v-if="data.simulation">
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.simulation.title')"
            :level="3"
          />
          <SimulationSummary :simulation="data.simulation" />
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
