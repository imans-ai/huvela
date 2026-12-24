<script setup lang="ts">
/**
 * The changes and requests of a Person, newest first, as large rows: the field group, who made it
 * (the person, or HR), its state and dates, a Correction marked as such, the person's note and the
 * decider's comment. Works at phone width.
 */
import type { ChangeRequest } from './types';
import { requestColor } from './types';

defineProps<{ requests: readonly ChangeRequest[]; mode: 'self' | 'staff' }>();

const { t } = useI18n();
const format = useImansFormat();
const KEY = 'huvela.people.identity_personal_data';
const when = (request: ChangeRequest) => format.date((request.appliedAt ?? request.decidedAt ?? request.submittedAt ?? request.createdAt).slice(0, 10));
</script>

<template>
  <p
    v-if="requests.length === 0"
    class="text-sm text-muted"
  >
    {{ t(`${KEY}.history.empty`) }}
  </p>
  <ul
    v-else
    role="list"
    class="grid grid-cols-1 gap-3"
  >
    <li
      v-for="request in requests"
      :key="request.id"
      class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-heading text-base font-medium text-highlighted">
          {{ t(`${KEY}.groups.${request.group}.title`) }}
        </span>
        <UBadge
          :label="t(`${KEY}.states.${request.state}`)"
          :color="requestColor(request.state)"
          variant="subtle"
        />
        <UBadge
          v-if="request.kind === 'correction'"
          :label="t(`${KEY}.kinds.correction`)"
          color="neutral"
          variant="outline"
        />
      </div>
      <p class="text-sm text-muted">
        {{ t(request.bySelf ? (mode === 'self' ? `${KEY}.history.by_you` : `${KEY}.history.by_person`) : `${KEY}.history.by_hr`) }} · {{ when(request) }}
      </p>
      <p
        v-if="request.note"
        class="text-sm text-default"
      >
        {{ request.note }}
      </p>
      <p
        v-if="request.decisionComment"
        class="text-sm text-default"
      >
        <span class="font-medium">{{ t(`${KEY}.history.decider_said`) }}</span> {{ request.decisionComment }}
      </p>
    </li>
  </ul>
</template>
