<script setup lang="ts">
/**
 * One absence (`/huvela/time-off/absences/[id]`): who, what the viewer may see of the type, the
 * dates, the expected and actual return, its segments with their quantity and, for a reader of
 * `health_occupational`, the treatment pinned on each (contract effect, payer, what it counts for,
 * provisional or final); the closed periods of other areas it lies in; and every segment ever
 * recorded. A holder of `huvela.time_off.manage` changes the last day, records the return,
 * interrupts, corrects or cancels it. Formalities are on the leaves page
 * (`/huvela/time-off/leaves`).
 */
import {
  type AbsenceAction, type AbsenceDetail, type SegmentView, AbsenceActionForm, STATE_COLORS, categoryOf, typeName, typeOf, useAbsence,
} from '../../../../areas/time-off';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' },
    { labelKey: 'huvela.time_off.nav.absences', to: '/huvela/time-off/absences' },
    { labelKey: 'huvela.time_off.nav.absence' },
  ],
  permission: 'huvela.time_off.view',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const absenceId = computed(() => String(route.params.id));
const absence = useAbsence(absenceId);

const action = ref<AbsenceAction>('change');
const actionOpen = ref(false);
function start(next: AbsenceAction) {
  action.value = next;
  actionOpen.value = true;
}

const what = (row: AbsenceDetail) => {
  const type = typeOf(row);
  if (type) return typeName(type, locale.value, t);
  const category = categoryOf(row);
  return category ? t(`huvela.time_off.categories.${category}`) : t('huvela.time_off.absences.list.away');
};

const period = (from: string, to: string | null) => (to
  ? t('huvela.time_off.absences.list.between', { from: format.date(from), to: format.date(to) })
  : t('huvela.time_off.absences.list.since', { from: format.date(from) }));

const quantity = (segment: SegmentView) => {
  if (segment.quantity === null) return t('huvela.time_off.absences.detail.quantity_open');
  return t(`huvela.time_off.absences.units.${segment.unit}`, { count: Number(segment.quantity), n: segment.quantity }, Math.ceil(Number(segment.quantity)));
};

const counts = (value: boolean | 'needs_review') => (value === 'needs_review' ? t('huvela.time_off.absences.detail.needs_review') : (value ? t('huvela.time_off.absences.detail.yes') : t('huvela.time_off.absences.detail.no')));

const notFound = computed(() => ({
  icon: 'i-lucide-calendar-x',
  title: t('huvela.time_off.absences.detail.not_found.title'),
  description: t('huvela.time_off.absences.detail.not_found.description'),
  actionLabel: t('huvela.time_off.absences.detail.not_found.action'),
  actionTo: '/huvela/time-off/absences',
}));
</script>

