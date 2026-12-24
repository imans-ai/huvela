<script setup lang="ts">
/**
 * Work access (`/huvela/assets/work-access`; ADR 0085): the access Custodian's queue (to grant,
 * awaiting approval, removals due and scheduled, failed removals, overdue reviews) and the reviews
 * waiting on the viewer. A removal is "requested" until someone confirms it; the hourly tick is the
 * precision and the screen says so.
 */
import { computed, ref } from 'vue';
import { AccessActionForm, type AccessAction, type AccessActionTarget, HolderLine, type WorkAccessRow, useAccessQueue, useWorkAccessCommands } from '../../../areas/assets';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.assets.nav.work_access' }],
  permission: 'huvela.work_access.view',
});

const { t } = useI18n();
const session = useImansSession();
const canFulfil = computed(() => session.can('huvela.work_access.fulfil'));
const queue = useAccessQueue();
const commands = useWorkAccessCommands();
const formOpen = ref(false);
const action = ref<AccessAction>('activate');
const target = ref<AccessActionTarget>({});
function act(next: AccessAction, row: WorkAccessRow) {
  action.value = next;
  target.value = { accessId: row.id, version: row.version, accountIdentifier: row.accountIdentifier };
  formOpen.value = true;
}
async function confirm(row: WorkAccessRow) {
  if (await commands.confirmRemoval.run({ accessId: row.id }, { expectedVersion: row.version })) await queue.refresh();
}
const sections = computed(() => [
  { key: 'toGrant', rows: queue.data?.toGrant ?? [] },
  { key: 'removalsDue', rows: queue.data?.removalsDue ?? [] },
  { key: 'removalsFailed', rows: queue.data?.removalsFailed ?? [] },
  { key: 'removalsScheduled', rows: queue.data?.removalsScheduled ?? [] },
  { key: 'awaitingApproval', rows: queue.data?.awaitingApproval ?? [] },
] as const);
</script>

<template>
  <ImansPage
    id="huvela-assets-work-access"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-key-round"
        :title="t('huvela.assets.nav.work_access')"
        :description="t('huvela.assets.work_access.queue.description')"
      />
    </template>
    <HuvelaRegion
      :query="queue"
      :empty="{ icon: 'i-lucide-key-round', title: t('huvela.assets.work_access.queue.empty_title'), description: t('huvela.assets.work_access.queue.empty_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <template
            v-for="section in sections"
            :key="section.key"
          >
            <section
              v-if="section.rows.length > 0"
              class="flex flex-col gap-2"
            >
              <ImansSectionHeader :title="t(`huvela.assets.work_access.queue.${section.key}`, section.rows.length)" />
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="row in section.rows"
                  :key="row.id"
                  class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
                >
                  <div class="flex flex-col gap-1">
                    <HolderLine :holder="row.holder" />
                    <span class="text-sm">{{ row.resourceName }} · {{ row.levelLabel }}</span>
                    <span
                      v-if="row.removeAt"
                      class="text-sm text-muted"
                    >{{ t('huvela.assets.work_access.list.remove_at', { at: new Date(row.removeAt).toLocaleString() }) }}</span>
                    <span
                      v-if="row.sharedAccount"
                      class="text-sm text-muted"
                    >{{ t('huvela.assets.work_access.list.shared_account') }}</span>
                    <span
                      v-if="row.failureNote"
                      class="text-sm text-error"
                    >{{ row.failureNote }}</span>
                  </div>
                  <div
                    v-if="canFulfil"
                    class="flex flex-wrap gap-2"
                  >
                    <UButton
                      v-if="row.state === 'approved'"
                      :label="t('huvela.assets.work_access.actions.activate_title')"
                      @click="act('activate', row)"
                    />
                    <UButton
                      v-if="row.state === 'removal_requested' || row.state === 'removal_failed'"
                      :label="t('huvela.assets.work_access.queue.confirm_removal')"
                      @click="confirm(row)"
                    />
                    <UButton
                      v-if="row.state === 'removal_requested'"
                      color="neutral"
                      variant="outline"
                      :label="t('huvela.assets.work_access.actions.failed_title')"
                      @click="act('failed', row)"
                    />
                  </div>
                </li>
              </ul>
            </section>
          </template>
          <section
            v-if="data.reviewsOverdue.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.assets.work_access.queue.reviewsOverdue', data.reviewsOverdue.length)" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="review in data.reviewsOverdue"
                :key="review.id"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <HolderLine :holder="review.holder" />
                <span class="text-sm">{{ review.resourceName }} · {{ review.levelLabel }}</span>
                <span class="text-sm text-warning">{{ t('huvela.assets.work_access.reviews.overdue_since', { date: review.dueOn }) }}</span>
              </li>
            </ul>
          </section>
          <p class="text-sm text-muted">
            {{ t('huvela.assets.work_access.form.hourly_precision') }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
    <AccessActionForm
      v-model:open="formOpen"
      :action="action"
      :target="target"
      @saved="queue.refresh()"
    />
  </ImansPage>
</template>
