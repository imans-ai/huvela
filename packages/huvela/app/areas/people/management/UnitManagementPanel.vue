<script setup lang="ts">
/**
 * The management panel of `org`'s unit page (registered with `registerUnitPanel`): on the date the
 * page reads, the unit's head, an Acting Manager covering the headship, whom an ordinary member
 * reports to and how (a vacant headship walks up the tree), the appointments with their periods, and
 * the members the viewer may see. HR appoints a head or an Acting Manager, or ends an appointment,
 * from here, always after seeing the access diff.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import AppointmentForm from './AppointmentForm.vue';
import { useUnitManagement } from './queries';
import { type AppointmentAction, type UnitAppointment, sourceKey } from './types';

const props = defineProps<{ unitId: string; on: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const management = useUnitManagement(() => props.unitId, () => props.on);
const formOpen = ref(false);
const action = ref<AppointmentAction>('head');
const ending = ref<UnitAppointment | null>(null);
const day = computed(() => management.data?.on ?? props.on);

function openForm(next: AppointmentAction, appointment: UnitAppointment | null = null) {
  action.value = next;
  ending.value = appointment;
  formOpen.value = true;
}

const period = (appointment: UnitAppointment) => (appointment.until
  ? t('huvela.people.management.unit.period', { from: format.date(appointment.from), until: format.date(appointment.until) })
  : t('huvela.people.management.unit.period_open', { from: format.date(appointment.from) }));
</script>

<template>
  <HuvelaRegion :query="management">
    <template #default="{ data }">
      <div class="flex flex-col gap-4">
        <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-3">
          <div class="flex flex-col gap-1">
            <dt class="text-sm text-muted">
              {{ t('huvela.people.management.unit.head') }}
            </dt>
            <dd class="text-sm text-highlighted">
              {{ data.head?.name ?? t('huvela.people.management.unit.vacant') }}
            </dd>
          </div>
          <div
            v-if="data.acting"
            class="flex flex-col gap-1"
          >
            <dt class="text-sm text-muted">
              {{ t('huvela.people.management.unit.acting') }}
            </dt>
            <dd class="text-sm text-highlighted">
              {{ data.acting.name ?? t('huvela.people.management.unknown_person') }}
            </dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="text-sm text-muted">
              {{ t('huvela.people.management.unit.members_report_to') }}
            </dt>
            <dd class="text-sm text-highlighted">
              {{ data.membersReportTo.manager?.name ?? t('huvela.people.management.diff.nobody') }}
              <UBadge
                color="neutral"
                variant="subtle"
                :label="t(sourceKey(data.membersReportTo.source))"
              />
            </dd>
          </div>
        </dl>

        <div
          v-if="data.canManage"
          class="flex flex-wrap gap-2"
        >
          <UButton
            :label="t('huvela.people.management.unit.appoint_head')"
            icon="i-lucide-user-round-check"
            color="neutral"
            variant="outline"
            @click="openForm('head')"
          />
          <UButton
            :label="t('huvela.people.management.unit.appoint_acting')"
            icon="i-lucide-user-round-cog"
            color="neutral"
            variant="outline"
            @click="openForm('acting')"
          />
        </div>

        <section class="flex flex-col gap-2">
          <h4 class="text-sm font-medium text-highlighted">
            {{ t('huvela.people.management.unit.appointments') }}
          </h4>
          <p
            v-if="data.appointments.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.management.unit.no_appointments') }}
          </p>
          <ul
            v-else
            class="flex flex-col divide-y divide-default rounded-md border border-default"
          >
            <li
              v-for="appointment in data.appointments"
              :key="appointment.id"
              class="flex flex-wrap items-center justify-between gap-2 p-3"
            >
              <div class="flex min-w-0 flex-col gap-1">
                <span class="text-sm text-highlighted">
                  {{ appointment.holder.name ?? t('huvela.people.management.unknown_person') }}
                  <UBadge
                    :color="appointment.role === 'acting' ? 'warning' : 'neutral'"
                    variant="subtle"
                    :label="t(`huvela.people.management.roles.${appointment.role}`)"
                  />
                  <UBadge
                    v-if="appointment.current"
                    color="success"
                    variant="subtle"
                    :label="t('huvela.people.management.unit.current')"
                  />
                </span>
                <span class="text-sm text-muted">{{ period(appointment) }}</span>
              </div>
              <UButton
                v-if="data.canManage && (appointment.until === null || appointment.until >= day)"
                :label="t('huvela.people.management.unit.end')"
                color="neutral"
                variant="ghost"
                @click="openForm('end', appointment)"
              />
            </li>
          </ul>
        </section>

        <section class="flex flex-col gap-2">
          <h4 class="text-sm font-medium text-highlighted">
            {{ t('huvela.people.management.unit.members', { count: data.memberCount }, data.memberCount) }}
          </h4>
          <p
            v-if="data.members === null"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.management.unit.members_hidden') }}
          </p>
          <ul
            v-else-if="data.members.length > 0"
            class="flex flex-wrap gap-2"
          >
            <li
              v-for="member in data.members"
              :key="member.relationshipId"
            >
              <UBadge
                color="neutral"
                variant="outline"
                :label="member.name ?? t('huvela.people.management.unknown_person')"
              />
            </li>
          </ul>
        </section>
      </div>

      <AppointmentForm
        v-model:open="formOpen"
        :action="action"
        :unit-id="unitId"
        :appointment="ending"
        :on="day"
        @saved="management.refresh()"
      />
    </template>
  </HuvelaRegion>
</template>
