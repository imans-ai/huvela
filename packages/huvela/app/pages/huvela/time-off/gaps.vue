<script setup lang="ts">
/**
 * Personnel administration → Time off → Attendance gaps (`/huvela/time-off/gaps`): the settled days
 * time tracking expected someone and recorded no marks, each waiting for a person to classify it.
 * While time tracking is not connected, the page says so and lists nothing.
 */
import { computed, ref } from 'vue';
import { ClassifyGapForm, type GapItem, useGapWorklist } from '../../../areas/time-off';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off.handoffs.gaps.title' }],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const list = useGapWorklist();
const selected = ref<GapItem | null>(null);
const classifying = ref(false);

const canClassify = computed(() => session.can('huvela.time_off.manage'));
const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.time_off.handoffs.gaps.fields.person') },
  { id: 'date', header: t('huvela.time_off.handoffs.gaps.fields.date') },
  { id: 'expected', header: t('huvela.time_off.handoffs.gaps.fields.expected') },
  { id: 'actions', header: '' },
]);
const empty = computed(() => ({ icon: 'i-lucide-calendar-search', title: t('huvela.time_off.handoffs.gaps.empty.title'), description: t('huvela.time_off.handoffs.gaps.empty.description') }));

const expected = (gap: GapItem) => (gap.expectedSeconds === null ? '' : t('huvela.time_off.handoffs.gaps.hours', { hours: (gap.expectedSeconds / 3600).toFixed(1) }));

function open(gap: GapItem) {
  selected.value = gap;
  classifying.value = true;
}
</script>

<template>
  <ImansPage
    id="huvela-time-off-gaps"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-search"
        :title="t('huvela.time_off.handoffs.gaps.title')"
        :description="t('huvela.time_off.handoffs.gaps.intro')"
      />
    </template>
    <HuvelaRegion
      :query="list"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-3">
          <UAlert
            v-if="data.source !== 'connected'"
            color="neutral"
            variant="subtle"
            icon="i-lucide-plug-zap"
            :title="t(`huvela.time_off.handoffs.gaps.source.${data.source}`)"
          />
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.time_off.handoffs.gaps.title')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.time_off.handoffs.gaps.title')"
              >
                <template #date-cell="{ row }">
                  {{ format.date(row.original.date) }}
                </template>
                <template #expected-cell="{ row }">
                  {{ expected(row.original) }}
                </template>
                <template #actions-cell="{ row }">
                  <UButton
                    v-if="canClassify"
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.time_off.handoffs.gaps.classify')"
                    @click="open(row.original)"
                  />
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-1">
                <span class="font-medium text-highlighted">{{ row.personName }}</span>
                <span class="text-sm">{{ format.date(row.date) }} · {{ expected(row) }}</span>
                <UButton
                  v-if="canClassify"
                  color="neutral"
                  variant="outline"
                  class="self-start"
                  :label="t('huvela.time_off.handoffs.gaps.classify')"
                  @click="open(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </div>
      </template>
    </HuvelaRegion>
    <ClassifyGapForm
      v-if="selected"
      v-model:open="classifying"
      :gap="selected"
      @saved="list.refresh()"
    />
  </ImansPage>
</template>
