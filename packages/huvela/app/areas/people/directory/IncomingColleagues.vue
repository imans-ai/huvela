<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * "Joining your team": the incoming cards a future manager sees (ADR 0016 item 6), the name, Job and
 * start date of each person whose applied hire or transfer makes them a report, and nothing else.
 * Shows nothing at all for anyone else, so it can sit at the top of the Directory.
 */
import { useTimeFormat } from '../../../kernel/time';
import { useIncomingColleagues } from './queries';

const { t } = useI18n();
const format = useTimeFormat();
const incoming = useIncomingColleagues();
</script>

<template>
  <section
    v-if="incoming.status === 'ready' && (incoming.data?.length ?? 0) > 0"
    class="flex flex-col gap-3"
  >
    <ImansSectionHeader
      :title="t('huvela.people.directory.incoming.title')"
      :description="t('huvela.people.directory.incoming.description')"
    />
    <ul class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
      <li
        v-for="item in incoming.data"
        :key="`${item.personId}-${item.startDate}`"
        class="flex min-h-16 items-center gap-3 rounded-md border border-dashed border-default p-3"
      >
        <PersonAvatar
          :person-id="item.personId"
          :name="item.name"
          size="lg"
          aria-hidden="true"
        />
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="truncate font-medium text-highlighted">{{ item.name }}</span>
          <span
            v-if="item.jobTitle"
            class="truncate text-sm text-muted"
          >{{ item.jobTitle }}</span>
          <span class="text-sm text-muted">
            {{ t(`huvela.people.directory.incoming.${item.kind}`, { date: format.date(item.startDate, { dateStyle: 'long' }) }) }}
          </span>
        </span>
      </li>
    </ul>
  </section>
</template>
