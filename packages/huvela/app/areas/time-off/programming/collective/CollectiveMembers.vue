<script setup lang="ts">
/**
 * The members of a Collective Absence: before it is applied, the preview of what would happen to
 * each (nothing is written); after, what did. Members in, members left out with the pack's reason,
 * and members whose dates were refused, each group a table from `@3xl` and one block per person
 * below it. A member's days, what they hold, the days beyond it under paid leave and the pack's
 * warnings are sentences; members outside the viewer's access are counted, never named.
 */
import { computed } from 'vue';
import { HuvelaTable } from '../../../../kernel/screens';
import { OUTCOME_COLOR, memberGroups } from './logic';
import type { CollectiveMember } from './types';

const props = defineProps<{ members: readonly CollectiveMember[]; hidden: number; preview: boolean }>();

const { t } = useI18n();
const KEY = 'huvela.time_off_collective.members';

const groups = computed(() => memberGroups(props.members));
const sections = computed(() => ([
  { id: 'in', rows: groups.value.in },
  { id: 'out', rows: groups.value.out },
  { id: 'failed', rows: groups.value.failed },
] as const).filter(section => section.rows.length > 0));

const name = (member: CollectiveMember) => member.personName ?? t(`${KEY}.unnamed`);
const outcome = (member: CollectiveMember) => t(`${KEY}.outcomes.${member.outcome}`);
const daysLine = (member: CollectiveMember) => {
  if (member.outcome !== 'include' && member.outcome !== 'included') return member.reason ? t(member.reason) : '—';
  const parts: string[] = [];
  if (member.days !== null) parts.push(t(`${KEY}.days`, { days: member.days }, member.days));
  if (member.entitledDays !== null) parts.push(t(member.proportional ? `${KEY}.held_proportional` : `${KEY}.held`, { days: member.entitledDays }));
  if (member.paidLeaveDays > 0) parts.push(t(`${KEY}.paid_leave`, { days: member.paidLeaveDays }, member.paidLeaveDays));
  return parts.length > 0 ? parts.join(' · ') : t(`${KEY}.no_figures`);
};
const notes = (member: CollectiveMember) => member.warnings.map(warning => t(warning));

const columns = computed(() => [
  { id: 'person', header: t(`${KEY}.columns.person`) },
  { id: 'outcome', header: t(`${KEY}.columns.outcome`) },
  { id: 'days', header: t(`${KEY}.columns.days`) },
  { id: 'notes', header: t(`${KEY}.columns.notes`) },
]);
</script>

<template>
  <div class="@container flex flex-col gap-6">
    <p class="text-muted">
      {{ preview ? t(`${KEY}.preview_intro`) : t(`${KEY}.applied_intro`) }}
    </p>
    <p
      v-if="members.length === 0 && hidden === 0"
      class="text-muted"
    >
      {{ t(`${KEY}.none`) }}
    </p>
    <section
      v-for="section in sections"
      :key="section.id"
      class="flex flex-col gap-2"
    >
      <ImansSectionHeader
        :title="t(`${KEY}.groups.${section.id}${preview ? '_preview' : ''}`, { count: section.rows.length }, section.rows.length)"
        :heading-level="3"
      />
      <HuvelaTable
        :data="section.rows"
        :caption="t(`${KEY}.groups.${section.id}${preview ? '_preview' : ''}`, { count: section.rows.length }, section.rows.length)"
      >
        <template #table>
          <UTable
            :data="[...section.rows]"
            :columns="columns"
            :caption="t(`${KEY}.caption`)"
          >
            <template #person-cell="{ row }">
              <span class="font-medium text-highlighted">{{ name(row.original) }}</span>
            </template>
            <template #outcome-cell="{ row }">
              <UBadge
                :label="outcome(row.original)"
                :color="OUTCOME_COLOR[row.original.outcome]"
                variant="subtle"
              />
            </template>
            <template #days-cell="{ row }">
              <span class="whitespace-normal">{{ daysLine(row.original) }}</span>
            </template>
            <template #notes-cell="{ row }">
              <ul class="flex flex-col gap-1 whitespace-normal">
                <li
                  v-for="(note, index) in notes(row.original)"
                  :key="index"
                  class="text-sm text-warning"
                >
                  {{ note }}
                </li>
              </ul>
            </template>
          </UTable>
        </template>
        <template #card="{ row }">
          <div class="flex flex-col gap-1 py-3">
            <span class="font-medium text-highlighted">{{ name(row) }}</span>
            <UBadge
              class="self-start"
              :label="outcome(row)"
              :color="OUTCOME_COLOR[row.outcome]"
              variant="subtle"
            />
            <span class="text-sm text-default">{{ daysLine(row) }}</span>
            <span
              v-for="(note, index) in notes(row)"
              :key="index"
              class="text-sm text-warning"
            >{{ note }}</span>
          </div>
        </template>
      </HuvelaTable>
    </section>
    <p
      v-if="hidden > 0"
      class="text-sm text-muted"
    >
      {{ t(`${KEY}.hidden`, { count: hidden }, hidden) }}
    </p>
  </div>
</template>
