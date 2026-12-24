<script setup lang="ts">
/**
 * One Pay Structure (`/huvela/compensation/structures/[id]`): its settings and scope, the ranges in
 * force on the date read (one bar per grade, Steps as ticks), every version of its Timeline with
 * the simulation stored at publication, the open drafts, and the actions: edit, who sees the
 * ranges, a new draft (copy or derive), retire. Desktop first, with a readable summary on a phone.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import AudiencesForm from './AudiencesForm.vue';
import NewDraftForm from './NewDraftForm.vue';
import RangeBar from './RangeBar.vue';
import SimulationSummary from './SimulationSummary.vue';
import StructureForm from './StructureForm.vue';
import type { StructureDetail, VersionRow } from './model';
import { useDrafts, useStructure, useStructures } from './queries';

const props = defineProps<{ structureId: string }>();

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.pay_structures.manage'));
const today = new Date().toISOString().slice(0, 10);
const on = ref(today);
const structure = useStructure(() => props.structureId, on);
const drafts = useDrafts(() => props.structureId);
const all = useStructures();
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const editOpen = ref(false);
const audiencesOpen = ref(false);
const draftOpen = ref(false);

/** The version in force on the date read. */
function inForce(detail: StructureDetail): VersionRow | null {
  return detail.versions.find(version => version.from <= detail.on && (version.to === null || detail.on < version.to)) ?? null;
}

const gradeName = (detail: StructureDetail, id: string) => {
  const grade = detail.grades.find(item => item.id === id);
  return grade ? `${grade.code} · ${grade.name}` : id;
};

function sortedRanges(detail: StructureDetail, version: VersionRow) {
  const order = new Map(detail.grades.map(grade => [grade.id, grade.sort]));
  return [...version.content.ranges].sort((a, b) => (order.get(a.gradeId) ?? 0) - (order.get(b.gradeId) ?? 0));
}

const retire = useHuvelaCommand<{ on: string; reason: string | null }, unknown>('POST', () => `/api/huvela/ui/compensation/structures/${props.structureId}/retire`);

async function refresh() {
  await Promise.all([structure.refresh(), drafts.refresh(), all.refresh()]);
}

const confirm = useImansConfirm();

