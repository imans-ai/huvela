<script setup lang="ts">
/**
 * Time tracking › One Time Sheet (`/huvela/time/sheets/[id]`): its gates (and waiving the review or
 * acquisition gate with a reason), its days, its versions, the provisional statement while open,
 * Carried Differences; reopening a closed sheet as a new version, with a reason.
 */
import { computed, ref } from 'vue';
import { failedGates, sheetColor, useReopenSheet, useSheetDetail, useWaiveGate } from '../../../../areas/worktime';
import { useAccess } from '../../../../kernel/access';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' },
    { labelKey: 'huvela.worktime.breadcrumbs.sheets', to: '/huvela/time/sheets' },
    { labelKey: 'huvela.worktime.breadcrumbs.sheet' },
  ],
  permission: 'huvela.time.view',
});

const { t } = useI18n();
const format = useImansFormat();
const toast = useToast();
const route = useRoute();
const router = useRouter();
const { mayUse } = useAccess();
const KEY = 'huvela.worktime.closing.detail';
const id = computed(() => String(route.params.id ?? ''));
const sheet = useSheetDetail('time', id);
const reason = ref('');
const waive = useWaiveGate(id);
const reopen = useReopenSheet(id);

async function onWaive(gate: 'manager_review' | 'acquisition') {
  const done = await waive.run({ gate, reason: reason.value });
  if (!done) {
    toast.add({ title: waive.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  reason.value = '';
  await sheet.refresh();
}

async function onReopen(version: number) {
  const done = await reopen.run({ reason: reason.value }, { expectedVersion: version });
  if (!done) {
    toast.add({ title: reopen.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  reason.value = '';
  await router.push(`/huvela/time/sheets/${done.sheetId}`);
}
</script>

<template>
  <ImansPage
    id="huvela-time-sheet"
    width="full"
  >
    <HuvelaRegion :query="sheet">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-heading text-base font-medium text-highlighted">
              {{ t(`${KEY}.heading`, { name: data.name ?? '', from: format.date(data.startsOn), to: format.date(data.endsOn), version: data.sheetVersion }) }}
            </span>
            <UBadge
              :label="t(`huvela.worktime.closing.states.${data.computedState}`)"
              :color="sheetColor(data.computedState)"
              variant="subtle"
            />
          </div>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t(`${KEY}.gates`)" />
            <ul
              role="list"
              class="grid grid-cols-1 gap-2 @3xl:grid-cols-2"
            >
              <li
                v-for="gate in data.gates"
                :key="gate.gate"
                class="flex min-h-16 items-center justify-between gap-3 rounded-md border border-default p-4"
              >
                <span>{{ t(`huvela.worktime.closing.gates.${gate.gate}`) }}</span>
                <UBadge
                  :label="gate.waived ? t(`${KEY}.waived`) : gate.passed ? t(`${KEY}.passed`) : t(`${KEY}.blocked`, { count: gate.count })"
                  :color="gate.passed ? 'success' : 'error'"
                  variant="subtle"
                />
              </li>
            </ul>
            <div
              v-if="mayUse('huvela.time.close') && (failedGates(data.gates).length > 0 || data.state === 'closed')"
              class="flex flex-col gap-2"
            >
              <UInput
                v-model="reason"
                :placeholder="t(`${KEY}.reason`)"
                class="w-full"
              />
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="failedGates(data.gates).includes('manager_review')"
                  :label="t(`${KEY}.waive_review`)"
                  color="neutral"
                  variant="outline"
                  :disabled="reason.trim() === ''"
                  @click="onWaive('manager_review')"
                />
                <UButton
                  v-if="failedGates(data.gates).includes('acquisition')"
                  :label="t(`${KEY}.waive_acquisition`)"
                  color="neutral"
                  variant="outline"
                  :disabled="reason.trim() === ''"
                  @click="onWaive('acquisition')"
                />
                <UButton
                  v-if="data.state === 'closed' && mayUse('huvela.time.reopen')"
                  :label="t(`${KEY}.reopen`)"
                  color="warning"
                  :disabled="reason.trim() === ''"
                  :loading="reopen.pending"
                  @click="onReopen(data.version)"
                />
              </div>
            </div>
          </section>
          <section
            v-if="data.versions.length > 1"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t(`${KEY}.versions`)" />
            <ul
              role="list"
              class="flex flex-col gap-2"
            >
              <li
                v-for="version in data.versions"
                :key="version.id"
                class="text-sm"
              >
                {{ t(`${KEY}.version_line`, { version: version.sheetVersion, state: t(`huvela.worktime.closing.states.${version.state}`) }) }}
                <span
                  v-if="version.reopenReason"
                  class="text-muted"
                > · {{ version.reopenReason }}</span>
              </li>
            </ul>
          </section>
          <section
            v-if="data.carried.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t(`${KEY}.carried`)" />
            <ul
              role="list"
              class="flex flex-col gap-2 text-sm"
            >
              <li
                v-for="item in data.carried"
                :key="item.id"
              >
                {{ item.originCompetence }}{{ item.originDay ? ` · ${format.date(item.originDay)}` : '' }}
              </li>
            </ul>
          </section>
          <iframe
            v-if="data.statement"
            :title="t(`${KEY}.statement`)"
            :srcdoc="data.statement.html"
            sandbox=""
            class="h-[70vh] w-full rounded-md border border-default bg-white"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
