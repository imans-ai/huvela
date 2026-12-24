<script setup lang="ts">
/**
 * The grades page body (`/huvela/compensation/grades`): the Pay Grades, every Job with its grade
 * (for the Organization and per Legal Entity) and the evaluation evidence, the two first-run
 * shortcuts, and the Pay Plan records. Editing needs `huvela.pay_structures.manage`.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand } from '../../../kernel/screens';
import GradeForm from './GradeForm.vue';
import MappingForm from './MappingForm.vue';
import PayPlanForm from './PayPlanForm.vue';
import type { GradeMappings, GradeRow, MappingReading, PayPlanRow } from './model';
import { useGradeMappings, useGrades, usePayPlans, useStructures } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.pay_structures.manage'));
const today = new Date().toISOString().slice(0, 10);
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const grades = useGrades({ includeInactive: true });
const mappings = useGradeMappings();
const plans = usePayPlans();
const structures = useStructures();
const nextSort = computed(() => (grades.data ?? []).reduce((max, grade) => Math.max(max, grade.sort), 0) + 10);

const gradeOpen = ref(false);
const editingGrade = ref<GradeRow | null>(null);
const mappingOpen = ref(false);
const mappingJob = ref<{ jobId: string; jobTitle: string } | null>(null);
const editingMapping = ref<MappingReading | null>(null);
const planOpen = ref(false);
const editingPlan = ref<PayPlanRow | null>(null);

function openGrade(grade: GradeRow | null) {
  editingGrade.value = grade;
  gradeOpen.value = true;
}

function openMapping(row: GradeMappings['rows'][number], mapping: MappingReading | null) {
  mappingJob.value = { jobId: row.jobId, jobTitle: row.jobTitle };
  editingMapping.value = mapping;
  mappingOpen.value = true;
}

function openPlan(plan: PayPlanRow | null) {
  editingPlan.value = plan;
  planOpen.value = true;
}

const shortcut = useHuvelaCommand<{ shortcut: 'per_level' | 'per_job'; validFrom: string }, { grades: number; mappings: number }>('POST', '/api/huvela/ui/compensation/grade-shortcut');

async function runShortcut(kind: 'per_level' | 'per_job') {
  const done = await shortcut.run({ shortcut: kind, validFrom: today }, { idempotencyKey: `compensation-shortcut:${globalThis.crypto.randomUUID()}` });
  if (done) await refreshAll();
}

async function refreshAll() {
  await Promise.all([grades.refresh(), mappings.refresh(), plans.refresh()]);
}

const mappingLabel = (mapping: MappingReading) => [
  mapping.gradeCode ?? t('huvela.compensation.structures.mappings.no_grade'),
  t(`huvela.compensation.structures.mappings.methods.${mapping.method}`),
  mapping.result,
].filter(Boolean).join(' · ');

const gradeColumns = computed(() => [
  { accessorKey: 'code', header: t('huvela.compensation.structures.fields.code') },
  { accessorKey: 'name', header: t('huvela.compensation.structures.fields.name') },
  { accessorKey: 'jobCount', header: t('huvela.compensation.structures.grades.jobs') },
  { id: 'status', header: t('huvela.compensation.structures.fields.status') },
  { id: 'actions', header: '' },
]);
const mappingColumns = computed(() => [
  { accessorKey: 'jobTitle', header: t('huvela.compensation.structures.mappings.job') },
  { accessorKey: 'levelName', header: t('huvela.compensation.structures.mappings.level') },
  { id: 'organization', header: t('huvela.compensation.structures.mappings.whole_organization') },
  { id: 'entities', header: t('huvela.compensation.structures.mappings.by_entity') },
  { id: 'actions', header: '' },
]);
</script>

<template>
  <div class="flex flex-col gap-10">
    <section>
      <ImansSectionHeader
        :title="t('huvela.compensation.structures.grades.title')"
        :description="t('huvela.compensation.structures.grades.description')"
        :level="2"
      >
        <template
          v-if="canManage"
          #actions
        >
          <div class="flex flex-wrap gap-2">
            <UButton
              :label="t('huvela.compensation.structures.grades.new')"
              icon="i-lucide-plus"
              color="primary"
              @click="openGrade(null)"
            />
          </div>
        </template>
      </ImansSectionHeader>
      <HuvelaRegion
        :query="grades"
        :empty="{ icon: 'i-lucide-layers', title: t('huvela.compensation.structures.grades.empty.title'), description: t('huvela.compensation.structures.grades.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t('huvela.compensation.structures.grades.title')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="gradeColumns"
                :caption="t('huvela.compensation.structures.grades.title')"
              >
                <template #status-cell="{ row }">
                  <UBadge
                    :label="row.original.active ? t('huvela.compensation.structures.active') : t('huvela.compensation.structures.inactive')"
                    :color="row.original.active ? 'success' : 'neutral'"
                    variant="subtle"
                  />
                </template>
                <template #actions-cell="{ row }">
                  <div
                    v-if="canManage"
                    class="flex justify-end"
                  >
                    <UButton
                      :label="t('huvela.compensation.structures.edit')"
                      :aria-label="t('huvela.compensation.structures.edit_named', { name: row.original.name })"
                      color="neutral"
                      variant="outline"
                      @click="openGrade(row.original)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex items-center gap-3">
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="font-medium text-highlighted">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.compensation.structures.code_line', { code: row.code }) }} · {{ t('huvela.compensation.structures.grades.job_count', { count: row.jobCount }, row.jobCount) }}</span>
                </div>
                <UButton
                  v-if="canManage"
                  :label="t('huvela.compensation.structures.edit')"
                  :aria-label="t('huvela.compensation.structures.edit_named', { name: row.name })"
                  color="neutral"
                  variant="outline"
                  @click="openGrade(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </section>

    <section>
      <ImansSectionHeader
        :title="t('huvela.compensation.structures.mappings.title')"
        :description="t('huvela.compensation.structures.mappings.description')"
        :level="2"
      >
        <template
          v-if="canManage"
          #actions
        >
          <div class="flex flex-wrap gap-2">
            <UButton
              :label="t('huvela.compensation.structures.mappings.shortcut_per_level')"
              color="neutral"
              variant="outline"
              :loading="shortcut.pending"
              @click="runShortcut('per_level')"
            />
            <UButton
              :label="t('huvela.compensation.structures.mappings.shortcut_per_job')"
              color="neutral"
              variant="outline"
              :loading="shortcut.pending"
              @click="runShortcut('per_job')"
            />
          </div>
        </template>
      </ImansSectionHeader>
      <UAlert
        v-if="shortcut.message"
        color="error"
        variant="subtle"
        class="mb-4"
        :description="shortcut.message"
      />
      <HuvelaRegion
        :query="mappings"
        :empty="{ icon: 'i-lucide-briefcase', title: t('huvela.compensation.structures.mappings.empty.title'), description: t('huvela.compensation.structures.mappings.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.rows"
            :caption="t('huvela.compensation.structures.mappings.title')"
          >
            <template #table>
              <UTable
                :data="[...data.rows]"
                :columns="mappingColumns"
                :caption="t('huvela.compensation.structures.mappings.title')"
              >
                <template #levelName-cell="{ row }">
                  {{ row.original.levelName ?? '' }}
                </template>
                <template #organization-cell="{ row }">
                  <template
                    v-for="mapping in row.original.mappings.filter(item => item.legalEntityId === null)"
                    :key="mapping.mappingId"
                  >
                    <UButton
                      v-if="canManage"
                      :label="mappingLabel(mapping)"
                      color="neutral"
                      variant="link"
                      @click="openMapping(row.original, mapping)"
                    />
                    <span v-else>{{ mappingLabel(mapping) }}</span>
                  </template>
                  <span
                    v-if="!row.original.mappings.some(item => item.legalEntityId === null)"
                    class="text-muted"
                  >
                    {{ t('huvela.compensation.structures.mappings.unmapped') }}
                  </span>
                </template>
                <template #entities-cell="{ row }">
                  <span class="text-sm text-muted">
                    {{ t('huvela.compensation.structures.mappings.entity_count', { count: row.original.mappings.filter(item => item.legalEntityId !== null).length }, row.original.mappings.filter(item => item.legalEntityId !== null).length) }}
                  </span>
                </template>
                <template #actions-cell="{ row }">
                  <div
                    v-if="canManage"
                    class="flex justify-end"
                  >
                    <UButton
                      :label="t('huvela.compensation.structures.mappings.map')"
                      :aria-label="t('huvela.compensation.structures.mappings.map_named', { job: row.original.jobTitle })"
                      color="neutral"
                      variant="outline"
                      @click="openMapping(row.original, null)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">{{ row.jobTitle }}</span>
                <span class="text-sm text-muted">
                  {{ row.mappings.length > 0 ? row.mappings.map(mappingLabel).join('; ') : t('huvela.compensation.structures.mappings.unmapped') }}
                </span>
                <div v-if="canManage">
                  <UButton
                    :label="t('huvela.compensation.structures.mappings.map')"
                    :aria-label="t('huvela.compensation.structures.mappings.map_named', { job: row.jobTitle })"
                    color="neutral"
                    variant="outline"
                    @click="openMapping(row, row.mappings.find(item => item.legalEntityId === null) ?? null)"
                  />
                </div>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </section>

    <section>
      <ImansSectionHeader
        :title="t('huvela.compensation.structures.pay_plans.title')"
        :description="t('huvela.compensation.structures.pay_plans.description')"
        :level="2"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.compensation.structures.pay_plans.new')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="openPlan(null)"
          />
        </template>
      </ImansSectionHeader>
      <HuvelaRegion
        :query="plans"
        :empty="{ icon: 'i-lucide-scroll-text', title: t('huvela.compensation.structures.pay_plans.empty.title'), description: t('huvela.compensation.structures.pay_plans.empty.description') }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
            <li
              v-for="plan in data"
              :key="plan.id"
              class="flex min-h-16 flex-col gap-2 p-3 @md:flex-row @md:items-center"
            >
              <div class="flex min-w-0 flex-1 flex-col">
                <span class="font-medium text-highlighted">{{ plan.name }}</span>
                <span class="text-sm text-muted">
                  {{ [
                    t(`huvela.compensation.structures.pay_plans.instruments.${plan.instrument}`),
                    t('huvela.compensation.structures.pay_plans.adopted_line', { date: formatDate(plan.adoptedOn) }),
                    t(`huvela.compensation.structures.pay_plans.criteria.${plan.promotionCriteria}`),
                    plan.structures.map(structure => structure.code).join(', '),
                  ].filter(Boolean).join(' · ') }}
                </span>
                <span class="text-xs text-muted">{{ t('huvela.compensation.structures.pay_plans.evidence_note') }}</span>
              </div>
              <UBadge
                v-if="plan.visibleToEmployees"
                :label="t('huvela.compensation.structures.pay_plans.visible_badge')"
                color="neutral"
                variant="subtle"
              />
              <UButton
                v-if="canManage"
                :label="t('huvela.compensation.structures.edit')"
                :aria-label="t('huvela.compensation.structures.edit_named', { name: plan.name })"
                color="neutral"
                variant="outline"
                @click="openPlan(plan)"
              />
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>

    <GradeForm
      v-model:open="gradeOpen"
      :grade="editingGrade"
      :next-sort="nextSort"
      :today="today"
      @saved="refreshAll"
    />
    <MappingForm
      v-model:open="mappingOpen"
      :job="mappingJob"
      :mapping="editingMapping"
      :grades="grades.data ?? []"
      :today="today"
      @saved="refreshAll"
    />
    <PayPlanForm
      v-model:open="planOpen"
      :plan="editingPlan"
      :structures="structures.data ?? []"
      :today="today"
      @saved="refreshAll"
    />
  </div>
</template>
