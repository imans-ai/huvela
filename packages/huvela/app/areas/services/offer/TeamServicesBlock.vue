<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { serviceName } from './labels';
import type { ServiceView } from './types';

interface TeamStatus {
  readonly services: readonly ServiceView[];
  readonly requests: readonly { relationshipId: string; name: string | null; state: string }[];
  readonly contacts: readonly { personId: string; name: string | null }[];
  readonly canSetAway: boolean;
}

const key = 'huvela.services.team';
const { t, locale } = useI18n();
const team = useHuvelaQuery<TeamStatus>('/api/huvela/ui/services/team');
</script>

<template>
  <section
    id="services-team"
    class="flex flex-col gap-4"
    :aria-label="t(`${key}.title`)"
  >
    <ImansSectionHeader :title="t(`${key}.title`)" />
    <HuvelaRegion :query="team">
      <template #default="{ data }">
        <UButton
          v-if="data.canSetAway"
          to="/huvela/me/away"
          color="neutral"
          variant="outline"
          class="min-h-16 self-start"
          :label="t(`${key}.away`)"
        />
        <ul v-if="data.services.length">
          <li
            v-for="service in data.services"
            :key="service.key"
          >
            <NuxtLink
              :to="service.href"
              class="flex min-h-16 items-center border-b border-default text-primary"
            >
              {{ serviceName(service, locale, (label) => t(label)) }}
            </NuxtLink>
          </li>
        </ul>
        <div class="flex flex-col gap-2">
          <ImansSectionHeader :title="t(`${key}.status`)" />
          <p
            v-if="!data.requests.length"
            class="text-sm text-muted"
          >
            {{ t(`${key}.no_status`) }}
          </p>
          <ul v-else>
            <li
              v-for="(row, index) in data.requests"
              :key="`${row.relationshipId}-${index}`"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-default"
            >
              <span>{{ row.name ?? '—' }}</span>
              <UBadge
                color="neutral"
                variant="soft"
                :label="t(`huvela.services.requests.states.${row.state}`)"
              />
            </li>
          </ul>
        </div>
        <div
          v-if="data.contacts.length"
          class="flex flex-col gap-2"
        >
          <ImansSectionHeader :title="t(`${key}.contacts`)" />
          <p class="text-sm text-muted">
            {{ t(`${key}.contacts_help`) }}
          </p>
          <ul>
            <li
              v-for="person in data.contacts"
              :key="person.personId"
              class="flex min-h-16 items-center border-b border-default"
            >
              {{ person.name ?? '—' }}
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
