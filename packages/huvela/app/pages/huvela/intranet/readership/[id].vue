<script setup lang="ts">
/**
 * Readership of one announcement and, for a confirmation-required one, the publishing team's
 * Follow-up List within the Grant population (`/huvela/intranet/readership/[id]`). Totals are live;
 * a breakdown by one dimension exists only at the frozen checkpoints, with cells under five shown
 * as "fewer than 5" and none under ten addressed. Attested is never added into confirmed. The list
 * is states only, by name, with no export or print; the team's one manual reminder per version is
 * here.
 */
import { computed } from 'vue';
import { type Checkpoint, type Dimension, FollowUpList, usePublisherFollowUp, useReadership, useRemindPending } from '../../../../areas/intranet';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.planning', to: '/huvela/intranet/planning' }, { labelKey: 'huvela.intranet.breadcrumbs.readership' }],
  permission: 'huvela.intranet.readership_view',
});

const { t } = useI18n();
const toast = useToast();
const route = useRoute();
const id = computed(() => String(route.params.id));
const readership = useReadership(id);
const list = usePublisherFollowUp(id);
const remind = useRemindPending(id);

const TOTALS = ['addressed', 'signIn', 'opened', 'confirmedPersonal', 'confirmedKiosk', 'attested', 'pending', 'notApplicable'] as const;
const value = (count: number | null) => (count === null ? '—' : String(count));
const checkpointTitle = (checkpoint: Checkpoint, dimension: Dimension) => t('huvela.intranet.announcements.readership.checkpoint', {
  checkpoint: t(`huvela.intranet.announcements.readership.checkpoints.${checkpoint}`),
  dimension: t(`huvela.intranet.announcements.readership.dimensions.${dimension}`),
});

async function onRemind() {
  const done = await remind.run({});
  if (!done) {
    toast.add({ title: remind.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.intranet.announcements.readership.reminded', { count: done.reminded }, done.reminded), color: 'success' });
  await list.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-readership-id"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-chart-no-axes-column"
        :title="readership.data?.publication.title ?? t('huvela.intranet.breadcrumbs.readership')"
        :description="t('huvela.intranet.announcements.readership.description')"
      />
    </template>
    <div class="flex flex-col gap-8">
      <HuvelaRegion :query="readership">
        <template #default="{ data }">
          <div class="flex flex-col gap-6">
            <section class="flex flex-col gap-3">
              <ImansSectionHeader :title="t('huvela.intranet.announcements.readership.totals')" />
              <dl class="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
                <div
                  v-for="key in TOTALS"
                  :key="key"
                  class="flex flex-col gap-1 rounded-md border border-default p-3"
                >
                  <dt class="text-sm text-muted">
                    {{ t(`huvela.intranet.announcements.readership.columns.${key}`) }}
                  </dt>
                  <dd class="font-heading text-lg font-semibold tabular-nums">
                    {{ value(data.totals[key]) }}
                  </dd>
                </div>
              </dl>
            </section>
            <section class="flex flex-col gap-3">
              <ImansSectionHeader :title="t('huvela.intranet.announcements.readership.breakdowns')" />
              <p
                v-if="data.checkpoints.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.intranet.announcements.readership.no_breakdown') }}
              </p>
              <div
                v-for="item in data.checkpoints"
                :key="`${item.checkpoint}-${item.dimension}`"
                class="flex flex-col gap-2"
              >
                <h3 class="font-heading text-base font-medium text-highlighted">
                  {{ checkpointTitle(item.checkpoint, item.dimension) }}
                </h3>
                <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
                  <li
                    v-for="(cell, index) in item.cells"
                    :key="cell.key"
                    class="flex min-h-11 flex-col gap-1 px-4 py-2 @3xl:flex-row @3xl:items-center @3xl:justify-between"
                  >
                    <span>{{ t('huvela.intranet.announcements.readership.cell', { number: index + 1 }) }}</span>
                    <span
                      v-if="cell.counts"
                      class="text-sm tabular-nums"
                    >
                      {{ t('huvela.intranet.announcements.readership.cell_counts', { addressed: cell.counts.addressed, opened: cell.counts.opened, confirmed: cell.counts.confirmedPersonal + cell.counts.confirmedKiosk, attested: cell.counts.attested }) }}
                    </span>
                    <span
                      v-else
                      class="text-sm text-muted"
                    >
                      {{ t('huvela.intranet.announcements.readership.suppressed') }}
                    </span>
                  </li>
                </ul>
              </div>
            </section>
          </div>
        </template>
      </HuvelaRegion>

      <section
        v-if="readership.data?.publication.confirmationRequired"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader :title="t('huvela.intranet.announcements.follow_up.title')" />
        <HuvelaRegion :query="list">
          <template #default="{ data }">
            <div class="flex flex-col gap-4">
              <FollowUpList :view="data" />
              <UButton
                v-if="data.canRemind"
                class="self-start"
                color="neutral"
                variant="outline"
                icon="i-lucide-bell"
                :loading="remind.pending"
                :label="t('huvela.intranet.announcements.readership.remind')"
                @click="onRemind"
              />
            </div>
          </template>
        </HuvelaRegion>
      </section>
    </div>
  </ImansPage>
</template>
