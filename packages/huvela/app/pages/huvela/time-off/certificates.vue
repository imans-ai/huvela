<script setup lang="ts">
/**
 * Time off › Certificates (`/huvela/time-off/certificates`): the certificate review queue, the only
 * route that opens certificate files. Open certificates first (received, waiting for information);
 * opening one (`?certificate=<id>`) shows its facts, the decision and the file behind a stated
 * reason. Without a Grant carrying the clinical class, the queue shows nothing.
 */
import { computed, ref } from 'vue';
import { type Certificate, CertificateReviewPanel, certificateColor, useCertificateQueue } from '../../../areas/time-off';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off.nav.certificates' }],
  permission: 'huvela.time_off.certificates_review',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const router = useRouter();
const KEY = 'huvela.time_off.leaves.queue';
const state = ref<'open' | 'accepted' | 'rejected'>('open');
const queue = useCertificateQueue(state);
const stateItems = computed(() => (['open', 'accepted', 'rejected'] as const).map(value => ({ value, label: t(`${KEY}.filters.${value}`) })));
const selectedId = computed(() => (typeof route.query.certificate === 'string' ? route.query.certificate : null));
const selected = computed<Certificate | null>(() => queue.data?.items.find(item => item.id === selectedId.value) ?? null);

const columns = computed(() => [
  { accessorKey: 'personName', header: t(`${KEY}.columns.person`) },
  { accessorKey: 'receivedAt', header: t(`${KEY}.columns.received`) },
  { accessorKey: 'periodFrom', header: t(`${KEY}.columns.period`) },
  { accessorKey: 'reviewState', header: t(`${KEY}.columns.state`) },
  { id: 'actions', header: '' },
]);

const period = (item: Certificate) => (item.periodFrom ? t(`${KEY}.period`, { from: format.date(item.periodFrom), to: item.periodTo ? format.date(item.periodTo) : '…' }) : t(`${KEY}.no_period`));

function open(item: Certificate) {
  router.push({ query: { ...route.query, certificate: item.id } });
}

function close() {
  const query = { ...route.query };
  delete query.certificate;
  router.push({ query });
}

async function reviewed() {
  await queue.refresh();
  close();
}

const empty = computed(() => ({ icon: 'i-lucide-file-heart', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }));
</script>

<template>
  <ImansPage
    id="huvela-time-off-certificates"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="state"
            :items="stateItems"
            :aria-label="t(`${KEY}.filter`)"
            class="w-full @3xl:w-56"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-6">
      <section
        v-if="selected"
        class="flex flex-col gap-4 rounded-md border border-default bg-default p-4"
        :aria-label="t(`${KEY}.detail`)"
      >
        <UButton
          :label="t(`${KEY}.back`)"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          class="self-start"
          @click="close"
        />
        <CertificateReviewPanel
          :key="selected.id"
          :certificate="selected"
          @reviewed="reviewed"
        />
      </section>
      <HuvelaRegion
        :query="queue"
        :empty="empty"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.time_off.nav.certificates')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.time_off.nav.certificates')"
              >
                <template #personName-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ row.original.personName }}</span>
                </template>
                <template #receivedAt-cell="{ row }">
                  {{ format.instant(row.original.receivedAt) }}
                </template>
                <template #periodFrom-cell="{ row }">
                  {{ period(row.original) }}
                </template>
                <template #reviewState-cell="{ row }">
                  <UBadge
                    :label="t(`huvela.time_off.leaves.certificate_states.${row.original.reviewState}`)"
                    :color="certificateColor(row.original.reviewState)"
                    variant="subtle"
                  />
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="t(`${KEY}.open`)"
                      :aria-label="t(`${KEY}.open_named`, { name: row.original.personName })"
                      color="neutral"
                      variant="outline"
                      @click="open(row.original)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2 py-3">
                <span class="font-medium text-highlighted">{{ row.personName }}</span>
                <span class="text-sm text-muted">{{ format.instant(row.receivedAt) }} · {{ period(row) }}</span>
                <UBadge
                  class="self-start"
                  :label="t(`huvela.time_off.leaves.certificate_states.${row.reviewState}`)"
                  :color="certificateColor(row.reviewState)"
                  variant="subtle"
                />
                <UButton
                  class="self-start"
                  :label="t(`${KEY}.open`)"
                  color="neutral"
                  variant="outline"
                  @click="open(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
