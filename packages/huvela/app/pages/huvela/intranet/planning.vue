<script setup lang="ts">
/**
 * Planning (`/huvela/intranet/planning`): what the communicator speaks for that is in review,
 * scheduled, published or expiring, from two weeks ago to six weeks ahead, by date, with the Issuer
 * and Space, and announcements for the same Audience on the same day marked as a collision. A table
 * from `@3xl`, one block per item below it.
 */
import { computed, ref } from 'vue';
import { type PlanningItem, spaceName, usePlanning } from '../../../areas/intranet';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.planning' }],
  permission: 'huvela.intranet.announce',
});

const { t } = useI18n();
const format = useTimeFormat();
const from = ref('');
const to = ref('');
const planning = usePlanning(() => ({ from: from.value || undefined, to: to.value || undefined }));
const audiences = computed(() => [...new Set((planning.data?.items ?? []).flatMap(item => item.audienceVersion ? [item.audienceVersion] : []))]);
const audience = (item: PlanningItem) => item.audienceVersion
  ? t('huvela.intranet.welcome.audience_group', { number: audiences.value.indexOf(item.audienceVersion) + 1 })
  : t('huvela.intranet.welcome.whole_space');
const columns = computed(() => [
  { accessorKey: 'at', header: t('huvela.intranet.publications.planning.when') },
  { accessorKey: 'title', header: t('huvela.intranet.publications.fields.title') },
  { accessorKey: 'issuer', header: t('huvela.intranet.publications.fields.issuer') },
  { accessorKey: 'space', header: t('huvela.intranet.publications.fields.space') },
  { accessorKey: 'audienceVersion', header: t('huvela.intranet.welcome.audience') },
  { accessorKey: 'lifecycle', header: t('huvela.intranet.publications.planning.state') },
  { accessorKey: 'expiresAt', header: t('huvela.intranet.publications.fields.expires_at') },
]);
const when = (item: PlanningItem) => item.day ? format.date(item.day) : '—';
</script>

<template>
  <ImansPage
    id="huvela-intranet-planning"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-range"
        :title="t('huvela.intranet.nav.planning')"
        :description="t('huvela.intranet.nav.planning_description')"
      />
    </template>
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap gap-3">
        <UFormField :label="t('huvela.intranet.welcome.from')">
          <UInput
            v-model="from"
            type="date"
          />
        </UFormField>
        <UFormField :label="t('huvela.intranet.welcome.to')">
          <UInput
            v-model="to"
            type="date"
          />
        </UFormField>
      </div>
      <UButton
        class="self-start"
        icon="i-lucide-plus"
        :label="t('huvela.intranet.feed.new_announcement')"
        to="/huvela/intranet/announcements/new"
      />
      <HuvelaRegion
        :query="planning"
        :empty="{ icon: 'i-lucide-calendar-range', title: t('huvela.intranet.publications.planning.empty_title'), description: t('huvela.intranet.publications.planning.empty_description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.intranet.nav.planning')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.intranet.nav.planning')"
              >
                <template #at-cell="{ row }">
                  {{ when(row.original) }}
                </template>
                <template #title-cell="{ row }">
                  <NuxtLink
                    :to="`/huvela/intranet/announcements/${row.original.id}`"
                    class="font-medium text-highlighted hover:underline"
                  >
                    {{ row.original.title }}
                  </NuxtLink>
                </template>
                <template #space-cell="{ row }">
                  {{ spaceName(row.original.space, t) }}
                </template>
                <template #audienceVersion-cell="{ row }">
                  {{ audience(row.original) }}
                </template>
                <template #lifecycle-cell="{ row }">
                  <span class="flex flex-wrap gap-1">
                    <UBadge
                      variant="subtle"
                      color="neutral"
                      :label="t(`huvela.intranet.publications.lifecycles.${row.original.lifecycle}`)"
                    />
                    <UBadge
                      v-if="row.original.collision"
                      variant="outline"
                      color="warning"
                      icon="i-lucide-copy"
                      :label="t('huvela.intranet.publications.planning.collision')"
                    />
                  </span>
                </template>
                <template #expiresAt-cell="{ row }">
                  {{ row.original.expiresAt ? format.instant(row.original.expiresAt) : '—' }}
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <NuxtLink
                :to="`/huvela/intranet/announcements/${row.id}`"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <span class="font-medium text-highlighted">{{ row.title }}</span>
                <span class="text-sm text-muted">{{ when(row) }} · {{ row.issuer }} · {{ spaceName(row.space, t) }} · {{ audience(row) }}</span>
                <span class="flex flex-wrap gap-1">
                  <UBadge
                    variant="subtle"
                    color="neutral"
                    :label="t(`huvela.intranet.publications.lifecycles.${row.lifecycle}`)"
                  />
                  <UBadge
                    v-if="row.collision"
                    variant="outline"
                    color="warning"
                    icon="i-lucide-copy"
                    :label="t('huvela.intranet.publications.planning.collision')"
                  />
                </span>
              </NuxtLink>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
