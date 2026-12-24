<script setup lang="ts">
/**
 * The Pay Schedules section of Pay settings: every schedule by Legal Entity with its frequency, the
 * period in progress, its cut-off and payment date, and which one is the default; create and edit
 * in a slideover. Shown to holders of `huvela.pay.configure`.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import PayScheduleForm from './PayScheduleForm.vue';
import { usePaySchedules } from './queries';
import { DEFAULT_SCHEDULE_NAME, type PayScheduleRow } from './types';

const { t } = useI18n();
const dates = useTimeFormat();
const schedules = usePaySchedules();
const formOpen = ref(false);
const editing = ref<PayScheduleRow | null>(null);
const today = computed(() => new Date().toISOString().slice(0, 10));

const nameOf = (schedule: PayScheduleRow) => (schedule.name === DEFAULT_SCHEDULE_NAME ? t('huvela.pay.base.schedules.default_name') : schedule.name);

function openForm(schedule: PayScheduleRow | null) {
  editing.value = schedule;
  formOpen.value = true;
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.pay.base.schedules.title')"
      :description="t('huvela.pay.base.schedules.description')"
    >
      <template #actions>
        <UButton
          icon="i-lucide-plus"
          :label="t('huvela.pay.base.schedules.add')"
          @click="openForm(null)"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="schedules"
      :empty="{ icon: 'i-lucide-calendar-range', title: t('huvela.pay.base.schedules.empty_title'), description: t('huvela.pay.base.schedules.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-3">
          <li
            v-for="schedule in data"
            :key="schedule.id"
          >
            <UCard>
              <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between">
                <div class="flex flex-col gap-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-medium text-highlighted">{{ nameOf(schedule) }}</span>
                    <UBadge
                      v-if="schedule.isDefault"
                      color="primary"
                      variant="subtle"
                    >
                      {{ t('huvela.pay.base.schedules.default_badge') }}
                    </UBadge>
                  </div>
                  <span class="text-sm text-muted">{{ t(`huvela.pay.base.frequencies.${schedule.frequency}`) }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.pay.base.schedules.current_period', { from: dates.date(schedule.currentPeriod.from), to: dates.date(schedule.currentPeriod.to) }) }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.pay.base.schedules.dates', { cutOff: dates.date(schedule.currentPeriod.cutOff), payment: dates.date(schedule.currentPeriod.paymentDate) }) }}</span>
                </div>
                <UButton
                  icon="i-lucide-pencil"
                  color="neutral"
                  variant="ghost"
                  :label="t('huvela.pay.base.schedules.edit')"
                  @click="openForm(schedule)"
                />
              </div>
            </UCard>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <PayScheduleForm
      v-model:open="formOpen"
      :schedule="editing"
      :today="today"
      @saved="schedules.refresh()"
    />
  </section>
</template>
