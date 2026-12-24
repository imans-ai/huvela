<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import EventForm from './EventForm.vue';
import { type CalendarEntry, type CalendarView, endpoint, monthDays, moveMonth } from './model';

const { t, locale } = useI18n();
const key = 'huvela.intranet.events.';
const month = ref('');
const mode = ref('month');
const selected = ref('');
const hidden = ref<string[]>([]);
const creating = ref(false);
const query = useHuvelaQuery<CalendarView>(() => month.value ? `${endpoint}?from=${month.value}` : endpoint);
const civil = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale.value, { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const title = (item: CalendarEntry) => item.labelKey ? t(item.labelKey, { name: item.title }) : item.title;
const at = (item: CalendarEntry, day: string) => item.date <= day && (item.through ?? item.date) >= day;
const entries = computed(() => (query.data?.items ?? []).filter(item => !hidden.value.includes(item.layer)));
const days = computed(() => query.data ? monthDays(query.data.from) : []);
const colors: Record<string, 'primary' | 'info' | 'success'> = { 'intranet.events': 'primary', 'calendar.holidays': 'info', 'recognition.celebrations': 'success' };
const layerOf = (item: CalendarEntry) => query.data?.layers.find(({ key }) => key === item.layer)?.labelKey;
function page(step: number) {
  if (!query.data) return;
  selected.value = '';
  month.value = moveMonth(query.data.from, step);
}
function toggle(layer: string) {
  hidden.value = hidden.value.includes(layer) ? hidden.value.filter(item => item !== layer) : [...hidden.value, layer];
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            icon="i-lucide-chevron-left"
            variant="outline"
            :aria-label="t(`${key}previous`)"
            @click="page(-1)"
          />
          <h2 class="font-semibold">
            {{ civil(data.from, { month: 'long', year: 'numeric' }) }}
          </h2>
          <UButton
            icon="i-lucide-chevron-right"
            variant="outline"
            :aria-label="t(`${key}next`)"
            @click="page(1)"
          />
          <div class="hidden @3xl:flex">
            <UButton
              :label="t(`${key}month`)"
              :variant="mode === 'month' ? 'solid' : 'outline'"
              @click="mode = 'month'; selected = ''"
            />
            <UButton
              :label="t(`${key}agenda`)"
              :variant="mode === 'agenda' ? 'solid' : 'outline'"
              @click="mode = 'agenda'; selected = ''"
            />
          </div>
          <UButton
            v-if="data.publishSpaces.length"
            icon="i-lucide-plus"
            :label="t(`${key}create`)"
            @click="creating = true"
          />
        </div>
        <div class="flex flex-wrap gap-3">
          <UCheckbox
            v-for="layer in data.layers"
            :key="layer.key"
            :model-value="!hidden.includes(layer.key)"
            :label="t(layer.labelKey)"
            :color="colors[layer.key] ?? 'primary'"
            @update:model-value="toggle(layer.key)"
          />
        </div>
        <div
          v-if="mode === 'month'"
          class="hidden grid-cols-7 gap-1 @3xl:grid"
          :aria-label="t(`${key}month`)"
        >
          <template
            v-for="(day, index) in days"
            :key="index"
          >
            <div v-if="day === ''" />
            <button
              v-else
              type="button"
              class="min-h-16 rounded-md border border-default p-2 text-left focus-visible:outline-2 focus-visible:outline-primary"
              :aria-pressed="day === selected"
              @click="selected = day === selected ? '' : day"
            >
              <span class="block text-sm font-medium">{{ civil(day, { weekday: 'short', day: 'numeric' }) }}</span>
              <span
                v-for="item in entries.filter((item) => at(item, day)).slice(0, 2)"
                :key="`${item.layer}:${item.id}`"
                class="block truncate text-sm"
              >{{ title(item) }}</span>
              <span
                v-if="entries.filter((item) => at(item, day)).length > 2"
                class="text-sm text-muted"
              >{{ t(`${key}more`, { count: entries.filter((item) => at(item, day)).length - 2 }) }}</span>
            </button>
          </template>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="font-semibold">
            {{ t(`${key}agenda`) }}
          </h2>
          <UButton
            v-if="selected"
            variant="outline"
            :label="civil(selected, { dateStyle: 'medium' })"
            icon="i-lucide-x"
            @click="selected = ''"
          />
        </div>
        <ImansEmptyState
          v-if="!entries.some((item) => !selected || at(item, selected))"
          icon="i-lucide-calendar-days"
          :heading-level="3"
          :title="t(`${key}empty`)"
        />
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="item in entries.filter((item) => !selected || at(item, selected))"
            :key="`${item.layer}:${item.id}`"
            class="flex min-h-16 flex-wrap items-center gap-2 py-3"
          >
            <span class="text-sm text-muted">{{ civil(item.date, { dateStyle: 'medium' }) }}</span>
            <UBadge
              :color="colors[item.layer] ?? 'neutral'"
              variant="subtle"
              :label="t(layerOf(item) ?? `${key}layers.events`)"
            />
            <NuxtLink
              v-if="item.href"
              :to="item.href"
              class="font-medium text-primary underline"
            >{{ title(item) }}</NuxtLink>
            <span v-else>{{ title(item) }}</span>
            <span
              v-if="item.location"
              class="text-sm text-muted"
            >{{ item.location }}</span>
            <UBadge
              v-if="item.status && item.status !== 'scheduled'"
              variant="outline"
              color="neutral"
              :label="t(`${key}status.${item.status}`)"
            />
          </li>
        </ul>
      </div>
      <EventForm
        v-model:open="creating"
        :spaces="data.publishSpaces"
        :can-invite-audience="data.canInviteAudience"
        @saved="(id) => navigateTo(`/huvela/events/${id}`)"
      />
    </template>
  </HuvelaRegion>
</template>
