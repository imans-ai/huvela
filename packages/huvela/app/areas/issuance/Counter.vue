<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../kernel/screens';
import { api, copy } from './model';
import PickList from './PickList.vue';

defineOptions({ name: 'IssuanceCounter' });

const { t } = useI18n();
const text = ref('');
const worker = ref<{ value: string; label: string }>();
const workers = useHuvelaQuery<{ value: string; label: string }[]>(`${api}/workers`, { query: () => ({ text: text.value.trim() }), isEmpty: rows => !rows.length });
</script>

<template>
  <section class="flex flex-col gap-6">
    <ImansSectionHeader
      :title="t(`${copy}.nav.group`)"
      :description="t(`${copy}.nav.counter_description`)"
    />
    <UCard>
      <div
        v-if="worker"
        class="flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <p class="text-sm text-muted">
            {{ t(`${copy}.counter.worker`) }}
          </p>
          <p class="font-medium">
            {{ worker.label }}
          </p>
        </div>
        <UButton
          variant="outline"
          icon="i-lucide-user-round-search"
          @click="worker = undefined"
        >
          {{ t(`${copy}.counter.change`) }}
        </UButton>
      </div>
      <div
        v-else
        class="flex flex-col gap-3"
      >
        <UFormField
          :label="t(`${copy}.counter.worker`)"
          :hint="t(`${copy}.counter.search_hint`)"
        >
          <UInput
            v-model="text"
            icon="i-lucide-search"
            maxlength="100"
            class="w-full"
          />
        </UFormField>
        <HuvelaRegion
          v-if="text.trim().length >= 2"
          :query="workers"
          :empty="{ icon: 'i-lucide-users', title: t(`${copy}.counter.no_workers`) }"
        >
          <template #default="{ data }">
            <div class="flex flex-col items-start gap-2">
              <UButton
                v-for="entry in data"
                :key="entry.value"
                variant="ghost"
                icon="i-lucide-user-round"
                class="min-h-12 text-start"
                @click="worker = entry"
              >
                {{ entry.label }}
              </UButton>
            </div>
          </template>
        </HuvelaRegion>
      </div>
    </UCard>
    <PickList
      v-if="worker"
      :key="worker.value"
      :relationship-id="worker.value"
    />
  </section>
</template>
