<script setup lang="ts">
/**
 * Where a relationship sits, on the Employment tab of the Person Record: where the person works,
 * their unit, Job and Function, how their cost is split, and whom they report to. Each block shows
 * what holds today, what is scheduled to change and, folded, what held before. For a draft it shows
 * what the hire proposes. A group the viewer may not read is left out. Changing these facts after
 * the hire is a Movement. Props as every Employment section.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { usePlacement } from './queries';
import {
  type AssignmentValue, type CostAllocationValue, type PlacementEntry, type PlacementGroupView, type ReportingLineValue, type WorkSettingValue, refLabel, sharePercent,
} from './types';

const props = defineProps<{ personId: string; relationshipId: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const placement = usePlacement(() => props.personId);
const relationship = computed(() => placement.data?.relationships.find(item => item.id === props.relationshipId) ?? null);
const gone = computed(() => t('huvela.people.relationships_placement.gone'));

const workSettingLines = (value: WorkSettingValue) => [
  refLabel(value.establishment, gone.value),
  ...(value.workLocation ? [refLabel(value.workLocation, gone.value)] : []),
  t(`huvela.people.relationships_placement.arrangements.${value.arrangement}`),
];
const assignmentLines = (value: AssignmentValue) => [
  t('huvela.people.relationships_placement.lines.unit', { unit: refLabel(value.unit, gone.value) }),
  t('huvela.people.relationships_placement.lines.job', { job: refLabel(value.job, gone.value) }),
  ...(value.function ? [t('huvela.people.relationships_placement.lines.function', { job: refLabel(value.function, gone.value) })] : []),
];
const allocationLines = (value: CostAllocationValue) => value.shares.map(row => t('huvela.people.relationships_placement.lines.share', {
  centre: [row.costCentre.code, row.costCentre.label].filter(Boolean).join(' · ') || gone.value,
  share: sharePercent(row.share, locale.value),
}));
const reportingLines = (value: ReportingLineValue) => [
  value.mode === 'explicit' && value.manager
    ? t('huvela.people.relationships_placement.lines.manager', { name: refLabel(value.manager, gone.value) })
    : t('huvela.people.relationships_placement.lines.unit_head'),
  ...(value.dottedLines.length > 0
    ? [t('huvela.people.relationships_placement.lines.dotted', { names: value.dottedLines.map(ref => refLabel(ref, gone.value)).join(', ') })]
    : []),
];

const period = (from: string, to: string | null) => (to
  ? t('huvela.people.relationships_placement.period.between', { from: format.date(from), to: format.date(to) })
  : t('huvela.people.relationships_placement.period.since', { from: format.date(from) }));

interface Block {
  readonly key: string;
  readonly title: string;
  readonly current: readonly string[] | null;
  readonly since: string | null;
  readonly upcoming: readonly { readonly rowId: string; readonly when: string; readonly lines: readonly string[] }[];
  readonly past: readonly { readonly rowId: string; readonly when: string; readonly lines: readonly string[]; readonly note: string | null }[];
}

function block<V>(key: string, group: PlacementGroupView<V> | undefined, lines: (value: V) => string[]): Block | null {
  if (!group) return null;
  const note = (entry: PlacementEntry<V>) => [t(`huvela.people.relationships_placement.row_kinds.${entry.kind}`), entry.reason].filter(Boolean).join(' · ');
  return {
    key,
    title: t(`huvela.people.relationships_placement.titles.${key}`),
    current: group.current ? lines(group.current.value) : null,
    since: group.current ? period(group.current.from, null) : null,
    upcoming: group.upcoming.map(entry => ({ rowId: entry.rowId, when: t('huvela.people.relationships_placement.from', { date: format.date(entry.from) }), lines: lines(entry.value) })),
    past: group.past.map(entry => ({ rowId: entry.rowId, when: period(entry.from, entry.to), lines: lines(entry.value), note: note(entry) || null })),
  };
}

const blocks = computed<Block[]>(() => {
  const item = relationship.value;
  if (!item) return [];
  return [
    block('work_setting', item.workSetting, workSettingLines),
    block('assignment', item.assignment, assignmentLines),
    block('cost_allocation', item.costAllocation, allocationLines),
    block('reporting_line', item.reportingLine, reportingLines),
  ].filter((entry): entry is Block => entry !== null);
});

const proposed = computed(() => {
  const draft = relationship.value?.draft;
  if (!draft) return [];
  const notProposed = [t('huvela.people.relationships_placement.not_proposed')];
  const rows: { key: string; lines: string[] }[] = [];
  if (draft.workSetting !== undefined) rows.push({ key: 'work_setting', lines: draft.workSetting ? workSettingLines(draft.workSetting) : notProposed });
  if (draft.assignment !== undefined) rows.push({ key: 'assignment', lines: draft.assignment ? assignmentLines(draft.assignment) : notProposed });
  if (draft.costAllocation !== undefined) rows.push({ key: 'cost_allocation', lines: draft.costAllocation ? allocationLines(draft.costAllocation) : [t('huvela.people.relationships_placement.allocation.unit_default')] });
  if (draft.reportingLine !== undefined) rows.push({ key: 'reporting_line', lines: draft.reportingLine ? reportingLines(draft.reportingLine) : notProposed });
  return rows.map(entry => ({ key: entry.key, title: t(`huvela.people.relationships_placement.titles.${entry.key}`), lines: entry.lines }));
});
</script>

<template>
  <section
    class="flex flex-col gap-4"
    :aria-label="t('huvela.people.relationships_placement.title')"
  >
    <ImansSectionHeader
      :title="t('huvela.people.relationships_placement.title')"
      :description="t('huvela.people.relationships_placement.description')"
    />
    <HuvelaRegion :query="placement">
      <template #default>
        <div
          v-if="relationship?.draft"
          class="flex flex-col gap-3 rounded-md border border-default p-4"
        >
          <p class="text-sm text-muted">
            {{ t('huvela.people.relationships_placement.draft_note') }}
          </p>
          <dl class="grid gap-x-6 @3xl:grid-cols-2">
            <div
              v-for="item in proposed"
              :key="item.key"
              class="flex flex-col gap-1 border-b border-default py-3"
            >
              <dt class="text-sm text-muted">
                {{ item.title }}
              </dt>
              <dd
                v-for="(line, index) in item.lines"
                :key="index"
                class="text-highlighted"
              >
                {{ line }}
              </dd>
            </div>
          </dl>
        </div>
        <div
          v-else-if="blocks.length > 0"
          class="grid gap-4 @3xl:grid-cols-2"
        >
          <article
            v-for="item in blocks"
            :key="item.key"
            class="flex flex-col gap-2 rounded-md border border-default p-4"
          >
            <h3 class="text-sm font-medium text-highlighted">
              {{ item.title }}
            </h3>
            <template v-if="item.current">
              <p
                v-for="(line, index) in item.current"
                :key="index"
                class="text-highlighted"
              >
                {{ line }}
              </p>
              <p class="text-sm text-muted">
                {{ item.since }}
              </p>
            </template>
            <p
              v-else
              class="text-muted"
            >
              {{ t('huvela.people.relationships_placement.not_recorded') }}
            </p>
            <div
              v-if="item.upcoming.length > 0"
              class="flex flex-col gap-2 border-t border-default pt-2"
            >
              <p class="text-sm font-medium text-highlighted">
                {{ t('huvela.people.relationships_placement.upcoming') }}
              </p>
              <div
                v-for="entry in item.upcoming"
                :key="entry.rowId"
                class="flex flex-col gap-1"
              >
                <UBadge
                  :label="entry.when"
                  color="info"
                  variant="subtle"
                  class="self-start"
                />
                <span class="text-sm text-highlighted">{{ entry.lines.join(' · ') }}</span>
              </div>
            </div>
            <details v-if="item.past.length > 0">
              <summary class="cursor-pointer text-sm font-medium text-highlighted">
                {{ t('huvela.people.relationships_placement.history', { count: item.past.length }) }}
              </summary>
              <ol class="mt-2 flex flex-col">
                <li
                  v-for="entry in item.past"
                  :key="entry.rowId"
                  class="flex flex-col gap-1 border-b border-default py-2 last:border-b-0"
                >
                  <span class="text-highlighted">{{ entry.lines.join(' · ') }}</span>
                  <span class="text-sm text-muted">{{ entry.when }}<template v-if="entry.note"> · {{ entry.note }}</template></span>
                </li>
              </ol>
            </details>
          </article>
        </div>
        <p
          v-else
          class="text-muted"
        >
          {{ t('huvela.people.relationships_placement.nothing_visible') }}
        </p>
      </template>
    </HuvelaRegion>
  </section>
</template>
