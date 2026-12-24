<script setup lang="ts">
/**
 * The worker's roster: their days of four weeks, one large row each, with the planned times,
 * whether a published roster planned the day and whether it changed late; and, when the Crew shows
 * it to its members, the Crew's published roster: names, shift codes and "unavailable" without a
 * reason. Nothing else about a colleague.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { wallTimeOf } from '../arrangements';
import { shiftDate } from './grid';
import { useMyRoster } from './queries';
import type { MyRosterDay, MyRosterRelationship } from './types';

const props = defineProps<{ today: string }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters.mine';
const PAGE_DAYS = 28;
const from = ref(props.today);
const query = useMyRoster(() => ({ from: from.value, to: shiftDate(from.value, PAGE_DAYS - 1) }));

const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }));
const shortFormat = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: 'numeric', timeZone: 'UTC' }));
const dayLabel = (date: string) => dayFormat.value.format(new Date(`${date}T00:00:00Z`));
const shortLabel = (date: string) => shortFormat.value.format(new Date(`${date}T00:00:00Z`));

function times(day: MyRosterDay): string {
  const shown = day.segments.filter(segment => segment.kind !== 'break');
  const first = shown[0];
  const last = shown[shown.length - 1];
  if (!first || !last) return '';
  return `${wallTimeOf(first.from, day.zone, locale.value)} – ${wallTimeOf(last.to, day.zone, locale.value)}`;
}

function kindOf(day: MyRosterDay): string {
  if (day.state === 'unknown') return t(`${KEY}.kinds.unknown`);
  if (day.segments.length > 0 && day.segments.every(segment => segment.kind === 'standby')) return t(`${KEY}.kinds.standby`);
  return t(`${KEY}.kinds.${day.kind}`);
}

const ICON: Readonly<Record<MyRosterDay['kind'], string>> = { work: 'i-lucide-briefcase', rest: 'i-lucide-moon', holiday: 'i-lucide-party-popper', open: 'i-lucide-clock' };

const empty = computed(() => ({ icon: 'i-lucide-calendar-range', title: t(`${KEY}.empty_title`), description: t(`${KEY}.empty_description`) }));
const crewDays = (relationship: MyRosterRelationship) => relationship.crew?.rows[0]?.cells.map(cell => cell.date) ?? [];
const cellText = (cell: { code: string | null; kind: string | null; unavailable: boolean }) => {
  if (cell.unavailable) return t(`${KEY}.unavailable`);
  if (cell.kind === 'rest') return t('huvela.worktime.rosters.kinds.rest_short');
  if (cell.kind === 'standby' && !cell.code) return t('huvela.worktime.rosters.kinds.standby_short');
  return cell.code ?? '—';
};
</script>

<template>
  <div class="@container flex flex-col gap-4">
    <div class="flex items-center gap-2">
      <ImansIconButton
        icon="i-lucide-chevron-left"
        :label="t(`${KEY}.previous`)"
        @click="from = shiftDate(from, -PAGE_DAYS)"
      />
      <UButton
        variant="outline"
        color="neutral"
        :disabled="from === today"
        @click="from = today"
      >
        {{ t(`${KEY}.today`) }}
      </UButton>
      <ImansIconButton
        icon="i-lucide-chevron-right"
        :label="t(`${KEY}.next`)"
        @click="from = shiftDate(from, PAGE_DAYS)"
      />
    </div>
    <HuvelaRegion
      :query="query"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section
            v-for="relationship in data.relationships"
            :key="relationship.relationshipId"
            class="flex flex-col gap-6"
          >
            <ul
              class="flex flex-col gap-2"
              :aria-label="t(`${KEY}.days`)"
            >
              <li
                v-for="day in relationship.days"
                :key="day.date"
                class="flex min-h-16 items-center justify-between gap-4 rounded-md border border-default px-4 py-2"
                :class="day.date === today ? 'border-primary' : ''"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <UIcon
                    :name="ICON[day.kind]"
                    class="size-5 shrink-0 text-muted"
                    aria-hidden="true"
                  />
                  <div class="flex min-w-0 flex-col">
                    <span class="font-medium text-highlighted">{{ dayLabel(day.date) }}</span>
                    <span class="text-sm text-muted">{{ [kindOf(day), times(day), day.label].filter(Boolean).join(' · ') }}</span>
                  </div>
                </div>
                <div class="flex shrink-0 flex-col items-end gap-1">
                  <UBadge
                    v-if="day.late"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-clock-alert"
                  >
                    {{ t(`${KEY}.late`) }}
                  </UBadge>
                  <span
                    v-if="day.fromRoster"
                    class="text-xs text-muted"
                  >{{ t(`${KEY}.from_roster`) }}</span>
                </div>
              </li>
            </ul>

            <section
              v-if="relationship.crew"
              class="flex flex-col gap-2"
            >
              <h2 class="text-lg font-medium text-highlighted">
                {{ t(`${KEY}.crew_title`, { crew: relationship.crew.name }) }}
              </h2>
              <p class="text-sm text-muted">
                {{ t(`${KEY}.crew_description`) }}
              </p>
              <div class="hidden @3xl:block">
                <table
                  class="w-full table-fixed text-sm"
                  :aria-label="t(`${KEY}.crew_title`, { crew: relationship.crew.name })"
                >
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        class="w-48 py-1 text-start font-medium text-muted"
                      >
                        {{ t('huvela.worktime.rosters.grid.person') }}
                      </th>
                      <th
                        v-for="date in crewDays(relationship).slice(0, 14)"
                        :key="date"
                        scope="col"
                        class="py-1 text-center font-medium text-muted"
                      >
                        {{ shortLabel(date) }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in relationship.crew.rows"
                      :key="row.relationshipId"
                      :class="row.self ? 'bg-primary/5' : ''"
                    >
                      <th
                        scope="row"
                        class="truncate py-1 text-start font-medium text-default"
                      >
                        {{ row.self ? t(`${KEY}.you`, { name: row.name ?? '' }) : (row.name ?? '—') }}
                      </th>
                      <td
                        v-for="cell in row.cells.slice(0, 14)"
                        :key="cell.date"
                        class="py-1 text-center"
                        :class="cell.unavailable ? 'text-muted italic' : 'text-default'"
                      >
                        {{ cellText(cell) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <ul class="flex flex-col gap-2 @3xl:hidden">
                <li
                  v-for="row in relationship.crew.rows"
                  :key="row.relationshipId"
                  class="flex min-h-16 flex-col gap-1 rounded-md border border-default px-4 py-2"
                >
                  <span class="font-medium text-highlighted">{{ row.self ? t(`${KEY}.you`, { name: row.name ?? '' }) : (row.name ?? '—') }}</span>
                  <span class="text-sm text-muted">{{ row.cells.slice(0, 7).map(cell => `${shortLabel(cell.date)} ${cellText(cell)}`).join(' · ') }}</span>
                </li>
              </ul>
            </section>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
