<script setup lang="ts">
/**
 * One calendar's year on the Settings page "Calendars": where public holidays are unknown (said
 * plainly, never hidden), the year as a grid of months whose days show what they are (working,
 * weekly rest, public holiday, the employer's day off) with each holiday's source (the Country
 * Pack, citing the law, or the Organization), a legend that turns the holiday layers on and off,
 * and the same holidays as a list behind a toggle. For whoever may manage calendars, a day opens
 * the day form on that date, to add an Organization Day or remove one; only saving changes the
 * calendar. Mounted only once a Legal Entity is chosen.
 *
 * The grid counts weekly rest days by the `labour` day kind, the purpose HR reads a calendar for.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../time';
import { HuvelaRegion, HuvelaTable } from '../screens';
import CalendarDayForm from './CalendarDayForm.vue';
import CalendarYearGrid from './CalendarYearGrid.vue';
import { type CalendarSelection, useCalendarYear, useRemoveCalendarDay } from './queries';
import { type CalendarYearFound, type Holiday, type HolidayScope, coverageNotices, holidayRows } from './types';
import { type GridDayFacts, CALENDAR_LAYERS, YEAR_DAY_KINDS, YEAR_DAY_LOOK, cellOf, holidaysOnLayers, yearGrid } from './year-grid';

const props = defineProps<{
  selection: CalendarSelection;
  canManage: boolean;
}>();

const { t, locale, localeProperties } = useI18n();
const format = useTimeFormat();
const tag = computed(() => localeProperties.value.language ?? locale.value);
const calendar = useCalendarYear(() => props.selection);
const removal = useRemoveCalendarDay();
const formOpen = ref(false);
const formDate = ref<string | null>(null);
const display = ref<'grid' | 'list'>('grid');
const layers = ref<HolidayScope[]>([...CALENDAR_LAYERS]);
const active = ref(`${props.selection.year}-01-01`);

const nameOf = (holiday: Holiday) => ('key' in holiday.name ? t(holiday.name.key) : holiday.name.text);
const placeOf = (view: CalendarYearFound) => view.calendar.establishment?.name ?? view.calendar.legalEntity.name;
const found = computed(() => (calendar.data?.status === 'found' ? calendar.data : null));
const restSource = computed(() => found.value?.dayKinds.labour.source ?? null);

const grid = computed(() => (found.value
  ? yearGrid(found.value.year, tag.value, { restDays: found.value.dayKinds.labour.restDays, holidays: holidaysOnLayers(found.value.holidays, layers.value) })
  : null));

/** What the day the form opens on is, with every layer: the form never hides a day off. */
const formFacts = computed<GridDayFacts | null>(() => {
  if (!found.value || !formDate.value) return null;
  const whole = yearGrid(found.value.year, tag.value, { restDays: found.value.dayKinds.labour.restDays, holidays: found.value.holidays });
  const cell = cellOf(whole, formDate.value);
  return cell ? { kind: cell.kind, holidays: cell.holidays, restSource: restSource.value } : null;
});

const layerCount = (layer: HolidayScope) => found.value?.holidays.filter(holiday => holiday.scope === layer).length ?? 0;

function toggleLayer(layer: HolidayScope, on: boolean | 'indeterminate') {
  const rest = layers.value.filter(value => value !== layer);
  layers.value = on === true ? [...rest, layer] : rest;
}

function openDay(date: string | null) {
  formDate.value = date;
  formOpen.value = true;
}

async function remove(holiday: Holiday) {
  if (holiday.day && await removal.run(holiday.day, nameOf(holiday))) await calendar.refresh();
}

const columns = computed(() => [
  { accessorKey: 'date', header: t('huvela.calendar.fields.date') },
  { accessorKey: 'name', header: t('huvela.calendar.fields.name') },
  { accessorKey: 'scope', header: t('huvela.calendar.fields.scope') },
  { accessorKey: 'source', header: t('huvela.calendar.fields.source') },
  { id: 'actions', header: '' },
]);
</script>

