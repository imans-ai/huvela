<script setup lang="ts">
/**
 * Time tracking › Closing (`/huvela/time/closing`): Time Period Calendars (a new version from a
 * date), the periods with their deadlines, and the Period Impacts that late writes raised on closed
 * sheets, each resolved by reopening the sheet, carrying the difference in quantities to the next
 * open sheet, or "no effect".
 */
import { reactive, ref } from 'vue';
import { useCalendars, useImpacts, usePeriods, useResolveImpact, useSaveCalendar } from '../../../areas/worktime';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.closing' }],
  permission: 'huvela.time.close',
});

const { t } = useI18n();
const format = useImansFormat();
const toast = useToast();
const { mayUse } = useAccess();
const KEY = 'huvela.worktime.closing.page';
const calendars = useCalendars();
const periods = usePeriods();
const impacts = useImpacts();
const save = useSaveCalendar();
const current = ref('');
const note = ref('');
const resolve = useResolveImpact(current);
const calendar = reactive({ legalEntityId: '', establishmentId: null as string | null, startDay: 1, competenceRule: 'end_month' as 'end_month' | 'start_month', reviewDays: 3, closingDays: 5, effectiveFrom: new Date().toISOString().slice(0, 10), managerReviewGate: true });
const competenceItems = [
  { value: 'end_month', label: t(`${KEY}.competence.end_month`) },
  { value: 'start_month', label: t(`${KEY}.competence.start_month`) },
];

async function onSave() {
  const done = await save.run({ ...calendar });
  toast.add(done
    ? { title: t(`${KEY}.saved`), color: 'success', icon: 'i-lucide-check' }
    : { title: save.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
  if (done) await Promise.all([calendars.refresh(), periods.refresh()]);
}

async function onResolve(id: string, resolution: 'reopen' | 'carry' | 'no_effect') {
  current.value = id;
  const done = await resolve.run({ resolution, note: note.value || null });
  toast.add(done
    ? { title: t(`${KEY}.resolved`), color: 'success', icon: 'i-lucide-check' }
    : { title: resolve.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
  if (done) await impacts.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-time-closing"
    width="full"
  >
    <div class="flex flex-col gap-8">
      <section class="flex flex-col gap-3">
        <ImansSectionHeader :title="t(`${KEY}.impacts`)" />
        <HuvelaRegion
          :query="impacts"
          :empty="{ icon: 'i-lucide-shield-check', title: t(`${KEY}.impacts_empty.title`), description: t(`${KEY}.impacts_empty.description`) }"
        >
          <template #default="{ data }">
            <UInput
              v-model="note"
              :placeholder="t(`${KEY}.note`)"
              class="w-full"
            />
            <ul
              role="list"
              class="mt-3 grid grid-cols-1 gap-3"
            >
              <li
                v-for="impact in data.items"
                :key="impact.id"
                class="flex flex-col gap-2 rounded-md border border-default p-4"
              >
                <span class="font-medium">{{ impact.name ?? '' }}</span>
                <span class="text-sm text-muted">{{ t(`${KEY}.impact_line`, { cause: impact.stream ?? impact.timeline ?? '', from: format.date(impact.touched.from) }) }}</span>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-if="mayUse('huvela.time.reopen')"
                    :label="t(`${KEY}.reopen`)"
                    color="warning"
                    @click="onResolve(impact.id, 'reopen')"
                  />
                  <UButton
                    v-if="impact.resolutions.includes('carry')"
                    :label="t(`${KEY}.carry`)"
                    color="neutral"
                    variant="outline"
                    @click="onResolve(impact.id, 'carry')"
                  />
                  <UButton
                    :label="t(`${KEY}.no_effect`)"
                    color="neutral"
                    variant="outline"
                    @click="onResolve(impact.id, 'no_effect')"
                  />
                </div>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </section>
      <section class="flex flex-col gap-3">
        <ImansSectionHeader :title="t(`${KEY}.periods`)" />
        <HuvelaRegion
          :query="periods"
          :empty="{ icon: 'i-lucide-calendar-range', title: t(`${KEY}.periods_empty.title`), description: t(`${KEY}.periods_empty.description`) }"
        >
          <template #default="{ data }">
            <ul
              role="list"
              class="grid grid-cols-1 gap-2"
            >
              <li
                v-for="period in data"
                :key="period.id"
                class="flex min-h-16 flex-wrap items-center justify-between gap-2 rounded-md border border-default p-4"
              >
                <ULink :to="`/huvela/time/sheets?period=${period.id}`">
                  {{ format.date(period.startsOn) }} – {{ format.date(period.endsOn) }} · {{ period.competence }}
                </ULink>
                <UBadge
                  :label="t(`huvela.worktime.closing.period_states.${period.state}`)"
                  variant="subtle"
                />
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </section>
      <section
        v-if="mayUse('huvela.time.configure')"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader :title="t(`${KEY}.calendars`)" />
        <HuvelaRegion :query="calendars">
          <template #default="{ data }">
            <ul
              role="list"
              class="flex flex-col gap-2 text-sm"
            >
              <li
                v-for="item in data"
                :key="item.id"
              >
                {{ t(`${KEY}.calendar_line`, { day: item.startDay, from: format.date(item.effectiveFrom), review: item.reviewDays, closing: item.closingDays }) }}
              </li>
            </ul>
          </template>
        </HuvelaRegion>
        <div class="grid grid-cols-1 gap-3 @3xl:grid-cols-3">
          <UFormField
            name="legalEntityId"
            :label="t(`${KEY}.fields.legal_entity`)"
            required
          >
            <UInput
              v-model="calendar.legalEntityId"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="startDay"
            :label="t(`${KEY}.fields.start_day`)"
            required
          >
            <UInputNumber
              v-model="calendar.startDay"
              :min="1"
              :max="28"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="competenceRule"
            :label="t(`${KEY}.fields.competence`)"
          >
            <USelect
              v-model="calendar.competenceRule"
              :items="competenceItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="reviewDays"
            :label="t(`${KEY}.fields.review_days`)"
          >
            <UInputNumber
              v-model="calendar.reviewDays"
              :min="0"
              :max="31"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="closingDays"
            :label="t(`${KEY}.fields.closing_days`)"
          >
            <UInputNumber
              v-model="calendar.closingDays"
              :min="0"
              :max="45"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="effectiveFrom"
            :label="t(`${KEY}.fields.effective_from`)"
          >
            <UInput
              v-model="calendar.effectiveFrom"
              type="date"
              class="w-full"
            />
          </UFormField>
        </div>
        <UCheckbox
          v-model="calendar.managerReviewGate"
          :label="t(`${KEY}.fields.review_gate`)"
        />
        <UButton
          class="self-start"
          :label="t(`${KEY}.save_calendar`)"
          color="primary"
          :loading="save.pending"
          @click="onSave"
        />
      </section>
    </div>
  </ImansPage>
</template>
