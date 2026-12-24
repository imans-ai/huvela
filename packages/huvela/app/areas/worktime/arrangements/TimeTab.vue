<script setup lang="ts">
/**
 * The Person Record's "Time" tab: for each relationship that tracks time, the Working-time
 * Arrangement in force, this week's Expected Days, what the Country Pack warns about the
 * Arrangement, and the Arrangement's history. The Arrangement changes only by a Movement (the
 * Employment tab). Contract of a tab component: prop `record`.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import type { PersonRecord } from '../../people';
import { useTimeTab } from './queries';
import { type ArrangementEntry, type ExpectedDayView, hoursOf, wallTimeOf } from './types';

const props = defineProps<{ record: PersonRecord }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.arrangements';
const tab = useTimeTab(() => props.record.person.id);

const dayLabel = (date: string) => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
const periodLabel = (from: string, to: string | null) => (to ? t(`${KEY}.tab.period`, { from, to }) : t(`${KEY}.tab.since`, { from }));

function expectedLabel(day: ExpectedDayView): string {
  if (day.state === 'unknown') return t(`${KEY}.unknown_reasons.${day.reason ?? 'no_arrangement'}`);
  if (day.kind !== 'work') return t(`${KEY}.expected_kinds.${day.kind}`);
  const work = day.segments.filter(segment => segment.kind === 'work');
  const span = work.length > 0 ? `${wallTimeOf(work[0]!.from, day.zone, locale.value)}–${wallTimeOf(work.at(-1)!.to, day.zone, locale.value)}` : '';
  return [span, hoursOf(day.contractualSeconds)].filter(Boolean).join(' · ');
}

const scheduleLabel = (entry: ArrangementEntry) => (entry.scheduleBuiltin ? t(`${KEY}.builtin.${entry.scheduleBuiltin}`) : entry.scheduleName ?? '—');
const WARNING_COLORS = { block: 'error', warn: 'warning', info: 'info' } as const;
const WARNING_ICONS = { block: 'i-lucide-octagon-alert', warn: 'i-lucide-triangle-alert', info: 'i-lucide-info' } as const;

const empty = computed(() => ({ icon: 'i-lucide-clock', title: t(`${KEY}.tab.empty_title`), description: t(`${KEY}.tab.empty_description`) }));
</script>

<template>
  <HuvelaRegion
    :query="tab"
    :empty="empty"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section
          v-for="relationship in data.relationships"
          :key="relationship.relationshipId"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader
            :title="relationship.registrationNumber ? t(`${KEY}.tab.relationship`, { number: relationship.registrationNumber }) : t(`${KEY}.tab.relationship_unnumbered`)"
            :level="2"
          />
          <UAlert
            v-for="warning in relationship.warnings"
            :key="warning.code"
            :color="WARNING_COLORS[warning.severity]"
            variant="subtle"
            :icon="WARNING_ICONS[warning.severity]"
            :title="t(`${KEY}.findings.${warning.code}`, warning.params)"
          />
          <UCard v-if="relationship.current">
            <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <div>
                <dt class="text-sm text-muted">
                  {{ t(`${KEY}.fields.schedule`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ scheduleLabel(relationship.current) }}
                  <span
                    v-if="relationship.current.weeklySeconds !== null"
                    class="text-muted"
                  >· {{ t(`${KEY}.step.per_week`, { hours: hoursOf(relationship.current.weeklySeconds) }) }}</span>
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t(`${KEY}.fields.control_mode`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ t(`${KEY}.control_modes.${relationship.current.controlMode}`) }}
                  <span
                    v-if="relationship.current.controlMode !== 'punch' && !relationship.current.hasControlBasis"
                    class="text-warning"
                  >· {{ t(`${KEY}.tab.no_basis`) }}</span>
                </dd>
              </div>
              <div v-if="relationship.current.crewName">
                <dt class="text-sm text-muted">
                  {{ t(`${KEY}.fields.crew`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ relationship.current.crewName }}
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t(`${KEY}.tab.in_force`) }}
                </dt>
                <dd class="text-highlighted">
                  {{ periodLabel(relationship.current.from, relationship.current.to) }}
                </dd>
              </div>
            </dl>
          </UCard>
          <p
            v-else
            class="text-muted"
          >
            {{ t(`${KEY}.tab.no_arrangement`) }}
          </p>

          <div class="flex flex-col gap-2">
            <h3 class="text-sm font-medium text-highlighted">
              {{ t(`${KEY}.tab.this_week`) }}
            </h3>
            <ul class="flex flex-col">
              <li
                v-for="day in relationship.week"
                :key="day.date"
                class="flex flex-wrap justify-between gap-2 border-b border-default py-2 last:border-b-0"
              >
                <span class="text-highlighted">{{ dayLabel(day.date) }}</span>
                <span class="text-muted">{{ expectedLabel(day) }}</span>
              </li>
            </ul>
          </div>

          <div
            v-if="relationship.history.length > 1"
            class="flex flex-col gap-2"
          >
            <h3 class="text-sm font-medium text-highlighted">
              {{ t(`${KEY}.tab.history`) }}
            </h3>
            <ul class="flex flex-col">
              <li
                v-for="entry in relationship.history"
                :key="entry.rowId"
                class="flex flex-col gap-1 border-b border-default py-2 last:border-b-0"
              >
                <span class="text-highlighted">{{ scheduleLabel(entry) }} · {{ t(`${KEY}.control_modes.${entry.controlMode}`) }}</span>
                <span class="text-sm text-muted">{{ periodLabel(entry.from, entry.to) }}</span>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