<template>
  <HuvelaRegion :query="calendar">
    <template #default="{ data }">
      <div class="flex flex-col gap-6 @container">
        <UAlert
          v-if="data.status === 'stale_dataset'"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t('huvela.calendar.stale.title', { year: data.year })"
          :description="t('huvela.calendar.stale.description', { release: data.release, until: format.date(data.coverageUntil) })"
        />
        <template v-else>
          <UAlert
            v-for="notice in coverageNotices(data.coverage)"
            :key="notice.level"
            :color="notice.status === 'unknown' ? 'warning' : 'info'"
            variant="subtle"
            :icon="notice.status === 'unknown' ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
            :title="t(`huvela.calendar.coverage.${notice.status}.${notice.level}.title`)"
            :description="t(`huvela.calendar.coverage.${notice.status}.${notice.level}.description`, { place: placeOf(data) })"
          />
          <ImansSectionHeader
            :title="t('huvela.calendar.page.holidays_title', { place: placeOf(data), year: data.year })"
            :description="t('huvela.calendar.page.holidays_description')"
          >
            <template #actions>
              <div class="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  :aria-label="t('huvela.calendar.grid.view_label')"
                  class="flex items-center gap-2"
                >
                  <UButton
                    :label="t('huvela.calendar.grid.view_grid')"
                    icon="i-lucide-calendar-days"
                    color="neutral"
                    :variant="display === 'grid' ? 'subtle' : 'outline'"
                    :aria-pressed="display === 'grid'"
                    @click="display = 'grid'"
                  />
                  <UButton
                    :label="t('huvela.calendar.grid.view_list')"
                    icon="i-lucide-list"
                    color="neutral"
                    :variant="display === 'list' ? 'subtle' : 'outline'"
                    :aria-pressed="display === 'list'"
                    @click="display = 'list'"
                  />
                </div>
                <UButton
                  v-if="canManage"
                  :label="t('huvela.calendar.page.add')"
                  icon="i-lucide-plus"
                  color="primary"
                  @click="openDay(null)"
                />
              </div>
            </template>
          </ImansSectionHeader>

          <template v-if="display === 'grid' && grid">
            <div class="flex flex-col gap-4 rounded-md border border-default p-4">
              <ul
                class="flex flex-wrap gap-x-6 gap-y-2 text-sm"
                :aria-label="t('huvela.calendar.grid.key_title')"
              >
                <li
                  v-for="kind in YEAR_DAY_KINDS"
                  :key="kind"
                  class="flex items-center gap-2"
                >
                  <span
                    class="flex size-6 items-center justify-center rounded-sm border border-default"
                    :class="YEAR_DAY_LOOK[kind].tint"
                  >
                    <UIcon
                      v-if="YEAR_DAY_LOOK[kind].icon"
                      :name="YEAR_DAY_LOOK[kind].icon ?? ''"
                      class="size-3"
                      aria-hidden="true"
                    />
                  </span>
                  <span>{{ t(`huvela.calendar.grid.kinds.${kind}`) }}</span>
                </li>
              </ul>
              <fieldset class="flex flex-col gap-2">
                <legend class="mb-2 text-sm font-medium text-highlighted">
                  {{ t('huvela.calendar.grid.layers_title') }}
                </legend>
                <div class="flex flex-wrap gap-x-6 gap-y-2">
                  <UCheckbox
                    v-for="layer in CALENDAR_LAYERS"
                    :key="layer"
                    :model-value="layers.includes(layer)"
                    :label="t(`huvela.calendar.grid.layers.${layer}`, { count: layerCount(layer) })"
                    @update:model-value="toggleLayer(layer, $event)"
                  />
                </div>
              </fieldset>
            </div>
            <CalendarYearGrid
              v-model:active="active"
              :grid="grid"
              :can-open="canManage"
              :rest-source="restSource"
              @open="openDay"
            />
          </template>

          <template v-else>
            <HuvelaTable
              v-if="data.holidays.length > 0"
              :data="holidayRows(data.holidays)"
              :caption="t('huvela.calendar.page.holidays_title', { place: placeOf(data), year: data.year })"
            >
              <template #table>
                <UTable
                  :data="holidayRows(data.holidays)"
                  :columns="columns"
                  :caption="t('huvela.calendar.page.holidays_title', { place: placeOf(data), year: data.year })"
                >
                  <template #date-cell="{ row }">
                    <div class="flex flex-col">
                      <span class="font-medium text-highlighted">
                        {{ format.date(row.original.date) }}
                      </span>
                      <span class="text-sm text-muted">
                        {{ t(`huvela.calendar.weekdays.${row.original.weekday}`) }}
                      </span>
                    </div>
                  </template>
                  <template #name-cell="{ row }">
                    <div class="flex flex-col gap-1">
                      <span>{{ nameOf(row.original) }}</span>
                      <span
                        v-if="row.original.unconfirmed"
                        class="text-sm text-muted"
                      >
                        {{ t('huvela.calendar.page.unconfirmed', { note: row.original.unconfirmed }) }}
                      </span>
                    </div>
                  </template>
                  <template #scope-cell="{ row }">
                    <UBadge
                      :label="t(`huvela.calendar.scopes.${row.original.scope}`)"
                      :color="row.original.scope === 'employer' ? 'neutral' : 'primary'"
                      variant="subtle"
                    />
                  </template>
                  <template #source-cell="{ row }">
                    <div class="flex flex-col gap-1">
                      <span class="text-sm text-highlighted">
                        {{ t(`huvela.calendar.origins.${row.original.origin}`) }}
                      </span>
                      <span
                        v-if="row.original.source"
                        class="text-sm text-muted"
                      >
                        {{ row.original.source }}
                      </span>
                    </div>
                  </template>
                  <template #actions-cell="{ row }">
                    <div
                      v-if="canManage && row.original.day"
                      class="flex justify-end"
                    >
                      <UButton
                        :label="t('huvela.calendar.page.remove')"
                        :aria-label="t('huvela.calendar.page.remove_named', { name: nameOf(row.original) })"
                        color="neutral"
                        variant="outline"
                        :loading="removal.pending"
                        @click="remove(row.original)"
                      />
                    </div>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <div class="flex flex-col gap-1">
                  <div class="flex items-start justify-between gap-3">
                    <div class="flex flex-col">
                      <span class="font-medium text-highlighted">{{ nameOf(row) }}</span>
                      <span class="text-sm text-muted">
                        {{ format.date(row.date) }} · {{ t(`huvela.calendar.weekdays.${row.weekday}`) }}
                      </span>
                    </div>
                    <UBadge
                      :label="t(`huvela.calendar.scopes.${row.scope}`)"
                      :color="row.scope === 'employer' ? 'neutral' : 'primary'"
                      variant="subtle"
                    />
                  </div>
                  <span class="text-sm text-muted">
                    {{ t(`huvela.calendar.origins.${row.origin}`) }}<template v-if="row.source">
                      · {{ row.source }}
                    </template>
                  </span>
                  <span
                    v-if="row.unconfirmed"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.calendar.page.unconfirmed', { note: row.unconfirmed }) }}
                  </span>
                  <UButton
                    v-if="canManage && row.day"
                    class="mt-2 self-start"
                    :label="t('huvela.calendar.page.remove')"
                    :aria-label="t('huvela.calendar.page.remove_named', { name: nameOf(row) })"
                    color="neutral"
                    variant="outline"
                    :loading="removal.pending"
                    @click="remove(row)"
                  />
                </div>
              </template>
            </HuvelaTable>
            <ImansEmptyState
              v-else
              icon="i-lucide-calendar-x"
              :title="t('huvela.calendar.page.empty.title')"
              :description="t('huvela.calendar.page.empty.description')"
            />
          </template>
          <p class="text-sm text-muted">
            {{ t('huvela.calendar.page.versions', { versions: data.versions.map(pin => `${pin.key} ${pin.version}`).join(', '), pack: data.pack, release: data.versions[0]?.release ?? '' }) }}
          </p>
        </template>
        <CalendarDayForm
          v-if="found"
          v-model:open="formOpen"
          :legal-entity-id="selection.legalEntityId"
          :establishment-id="selection.establishmentId"
          :place-name="placeOf(found)"
          :year="selection.year"
          :date="formDate"
          :facts="formFacts"
          @saved="calendar.refresh()"
          @removed="calendar.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