async function retireToday(name: string, version: number) {
  const confirmed = await confirm({
    title: t('huvela.compensation.structures.structures.retire_confirm.title', { name }),
    description: t('huvela.compensation.structures.structures.retire_confirm.description'),
    confirmLabel: t('huvela.compensation.structures.structures.retire'),
    destructive: true,
  });
  if (!confirmed) return;
  const done = await retire.run({ on: today, reason: null }, { expectedVersion: version });
  if (done) await refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="structure"
    :not-found="{ icon: 'i-lucide-ruler', title: t('huvela.compensation.structures.structures.not_found.title'), description: t('huvela.compensation.structures.structures.not_found.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <section>
          <ImansSectionHeader
            :title="data.structure.name"
            :description="[data.structure.code, data.structure.currency, t(`huvela.compensation.structures.bases.${data.structure.basis}`)].join(' · ')"
            :level="2"
          >
            <template
              v-if="canManage && data.structure.retiredOn === null"
              #actions
            >
              <div class="flex flex-wrap gap-2">
                <UButton
                  :label="t('huvela.compensation.structures.drafts.new')"
                  icon="i-lucide-file-plus"
                  color="primary"
                  @click="draftOpen = true"
                />
                <UButton
                  :label="t('huvela.compensation.structures.audiences.edit')"
                  icon="i-lucide-eye"
                  color="neutral"
                  variant="outline"
                  @click="audiencesOpen = true"
                />
                <UButton
                  :label="t('huvela.compensation.structures.edit')"
                  icon="i-lucide-pencil"
                  color="neutral"
                  variant="outline"
                  @click="editOpen = true"
                />
                <UButton
                  :label="t('huvela.compensation.structures.structures.retire')"
                  icon="i-lucide-archive"
                  color="neutral"
                  variant="outline"
                  :loading="retire.pending"
                  @click="retireToday(data.structure.name, data.structure.version)"
                />
              </div>
            </template>
          </ImansSectionHeader>
          <dl class="grid grid-cols-1 gap-x-6 gap-y-3 text-sm @md:grid-cols-3">
            <div>
              <dt class="text-muted">
                {{ t('huvela.compensation.structures.structures.weekly_hours') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.structure.referenceWeeklyHours }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.compensation.structures.structures.monthly_divisor') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.structure.monthlyDivisor ?? t('huvela.compensation.structures.not_set') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.compensation.structures.structures.payments_per_year') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.structure.paymentsPerYear }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.compensation.structures.structures.measure') }}
              </dt>
              <dd class="text-highlighted">
                {{ t(`huvela.compensation.structures.measures.${data.structure.referenceMeasure}`) }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.compensation.structures.structures.step_enforcement') }}
              </dt>
              <dd class="text-highlighted">
                {{ t(`huvela.compensation.structures.enforcements.${data.structure.stepEnforcement}`) }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.compensation.structures.structures.audiences') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.structure.audiences.map(audience => t(`huvela.compensation.structures.audiences.${audience}`)).join(', ') }}
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.ranges.title')"
            :level="3"
          >
            <template #actions>
              <UFormField
                name="on"
                :label="t('huvela.compensation.structures.as_of')"
              >
                <UInput
                  v-model="on"
                  type="date"
                />
              </UFormField>
            </template>
          </ImansSectionHeader>
          <p
            v-if="!inForce(data)"
            class="text-sm text-muted"
          >
            {{ t('huvela.compensation.structures.ranges.none_on', { date: formatDate(data.on) }) }}
          </p>
          <ul
            v-else
            class="flex flex-col gap-4"
          >
            <li
              v-for="range in sortedRanges(data, inForce(data)!)"
              :key="range.gradeId"
              class="grid grid-cols-1 gap-2 @3xl:grid-cols-[12rem_1fr] @3xl:items-center"
            >
              <span class="font-medium text-highlighted">{{ gradeName(data, range.gradeId) }}</span>
              <RangeBar
                :range="range"
                :currency="data.structure.currency"
              />
            </li>
          </ul>
        </section>

        <section>
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.drafts.title')"
            :level="3"
          />
          <HuvelaRegion
            :query="drafts"
            :empty="{ icon: 'i-lucide-file-pen-line', title: t('huvela.compensation.structures.drafts.empty.title'), description: t('huvela.compensation.structures.drafts.empty.description') }"
          >
            <template #default="{ data: open }">
              <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
                <li
                  v-for="draft in open"
                  :key="draft.id"
                >
                  <NuxtLink
                    :to="`/huvela/compensation/structures/${data.structure.id}/drafts/${draft.id}`"
                    class="flex min-h-16 flex-col justify-center gap-1 p-3"
                  >
                    <span class="font-medium text-highlighted">{{ draft.name }}</span>
                    <span class="text-sm text-muted">{{ t('huvela.compensation.structures.drafts.takes_effect', { date: formatDate(draft.validFrom) }) }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </template>
          </HuvelaRegion>
        </section>

        <section>
          <ImansSectionHeader
            :title="t('huvela.compensation.structures.versions.title')"
            :description="t('huvela.compensation.structures.versions.description')"
            :level="3"
          />
          <ol class="flex flex-col gap-3">
            <li
              v-for="version in [...data.versions].reverse()"
              :key="version.id"
              class="rounded-md border border-default p-3 text-sm"
            >
              <p class="font-medium text-highlighted">
                {{ version.to
                  ? t('huvela.compensation.structures.versions.between', { from: formatDate(version.from), to: formatDate(version.to) })
                  : t('huvela.compensation.structures.versions.since', { from: formatDate(version.from) }) }}
                <UBadge
                  v-if="version.scheduled"
                  :label="t('huvela.compensation.structures.versions.scheduled')"
                  color="neutral"
                  variant="subtle"
                  class="ml-2"
                />
                <UBadge
                  v-if="version.kind === 'correction'"
                  :label="t('huvela.compensation.structures.versions.correction')"
                  color="warning"
                  variant="subtle"
                  class="ml-2"
                />
              </p>
              <p class="text-muted">
                {{ t('huvela.compensation.structures.versions.grade_count', { count: version.content.ranges.length }, version.content.ranges.length) }}
                <template v-if="version.reason">
                  · {{ version.reason }}
                </template>
              </p>
              <SimulationSummary
                v-if="version.simulation"
                :simulation="version.simulation"
              />
            </li>
          </ol>
        </section>

        <StructureForm
          v-model:open="editOpen"
          :structure="data.structure"
          @saved="refresh"
        />
        <AudiencesForm
          v-model:open="audiencesOpen"
          :structure="data.structure"
          @saved="refresh"
        />
        <NewDraftForm
          v-model:open="draftOpen"
          :structure="data.structure"
          :sources="all.data ?? []"
          :today="today"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
