<script setup lang="ts">
/**
 * HR's worklist after a termination: what a termination did that no longer stands, and what it
 * could not do. Each row says it in a sentence (the absence, its old dates, the last day) with a
 * state label; "Restore" re-records or extends the absence through HR's own checks, "Leave as it
 * is" asks for a reason. A table from `@3xl`, one block per effect below it.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { typeName } from '../../types';
import DismissEffectForm from './DismissEffectForm.vue';
import { useRestoreAfterTermination, useTerminationWorklist } from './queries';
import type { TerminationEffect } from './types';

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const KEY = 'huvela.time_off_changes.terminations';
const worklist = useTerminationWorklist();
const acting = ref<TerminationEffect | null>(null);
const dismissOpen = ref(false);
const restore = useRestoreAfterTermination(() => acting.value?.id ?? '');

const date = (value: string | null) => (value ? format.date(value) : '…');
const what = (item: TerminationEffect) => (item.subjectKind === 'request'
  ? t(`${KEY}.subjects.request`)
  : item.type ? typeName(item.type, locale.value, key => t(key)) : t(`${KEY}.subjects.absence`));
const sentence = (item: TerminationEffect) => t(`${KEY}.actions.${item.action}`, {
  what: what(item),
  from: date(item.previousStartsOn),
  to: date(item.previousEndsOn),
  last: date(item.lastDay),
});
const restorable = (item: TerminationEffect) => item.state === 'restorable' && item.subjectKind === 'absence';
const color = (item: TerminationEffect) => (item.state === 'blocked' ? 'warning' : 'info');

const columns = computed(() => [
  { accessorKey: 'personName', header: t(`${KEY}.columns.person`) },
  { id: 'what', header: t(`${KEY}.columns.what`) },
  { accessorKey: 'state', header: t(`${KEY}.columns.state`) },
  { id: 'actions', header: t(`${KEY}.columns.actions`) },
]);
const empty = computed(() => ({ icon: 'i-lucide-rotate-ccw', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }));

async function onRestore(item: TerminationEffect) {
  acting.value = item;
  const done = await restore.run({}, { expectedVersion: item.version });
  if (!done) {
    toast.add({ title: restore.message ?? t('huvela.errors.internal'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.toasts.restored`), color: 'success', icon: 'i-lucide-check' });
  acting.value = null;
  await worklist.refresh();
}

function onDismiss(item: TerminationEffect) {
  acting.value = item;
  dismissOpen.value = true;
}

async function dismissed() {
  toast.add({ title: t(`${KEY}.toasts.dismissed`), color: 'success', icon: 'i-lucide-check' });
  acting.value = null;
  await worklist.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="worklist"
    :empty="empty"
  >
    <template #default="{ data }">
      <HuvelaTable
        :data="data.items"
        :caption="t(`${KEY}.title`)"
      >
        <template #table>
          <UTable
            :data="[...data.items]"
            :columns="columns"
            :caption="t(`${KEY}.title`)"
          >
            <template #personName-cell="{ row }">
              <span class="font-medium text-highlighted">{{ row.original.personName }}</span>
            </template>
            <template #what-cell="{ row }">
              <span class="whitespace-normal">{{ sentence(row.original) }}</span>
            </template>
            <template #state-cell="{ row }">
              <UBadge
                :label="t(`${KEY}.states.${row.original.state}`)"
                :color="color(row.original)"
                variant="subtle"
              />
            </template>
            <template #actions-cell="{ row }">
              <div class="flex justify-end gap-2">
                <UButton
                  v-if="restorable(row.original)"
                  :label="t(`${KEY}.restore`)"
                  :aria-label="t(`${KEY}.restore_named`, { name: row.original.personName })"
                  color="neutral"
                  variant="outline"
                  :loading="restore.pending && acting?.id === row.original.id"
                  @click="onRestore(row.original)"
                />
                <UButton
                  :label="t(`${KEY}.leave`)"
                  :aria-label="t(`${KEY}.leave_named`, { name: row.original.personName })"
                  color="neutral"
                  variant="ghost"
                  @click="onDismiss(row.original)"
                />
              </div>
            </template>
          </UTable>
        </template>
        <template #card="{ row }">
          <div class="flex flex-col gap-2 py-3">
            <span class="font-medium text-highlighted">{{ row.personName }}</span>
            <span class="text-sm text-default">{{ sentence(row) }}</span>
            <UBadge
              class="self-start"
              :label="t(`${KEY}.states.${row.state}`)"
              :color="color(row)"
              variant="subtle"
            />
            <div class="flex flex-col gap-2">
              <UButton
                v-if="restorable(row)"
                :label="t(`${KEY}.restore`)"
                color="neutral"
                variant="outline"
                class="min-h-16 justify-center"
                :loading="restore.pending && acting?.id === row.id"
                @click="onRestore(row)"
              />
              <UButton
                :label="t(`${KEY}.leave`)"
                color="neutral"
                variant="ghost"
                class="min-h-16 justify-center"
                @click="onDismiss(row)"
              />
            </div>
          </div>
        </template>
      </HuvelaTable>
      <DismissEffectForm
        v-if="acting"
        v-model:open="dismissOpen"
        :effect="acting"
        @saved="dismissed"
      />
    </template>
  </HuvelaRegion>
</template>
