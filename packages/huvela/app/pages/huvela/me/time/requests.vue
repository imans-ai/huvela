<script setup lang="ts">
/**
 * For me › Time › My requests (`/huvela/me/time/requests`): phone first, one column. First the days
 * that need me, each with "Request a correction", which opens the request form pre-filled from the
 * day's findings (a missing mark as an inclusion, a deviation as its Justification), and "Contest";
 * then my requests, Declared Time and Contests with their state and the decision or answer
 * recorded. "Request an adjustment" opens the form for any day. The page opens the form pre-filled
 * from its address (`?day=2026-11-10&at=17:52`), so a day's timeline can send the worker here from
 * a gap. Nothing is sent until the worker submits; the request goes to their manager.
 */
import { computed, ref } from 'vue';
import {
  AdjustmentForm, type AttentionRow, ContestForm, type ContestTarget, type FormPrefill, TreatmentList, type TreatmentRequestView, dayLabel, prefillFor,
  useMyAttention, useMyTreatments,
} from '../../../../areas/worktime';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' }, { labelKey: 'huvela.worktime.breadcrumbs.my_requests' }],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const route = useRoute();
const toast = useToast();
const KEY = 'huvela.worktime.treatment.mine';
const mine = useMyTreatments();
const attention = useMyAttention();

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const queryDay = typeof route.query.day === 'string' && DATE.test(route.query.day) ? route.query.day : null;
const queryTime = typeof route.query.at === 'string' && TIME.test(route.query.at) ? route.query.at : null;

const prefill = ref<FormPrefill | null>(queryDay ? prefillFor(queryDay, queryTime ? ['odd_marks'] : [], queryTime) : null);
const formOpen = ref(queryDay !== null);
const contestTarget = ref<ContestTarget | null>(null);
const contestOpen = ref(false);

const days = computed(() => (attention.data ?? []).slice(0, 10));
const findingTitles = (row: AttentionRow) => row.findings.map(item => t(`huvela.worktime.results.findings.${item.kind}.title`)).join(' · ');

function requestFor(row: AttentionRow | null) {
  prefill.value = row ? prefillFor(row.date, row.findings.map(item => item.kind)) : null;
  formOpen.value = true;
}

function contestDay(row: AttentionRow) {
  contestTarget.value = { relationshipId: row.relationshipId, target: 'day', targetId: null, day: row.date };
  contestOpen.value = true;
}

function contestTreatment(request: TreatmentRequestView) {
  contestTarget.value = { relationshipId: request.relationshipId, target: 'treatment', targetId: request.id, day: request.operationalDay };
  contestOpen.value = true;
}

async function refresh() {
  await Promise.all([mine.refresh(), attention.refresh()]);
}

async function sent(key: 'sent' | 'contested') {
  toast.add({ title: t(`${KEY}.${key}`), color: 'success', icon: 'i-lucide-check' });
  await refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-time-requests"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t(`${KEY}.request`)"
            icon="i-lucide-plus"
            color="primary"
            @click="requestFor(null)"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-8">
      <section
        v-if="days.length > 0"
        class="flex flex-col gap-3"
        aria-labelledby="huvela-me-time-requests-days"
      >
        <ImansSectionHeader
          id="huvela-me-time-requests-days"
          :title="t(`${KEY}.days.title`)"
          :description="t(`${KEY}.days.description`)"
        />
        <ul
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="row in days"
            :key="`${row.relationshipId}:${row.date}`"
            class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4"
          >
            <span class="font-heading text-base font-medium text-highlighted">{{ dayLabel(row.date, locale) }}</span>
            <span class="text-sm text-muted">{{ findingTitles(row) }}</span>
            <div class="flex flex-wrap gap-2">
              <UButton
                :label="t(`${KEY}.days.correct`)"
                icon="i-lucide-clipboard-pen"
                color="primary"
                variant="outline"
                @click="requestFor(row)"
              />
              <UButton
                :label="t(`${KEY}.days.contest`)"
                color="neutral"
                variant="outline"
                @click="contestDay(row)"
              />
            </div>
          </li>
        </ul>
      </section>
      <HuvelaRegion
        :query="mine"
        :empty="{
          icon: 'i-lucide-clipboard-pen',
          title: t(`${KEY}.empty.title`),
          description: t(`${KEY}.empty.description`),
          actionLabel: t(`${KEY}.request`),
        }"
        @empty-action="requestFor(null)"
      >
        <template #default="{ data }">
          <HuvelaNothingForYou
            v-if="!data.linked"
            icon="i-lucide-clipboard-pen"
            :title="t(`${KEY}.unlinked.title`)"
            :description="t(`${KEY}.unlinked.description`)"
          />
          <TreatmentList
            v-else
            :lists="data"
            lens="self"
            @changed="refresh"
            @contest="contestTreatment"
          />
        </template>
      </HuvelaRegion>
    </div>
    <AdjustmentForm
      v-model:open="formOpen"
      :prefill="prefill"
      @sent="sent('sent')"
    />
    <ContestForm
      v-model:open="contestOpen"
      :target="contestTarget"
      @sent="sent('contested')"
    />
  </ImansPage>
</template>
