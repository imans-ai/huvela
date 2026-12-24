<script setup lang="ts">
/**
 * The body of the schedules page (`/huvela/time/schedules`): Work Schedules, Shift Templates and
 * Crews, each listed with what a planner needs to tell them apart, and created or edited in a
 * slideover. The standard schedule a hire falls back to is named from copy and cannot be switched off.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import CrewForm from './CrewForm.vue';
import ScheduleForm from './ScheduleForm.vue';
import TemplateForm from './TemplateForm.vue';
import { useWorkingTimeCatalogue } from './queries';
import { type CrewView, type ScheduleView, type ShiftTemplateView, hoursOf } from './types';

const { t } = useI18n();
const KEY = 'huvela.worktime.arrangements';
const catalogue = useWorkingTimeCatalogue();
const today = new Date().toISOString().slice(0, 10);

const scheduleOpen = ref(false);
const templateOpen = ref(false);
const crewOpen = ref(false);
const editingSchedule = ref<ScheduleView | null>(null);
const editingTemplate = ref<ShiftTemplateView | null>(null);
const editingCrew = ref<CrewView | null>(null);

const scheduleName = (row: ScheduleView) => (row.builtin ? t(`${KEY}.builtin.${row.builtin}`) : row.name);
const cycleText = (row: ScheduleView) => (row.kind === 'pattern'
  ? row.cycle.map(day => day.templateName ?? t(`${KEY}.schedules.rest_short`)).join(' · ')
  : t(`${KEY}.schedule_kinds.${row.kind}`));

const scheduleColumns = computed(() => [
  { accessorKey: 'name', header: t(`${KEY}.fields.name`) },
  { accessorKey: 'kind', header: t(`${KEY}.fields.schedule_kind`) },
  { accessorKey: 'weeklySeconds', header: t(`${KEY}.fields.weekly_hours`) },
  { accessorKey: 'cycle', header: t(`${KEY}.fields.cycle`) },
  { id: 'actions', header: '' },
]);
const templateColumns = computed(() => [
  { accessorKey: 'name', header: t(`${KEY}.fields.name`) },
  { accessorKey: 'contractualSeconds', header: t(`${KEY}.fields.contractual`) },
  { accessorKey: 'number', header: t(`${KEY}.fields.version`) },
  { id: 'actions', header: '' },
]);
const crewColumns = computed(() => [
  { accessorKey: 'name', header: t(`${KEY}.fields.name`) },
  { accessorKey: 'establishmentName', header: t(`${KEY}.fields.establishment`) },
  { accessorKey: 'anchorDate', header: t(`${KEY}.fields.anchor_date`) },
  { id: 'actions', header: '' },
]);

function openSchedule(row: ScheduleView | null) {
  editingSchedule.value = row;
  scheduleOpen.value = true;
}
function openTemplate(row: ShiftTemplateView | null) {
  editingTemplate.value = row;
  templateOpen.value = true;
}
function openCrew(row: CrewView | null) {
  editingCrew.value = row;
  crewOpen.value = true;
}

const empty = computed(() => ({ icon: 'i-lucide-calendar-cog', title: t(`${KEY}.page.empty_title`), description: t(`${KEY}.page.empty_description`) }));
</script>

<template>
  <HuvelaRegion
    :query="catalogue"
    :empty="empty"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t(`${KEY}.page.schedules`)"
            :description="t(`${KEY}.page.schedules_description`)"
            :level="2"
          >
            <template #actions>
              <UButton
                icon="i-lucide-plus"
                :label="t(`${KEY}.schedules.create_title`)"
                @click="openSchedule(null)"
              />
            </template>
          </ImansSectionHeader>
          <HuvelaTable
            :data="data.schedules"
            :caption="t(`${KEY}.page.schedules`)"
          >
            <template #table>
              <UTable
                :data="data.schedules"
                :columns="scheduleColumns"
                :caption="t(`${KEY}.page.schedules`)"
              >
                <template #name-cell="{ row }">
                  <span class="text-highlighted">{{ scheduleName(row.original) }}</span>
                  <span
                    v-if="!row.original.active"
                    class="ms-2 text-muted"
                  >{{ t(`${KEY}.page.inactive`) }}</span>
                </template>
                <template #kind-cell="{ row }">
                  {{ t(`${KEY}.schedule_kinds.${row.original.kind}`) }}
                </template>
                <template #weeklySeconds-cell="{ row }">
                  {{ hoursOf(row.original.weeklySeconds) }}
                </template>
                <template #cycle-cell="{ row }">
                  <span class="text-muted">{{ cycleText(row.original) }}</span>
                </template>
                <template #actions-cell="{ row }">
                  <ImansIconButton
                    icon="i-lucide-pencil"
                    :label="t(`${KEY}.page.edit`, { name: row.original.name })"
                    @click="openSchedule(row.original)"
                  />
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex items-start justify-between gap-2">
                <div class="flex flex-col gap-1">
                  <span class="text-highlighted">{{ scheduleName(row) }}</span>
                  <span class="text-sm text-muted">{{ t(`${KEY}.schedule_kinds.${row.kind}`) }} · {{ hoursOf(row.weeklySeconds) }}</span>
                  <span class="text-sm text-muted">{{ cycleText(row) }}</span>
                </div>
                <ImansIconButton
                  icon="i-lucide-pencil"
                  :label="t(`${KEY}.page.edit`, { name: row.name })"
                  @click="openSchedule(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t(`${KEY}.page.templates`)"
            :description="t(`${KEY}.page.templates_description`)"
            :level="2"
          >
            <template #actions>
              <UButton
                icon="i-lucide-plus"
                :label="t(`${KEY}.templates.create_title`)"
                @click="openTemplate(null)"
              />
            </template>
          </ImansSectionHeader>
          <HuvelaTable
            :data="data.templates"
            :caption="t(`${KEY}.page.templates`)"
          >
            <template #table>
              <UTable
                :data="data.templates"
                :columns="templateColumns"
                :caption="t(`${KEY}.page.templates`)"
              >
                <template #contractualSeconds-cell="{ row }">
                  {{ hoursOf(row.original.contractualSeconds) }}
                </template>
                <template #actions-cell="{ row }">
                  <ImansIconButton
                    icon="i-lucide-pencil"
                    :label="t(`${KEY}.page.edit`, { name: row.original.name })"
                    @click="openTemplate(row.original)"
                  />
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex items-start justify-between gap-2">
                <div class="flex flex-col gap-1">
                  <span class="text-highlighted">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ hoursOf(row.contractualSeconds) }}</span>
                </div>
                <ImansIconButton
                  icon="i-lucide-pencil"
                  :label="t(`${KEY}.page.edit`, { name: row.name })"
                  @click="openTemplate(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t(`${KEY}.page.crews`)"
            :description="t(`${KEY}.page.crews_description`)"
            :level="2"
          >
            <template #actions>
              <UButton
                icon="i-lucide-plus"
                :label="t(`${KEY}.crews.create_title`)"
                @click="openCrew(null)"
              />
            </template>
          </ImansSectionHeader>
          <p
            v-if="data.crews.length === 0"
            class="text-muted"
          >
            {{ t(`${KEY}.page.no_crews`) }}
          </p>
          <HuvelaTable
            v-else
            :data="data.crews"
            :caption="t(`${KEY}.page.crews`)"
          >
            <template #table>
              <UTable
                :data="data.crews"
                :columns="crewColumns"
                :caption="t(`${KEY}.page.crews`)"
              >
                <template #actions-cell="{ row }">
                  <ImansIconButton
                    icon="i-lucide-pencil"
                    :label="t(`${KEY}.page.edit`, { name: row.original.name })"
                    @click="openCrew(row.original)"
                  />
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex items-start justify-between gap-2">
                <div class="flex flex-col gap-1">
                  <span class="text-highlighted">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ row.establishmentName ?? '—' }} · {{ row.anchorDate }}</span>
                </div>
                <ImansIconButton
                  icon="i-lucide-pencil"
                  :label="t(`${KEY}.page.edit`, { name: row.name })"
                  @click="openCrew(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </section>

        <ScheduleForm
          v-model:open="scheduleOpen"
          :schedule="editingSchedule"
          :templates="data.templates"
          @saved="catalogue.refresh()"
        />
        <TemplateForm
          v-model:open="templateOpen"
          :template="editingTemplate"
          @saved="catalogue.refresh()"
        />
        <CrewForm
          v-model:open="crewOpen"
          :crew="editingCrew"
          :today="today"
          @saved="catalogue.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