<template>
  <ImansPage
    id="huvela-time-off-absence"
    width="wide"
    :title="absence.data ? what(absence.data) : undefined"
  >
    <HuvelaRegion
      :query="absence"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <header class="flex flex-col gap-2">
            <h2 class="font-heading text-xl font-medium text-highlighted">
              {{ data.personName ?? t('huvela.time_off.absences.list.unnamed') }}
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <span>{{ what(data) }}</span>
              <UBadge
                :label="t(`huvela.time_off.absences.states.${data.state}`)"
                :color="STATE_COLORS[data.state]"
                variant="subtle"
              />
              <UBadge
                v-if="data.inProgress"
                :label="t('huvela.time_off.absences.list.in_progress')"
                color="info"
                variant="subtle"
              />
              <UBadge
                v-if="data.evidenceOnly"
                :label="t('huvela.time_off.absences.detail.evidence_only')"
                color="neutral"
                variant="outline"
              />
            </div>
            <div
              v-if="data.can.change || data.can.correct || data.can.cancel"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="data.can.change"
                :label="t('huvela.time_off.absences.actions.change')"
                color="neutral"
                variant="outline"
                @click="start('change')"
              />
              <UButton
                v-if="data.can.change && !data.actualReturnOn"
                :label="t('huvela.time_off.absences.actions.return')"
                color="neutral"
                variant="outline"
                @click="start('return')"
              />
              <UButton
                v-if="data.can.change"
                :label="t('huvela.time_off.absences.actions.interrupt')"
                color="neutral"
                variant="outline"
                @click="start('interrupt')"
              />
              <UButton
                v-if="data.can.correct"
                :label="t('huvela.time_off.absences.actions.correct')"
                color="neutral"
                variant="outline"
                @click="start('correct')"
              />
              <UButton
                v-if="data.can.cancel"
                :label="t('huvela.time_off.absences.actions.cancel')"
                color="error"
                variant="outline"
                @click="start('cancel')"
              />
            </div>
          </header>
          <UAlert
            v-if="data.recordsOnly"
            color="info"
            variant="subtle"
            icon="i-lucide-info"
            :title="t('huvela.time_off.absences.detail.records_only')"
          />
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.time_off.absences.detail.dates')"
              :level="3"
            />
            <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.dates') }}
                </dt>
                <dd class="tabular-nums">
                  {{ period(data.startsOn, data.endsOn) }}
                </dd>
              </div>
              <div v-if="data.expectedEnd">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.expected_end') }}
                </dt>
                <dd class="tabular-nums">
                  {{ format.date(data.expectedEnd) }}
                  <span
                    v-if="data.expectedEndEstimated"
                    class="text-sm text-muted"
                  >{{ t('huvela.time_off.absences.detail.estimate') }}</span>
                </dd>
              </div>
              <div v-if="data.actualReturnOn">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.actual_return_on') }}
                </dt>
                <dd class="tabular-nums">
                  {{ format.date(data.actualReturnOn) }}
                </dd>
              </div>
              <div v-if="data.interruptedOn">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.interrupted_on') }}
                </dt>
                <dd>
                  {{ format.date(data.interruptedOn) }}
                  <span
                    v-if="data.interruptionCause"
                    class="block text-sm text-muted"
                  >{{ data.interruptionCause }}</span>
                </dd>
              </div>
              <div v-if="data.note">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.note') }}
                </dt>
                <dd class="whitespace-pre-line">
                  {{ data.note }}
                </dd>
              </div>
              <div v-if="data.cancelReason">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.cancel_reason') }}
                </dt>
                <dd>{{ data.cancelReason }}</dd>
              </div>
              <div v-if="data.occurrenceRef">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.occurrence_ref') }}
                </dt>
                <dd>{{ t(`huvela.time_off.absences.detail.occurrence_kinds.${data.occurrenceRef.kind}`) }}</dd>
              </div>
              <div v-if="data.nexusRecognisedOn">
                <dt class="text-sm text-muted">
                  {{ t('huvela.time_off.absences.fields.nexus_recognised_on') }}
                </dt>
                <dd class="tabular-nums">
                  {{ format.date(data.nexusRecognisedOn) }}
                </dd>
              </div>
            </dl>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.time_off.absences.detail.segments')"
              :description="t('huvela.time_off.absences.detail.segments_help')"
              :level="3"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="segment in data.segments"
                :key="segment.id"
                class="flex flex-col gap-1 py-3"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium tabular-nums">{{ period(segment.startsOn, segment.endsOn) }}</span>
                  <span class="text-sm">{{ quantity(segment) }}</span>
                  <UBadge
                    v-if="segment.basis.method === 'assumed'"
                    :label="t('huvela.time_off.absences.detail.assumed')"
                    color="warning"
                    variant="subtle"
                  />
                  <UBadge
                    :label="t(`huvela.time_off.absences.detail.status.${segment.status}`)"
                    :color="segment.status === 'final' ? 'neutral' : 'warning'"
                    variant="outline"
                  />
                </div>
                <dl
                  v-if="segment.treatment"
                  class="grid grid-cols-1 gap-1 text-sm @3xl:grid-cols-3"
                >
                  <div>
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.contract_effect') }}
                    </dt>
                    <dd>{{ t(`huvela.time_off.absences.treatment.effects.${segment.treatment.contractEffect}`) }}</dd>
                  </div>
                  <div>
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.payer') }}
                    </dt>
                    <dd>{{ t(`huvela.time_off.absences.treatment.payers.${segment.treatment.payer}`) }}</dd>
                  </div>
                  <div>
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.service_time') }}
                    </dt>
                    <dd>{{ counts(segment.treatment.serviceTimeCounts) }}</dd>
                  </div>
                  <div>
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.vacation_acquisition') }}
                    </dt>
                    <dd>{{ counts(segment.treatment.countsForVacationAcquisition) }}</dd>
                  </div>
                  <div>
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.annual_bonus') }}
                    </dt>
                    <dd>{{ counts(segment.treatment.countsForAnnualBonus) }}</dd>
                  </div>
                  <div>
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.deposits') }}
                    </dt>
                    <dd>{{ counts(segment.treatment.depositsDue) }}</dd>
                  </div>
                  <div class="@3xl:col-span-3">
                    <dt class="text-muted">
                      {{ t('huvela.time_off.absences.treatment.basis') }}
                    </dt>
                    <dd>
                      {{ t(segment.treatment.basisKey) }}
                      <span
                        v-if="segment.treatment.legalSource"
                        class="text-muted"
                      >· {{ segment.treatment.legalSource }}</span>
                    </dd>
                  </div>
                </dl>
              </li>
            </ul>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.time_off.absences.detail.locks')"
              :description="t('huvela.time_off.absences.detail.locks_help')"
              :level="3"
            />
            <p
              v-if="data.locks.length === 0"
              class="text-muted"
            >
              {{ t('huvela.time_off.absences.detail.no_locks') }}
            </p>
            <ul
              v-else
              class="flex flex-col gap-1"
            >
              <li
                v-for="lock in data.locks"
                :key="lock.lockId"
              >
                {{ t('huvela.time_off.absences.preview.lock', { owner: lock.owner, from: format.date(lock.from), to: format.date(lock.to) }) }}
              </li>
            </ul>
          </UCard>
          <UCard v-if="data.history.length > data.segments.length">
            <ImansSectionHeader
              :title="t('huvela.time_off.absences.detail.history')"
              :description="t('huvela.time_off.absences.detail.history_help')"
              :level="3"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="segment in data.history"
                :key="segment.id"
                class="flex flex-wrap items-center gap-2 py-2 text-sm"
              >
                <span class="tabular-nums">{{ format.instant(segment.recordedAt) }}</span>
                <span class="tabular-nums">{{ period(segment.startsOn, segment.endsOn) }}</span>
                <UBadge
                  v-if="segment.removed"
                  :label="t('huvela.time_off.absences.detail.removed')"
                  color="neutral"
                  variant="outline"
                />
                <span
                  v-if="segment.reason"
                  class="text-muted"
                >{{ segment.reason }}</span>
              </li>
            </ul>
          </UCard>
          <AbsenceActionForm
            v-model:open="actionOpen"
            :absence="data"
            :action="action"
            @saved="absence.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
