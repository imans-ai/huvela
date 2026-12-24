<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../kernel/screens';
import { api, copy, type Held, type Sitting } from './model';
import ReceiptCeremony from './ReceiptCeremony.vue';

defineOptions({ name: 'IssuanceReceived' });

const { t } = useI18n();
const query = useHuvelaQuery<{ sittings: Sitting[]; direct: Held[] }>(`${api}/received`, { isEmpty: r => !r.sittings.length && !r.direct.length });
const notice = ref<{ confirmed: number; disputed: number }>();
async function afterConfirm(result: { confirmed: number; disputed: number }) {
  notice.value = result;
  await query.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <ImansSectionHeader
      :title="t(`${copy}.nav.my_received`)"
      :description="t(`${copy}.received.intro`)"
    />
    <UAlert
      v-if="notice"
      color="success"
      icon="i-lucide-circle-check"
      :title="t(`${copy}.received.saved`)"
      :description="t(`${copy}.received.saved_counts`, notice)"
    />
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-package-check', title: t(`${copy}.received.empty`) }"
    >
      <template #default="{ data }">
        <ReceiptCeremony
          v-if="data.sittings.some(sitting => sitting.lines.some(line => line.state === 'awaiting' && line.acceptanceState === 'pending'))"
          :key="data.sittings.map(row => `${row.id}:${row.version}`).join(',')"
          :sittings="data.sittings.filter(sitting => sitting.lines.some(line => line.state === 'awaiting' && line.acceptanceState === 'pending'))"
          @confirmed="afterConfirm"
        />
        <UCard v-if="data.direct.length || data.sittings.some(sitting => !sitting.lines.some(line => line.state === 'awaiting' && line.acceptanceState === 'pending'))">
          <ImansSectionHeader :title="t(`${copy}.received.history`)" />
          <ul class="divide-y divide-default">
            <li
              v-for="row in data.direct"
              :key="row.ownerRef"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 py-3"
            >
              <span>{{ row.quantity ?? 1 }} × {{ row.label }} <span v-if="row.size">({{ row.size }})</span></span>
              <UButton
                v-if="row.acceptanceId"
                to="/huvela/me/policies"
                variant="outline"
                class="min-h-16"
              >
                {{ t(`${copy}.received.owner_ack`) }}
              </UButton>
            </li>
            <template
              v-for="sitting in data.sittings"
              :key="sitting.id"
            >
              <li
                v-for="line in sitting.lines.filter(line => !sitting.lines.some(item => item.state === 'awaiting' && item.acceptanceState === 'pending'))"
                :key="line.id"
                class="flex min-h-16 flex-wrap items-center justify-between gap-2 py-3"
              >
                <span>{{ line.quantity }} × {{ line.label }}</span>
                <UBadge
                  color="neutral"
                  variant="subtle"
                >
                  {{ t(`${copy}.state.${line.outcome ?? line.state}`) }}
                </UBadge>
              </li>
            </template>
          </ul>
        </UCard>
      </template>
    </HuvelaRegion>
  </section>
</template>
