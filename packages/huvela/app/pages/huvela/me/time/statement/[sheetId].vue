<script setup lang="ts">
/**
 * For me › Time › Statement of a Time Sheet (`/huvela/me/time/statement/[sheetId]`): the open
 * sheet's provisional statement, or the issued one with "I have seen it" (the acknowledgement
 * level: seeing is not agreeing; silence never acknowledges) and "contest" (a whole statement or
 * one day, with text). Below, the worker's other statements.
 */
import { computed, ref, watch } from 'vue';
import { DayTimeline, useAcknowledgeStatement, useContestStatement, useMySheetStatement, useMyStatements } from '../../../../../areas/worktime';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' },
    { labelKey: 'huvela.worktime.breadcrumbs.statement', to: '/huvela/me/time/statement' },
    { labelKey: 'huvela.worktime.breadcrumbs.sheet' },
  ],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const format = useImansFormat();
const toast = useToast();
const route = useRoute();
const KEY = 'huvela.worktime.closing.my_statement';
const sheetId = computed(() => String(route.params.sheetId ?? ''));
const statement = useMySheetStatement(sheetId);
const others = useMyStatements();
const acknowledge = useAcknowledgeStatement(sheetId);
const contest = useContestStatement(sheetId);
const contesting = ref(false);
const text = ref('');
const day = ref('');
const activeDay = ref('');
const contestForm = computed(() => ({ text: text.value }));
watch(sheetId, () => {
  activeDay.value = '';
  contesting.value = false;
  text.value = '';
});

function startContest(date = '') {
  day.value = date;
  text.value = '';
  contesting.value = true;
}

const hours = (seconds: number | null) => seconds === null ? '—' : new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(seconds / 3600);

async function onAcknowledge(hash: string, locale: string) {
  const done = await acknowledge.run({ contentHash: hash, locale });
  if (!done) {
    toast.add({ title: acknowledge.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.acknowledged`), color: 'success', icon: 'i-lucide-check' });
  await statement.refresh();
}

async function onContest() {
  if (text.value.trim() === '') return;
  const done = await contest.run({ text: text.value, day: day.value || null });
  if (!done) {
    toast.add({ title: contest.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  contesting.value = false;
  text.value = '';
  toast.add({ title: t(`${KEY}.contested`), color: 'success', icon: 'i-lucide-check' });
  await statement.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-time-statement-sheet"
    width="full"
  >
    <HuvelaRegion :query="statement">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-heading text-base font-medium text-highlighted">
              {{ t(`${KEY}.heading`, { from: format.date(data.startsOn), to: format.date(data.endsOn), version: data.sheetVersion }) }}
            </span>
            <UBadge
              :label="data.provisional ? t(`${KEY}.provisional`) : t(`huvela.worktime.closing.responses.${data.workerResponse}`)"
              :color="data.provisional ? 'warning' : 'neutral'"
              variant="subtle"
            />
          </div>
          <ul class="grid grid-cols-1 gap-2 @3xl:grid-cols-7">
            <template
              v-for="item in data.model.days"
              :key="item.date"
            >
              <li>
                <UButton
                  class="min-h-16 w-full flex-col items-start text-start"
                  color="neutral"
                  :variant="activeDay === item.date ? 'soft' : 'outline'"
                  :aria-expanded="activeDay === item.date"
                  :aria-controls="activeDay === item.date ? 'statement-day-timeline' : undefined"
                  @click="activeDay = activeDay === item.date ? '' : item.date"
                >
                  {{ format.date(item.date) }}
                  {{ t(`${KEY}.day_hours`, { expected: hours(item.expectedSeconds), worked: hours(item.workedSeconds), difference: hours(item.expectedSeconds === null || item.workedSeconds === null ? null : item.workedSeconds - item.expectedSeconds) }) }}
                  <UIcon
                    v-if="item.findings.length"
                    name="i-lucide-triangle-alert"
                    :aria-label="t(`${KEY}.findings`)"
                  />
                </UButton>
              </li>
              <li
                v-if="activeDay === item.date"
                id="statement-day-timeline"
                class="col-span-full flex min-w-0 flex-col gap-4 rounded-md border border-default p-4"
              >
                <ImansSectionHeader :title="format.date(item.date)" />
                <DayTimeline
                  v-if="item.timeline"
                  :day="item.timeline"
                />
                <p
                  v-else
                  class="text-muted"
                >
                  {{ t(`${KEY}.timeline_unavailable`) }}
                </p>
                <UButton
                  v-if="data.canContest"
                  class="min-h-16 self-start"
                  :label="t(`${KEY}.contest_for_date`, { date: format.date(item.date) })"
                  color="neutral"
                  variant="outline"
                  @click="startContest(item.date)"
                />
              </li>
            </template>
          </ul>
          <UAlert
            v-if="data.acknowledgement"
            color="info"
            variant="subtle"
            icon="i-lucide-info"
            :title="t(`${KEY}.seeing_title`)"
            :description="data.acknowledgement.statement"
          />
          <div
            v-if="data.acknowledgement || data.canContest"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="data.acknowledgement"
              class="min-h-16"
              :label="t(`${KEY}.acknowledge`)"
              color="primary"
              icon="i-lucide-eye"
              :loading="acknowledge.pending"
              @click="onAcknowledge(data.acknowledgement.contentHash, data.acknowledgement.locale)"
            />
            <UButton
              v-if="data.canContest"
              class="min-h-16"
              :label="t(`${KEY}.contest`)"
              color="neutral"
              variant="outline"
              icon="i-lucide-message-square-warning"
              @click="startContest()"
            />
          </div>
          <ImansFormSlideover
            v-if="data.canContest"
            v-model:open="contesting"
            :title="day ? t(`${KEY}.contest_for_date`, { date: format.date(day) }) : t(`${KEY}.contest`)"
            form-id="worktime-statement-contest"
            :submit-label="t(`${KEY}.send_contest`)"
            :loading="contest.pending"
            :dirty="text.trim() !== ''"
          >
            <UForm
              id="worktime-statement-contest"
              :state="contestForm"
              @submit="onContest"
            >
              <UFormField
                name="text"
                :label="t(`${KEY}.contest_text`)"
                required
              >
                <UTextarea
                  v-model="text"
                  :rows="4"
                  class="w-full"
                  required
                />
              </UFormField>
            </UForm>
          </ImansFormSlideover>
          <iframe
            :title="t(`${KEY}.frame`)"
            :srcdoc="data.html"
            sandbox=""
            class="h-[70vh] w-full rounded-md border border-default bg-white"
          />
        </div>
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      :query="others"
      :empty="{ icon: 'i-lucide-file-clock', title: t(`${KEY}.others_empty.title`), description: t(`${KEY}.others_empty.description`) }"
    >
      <template #default="{ data }">
        <section class="mt-6 flex flex-col gap-3">
          <ImansSectionHeader :title="t(`${KEY}.others`)" />
          <ul
            role="list"
            class="grid grid-cols-1 gap-2"
          >
            <li
              v-for="item in data.items"
              :key="item.sheetId"
            >
              <ULink
                :to="`/huvela/me/time/statement/${item.sheetId}`"
                class="flex min-h-16 items-center justify-between gap-3 rounded-md border border-default p-4"
              >
                <span>{{ format.date(item.startsOn) }} – {{ format.date(item.endsOn) }}</span>
                <span class="text-sm text-muted">{{ item.provisional ? t(`${KEY}.provisional`) : t(`huvela.worktime.closing.responses.${item.workerResponse}`) }}</span>
              </ULink>
            </li>
          </ul>
        </section>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
