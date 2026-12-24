<script setup lang="ts">
/**
 * The documents a relationship needs, each with its state: what is missing, invalid (expired, or
 * past its renewal), waiting for review, expiring, held outside Huvela (with the reason) or in
 * order. A requirement that blocks the confirmation says so; an open request shows its due date.
 * HR reviews an upload from its row (`review`). Large rows that work at phone width.
 */
import { useTimeFormat } from '../../../../kernel/time';
import { type RequirementStatus, STATE_COLORS, byUrgency, labelOr } from './types';

const props = defineProps<{ statuses: readonly RequirementStatus[]; mayReview: boolean }>();
const emit = defineEmits<{ review: [status: RequirementStatus] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.people.requirements_documents';
const label = (status: RequirementStatus) => labelOr(key => t(key), status.labelKey, status.type);
const rows = () => byUrgency(props.statuses);

function detail(status: RequirementStatus): string | null {
  if (status.heldOutside) return t(`${KEY}.list.held_outside`, { reason: status.heldOutside.reason });
  if (status.request) {
    const key = status.request.overdue ? 'request_overdue' : status.request.state === 'submitted' ? 'request_submitted' : 'request_open';
    return t(`${KEY}.list.${key}`, { date: format.date(status.request.dueOn) });
  }
  if (status.renewOn) return t(`${KEY}.list.renew_on`, { date: format.date(status.renewOn) });
  return null;
}
</script>

<template>
  <ul
    role="list"
    class="grid grid-cols-1 gap-3"
  >
    <li
      v-for="status in rows()"
      :key="status.key"
      class="flex min-h-16 flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
    >
      <UIcon
        name="i-lucide-file-check"
        class="hidden size-6 shrink-0 text-dimmed @3xl:block"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="font-medium text-highlighted">
          {{ label(status) }}
        </p>
        <p
          v-if="detail(status)"
          class="mt-1 text-sm text-muted"
        >
          {{ detail(status) }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          v-if="status.severity === 'block' && status.state !== 'satisfied' && status.state !== 'held_outside'"
          :label="t(`${KEY}.list.blocks`)"
          color="error"
          variant="outline"
        />
        <UBadge
          :label="t(`${KEY}.states.${status.state}`)"
          :color="STATE_COLORS[status.state]"
          variant="subtle"
        />
        <UButton
          v-if="mayReview && status.state === 'unverified' && status.documentId"
          :label="t(`${KEY}.review.open`)"
          color="neutral"
          variant="outline"
          @click="emit('review', status)"
        />
      </div>
    </li>
  </ul>
</template>
