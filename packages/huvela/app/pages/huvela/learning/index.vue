<script setup lang="ts">
import { useLearningWorklists } from '../../../areas/learning';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview' }],
  permission: 'huvela.learning.view',
});

const { t, locale } = useI18n();
const query = useLearningWorklists();
const sessionDate = (value: string, timeZone: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone }).format(new Date(value));
</script>

<template>
  <ImansPage
    id="huvela-learning"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.learning.worklists.clear'), description: t('huvela.learning.worklists.description') }"
    >
      <template #default="{ data }">
        <div class="grid gap-4 @3xl:grid-cols-3">
          <UCard
            v-for="key in (['toSeal', 'signatures', 'waiting'] as const)"
            :key="key"
          >
            <ImansSectionHeader :title="t(`huvela.learning.worklists.${key}`)" />
            <p
              v-if="!data[key].length"
              class="text-muted"
            >
              {{ t('huvela.learning.worklists.none') }}
            </p>
            <ul
              v-if="key === 'signatures'"
              class="divide-y divide-default"
            >
              <li
                v-for="row in data.signatures"
                :key="row.id"
                class="space-y-1 py-3"
              >
                <UButton
                  :to="{ path: '/huvela/learning/records', query: { recordId: row.id } }"
                  variant="link"
                  :padded="false"
                  :label="row.title"
                />
                <p class="text-sm text-muted">
                  {{ row.person }} · {{ t('huvela.learning.worklists.pendingSignatures', row.total) }}
                </p>
              </li>
            </ul>
            <ul
              v-else
              class="divide-y divide-default"
            >
              <li
                v-for="row in data[key]"
                :key="row.id"
                class="space-y-1 py-3"
              >
                <UButton
                  :to="`/huvela/learning/sessions/${row.id}`"
                  variant="link"
                  :padded="false"
                  :label="row.title"
                />
                <p class="text-sm text-muted">
                  {{ sessionDate(row.endsAt, row.zone) }}<template v-if="key === 'waiting'">
                    · {{ t('huvela.learning.worklists.waitingLearners', row.total) }}
                  </template>
                </p>
              </li>
            </ul>
          </UCard>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
