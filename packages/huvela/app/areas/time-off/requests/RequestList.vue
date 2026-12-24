<script setup lang="ts">
/**
 * A list of requests as large rows, phone first: the type (or "Time off" when the reader may see
 * dates only), the dates, the quantity, and the state (an approved one says scheduled, in progress or
 * taken). Each row opens the request's page.
 */
import { quantityText } from '../entitlements/words';
import { typeName } from '../types';
import { stateColor } from './forms';
import type { RequestSummary } from './types';
import { useTimeFormat } from '../../../kernel/time';

defineProps<{
  requests: readonly RequestSummary[];
  /** The page of one request. */
  link: (request: RequestSummary) => string;
  /** A name before the type, on a manager's list. */
  names?: Readonly<Record<string, string>>;
}>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const q = (request: RequestSummary) => quantityText((key, named, plural) => t(key, named, plural), request.quantity, request.unit);
const title = (request: RequestSummary) => (request.type
  ? typeName(request.type, locale.value, key => t(key))
  : t(request.kind === 'notice' ? 'huvela.time_off_requests.kinds.notice' : 'huvela.time_off_requests.kinds.request'));
const stateKey = (request: RequestSummary) => (request.phase ? `huvela.time_off_requests.phases.${request.phase}` : `huvela.time_off_requests.states.${request.state}`);
</script>

<template>
  <ul
    role="list"
    class="grid grid-cols-1 gap-3"
  >
    <li
      v-for="request in requests"
      :key="request.id"
    >
      <ULink
        :to="link(request)"
        class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
      >
        <span class="min-w-0 flex-1">
          <span class="block font-heading text-base font-medium text-highlighted">
            <template v-if="names?.[request.id]">{{ names[request.id] }} · </template>{{ title(request) }}
          </span>
          <span class="mt-1 block text-sm text-muted">
            {{ t('huvela.time_off_requests.list.dates', { from: format.date(request.from), to: format.date(request.to) }) }} · {{ q(request) }}
          </span>
        </span>
        <UBadge
          :label="t(stateKey(request))"
          :color="stateColor(request.state)"
          variant="subtle"
          class="self-start @3xl:self-center"
        />
      </ULink>
    </li>
  </ul>
</template>
