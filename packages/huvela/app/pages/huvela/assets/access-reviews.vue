<script setup lang="ts">
import { HolderLine, type ReviewRow, type WorkAccessRow, useOwnerApprovalsDue, useReviewsDue, useWorkAccessCommands } from '../../../areas/assets';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'me',
  breadcrumb: [{ labelKey: 'huvela.assets.work_access.reviews.title' }],
  permission: 'huvela.work_access.review',
});

const { t } = useI18n();
const reviews = useReviewsDue();
const approvals = useOwnerApprovalsDue();
const commands = useWorkAccessCommands();
async function answer(row: ReviewRow, answer: 'keep' | 'remove') {
  if (await commands.answerReview.run({ reviewId: row.id, answer }, { expectedVersion: row.version })) await reviews.refresh();
}
async function decide(row: WorkAccessRow, approve: boolean) {
  if (await commands.decideAsOwner.run({ accessId: row.id, approve }, { expectedVersion: row.version })) await approvals.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-access-reviews"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-key-round"
        :title="t('huvela.assets.work_access.reviews.title')"
        description=""
      />
    </template>
    <div class="flex flex-col gap-6">
      <section class="flex flex-col gap-3">
        <ImansSectionHeader :title="t('huvela.assets.work_access.reviews.title')" />
        <HuvelaRegion
          :query="reviews"
          :empty="{ icon: 'i-lucide-check', title: t('huvela.assets.work_access.queue.empty_title'), description: t('huvela.assets.work_access.reviews.empty') }"
        >
          <template #default="{ data }">
            <ul class="divide-y divide-default">
              <li
                v-for="row in data"
                :key="row.id"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:justify-between"
              >
                <div>
                  <HolderLine :holder="row.holder" />
                  <p>{{ row.resourceName }} · {{ row.levelLabel }}</p>
                  <p
                    v-if="row.overdue"
                    class="text-sm text-warning"
                  >
                    {{ t('huvela.assets.work_access.reviews.overdue_since', { date: row.dueOn }) }}
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <UButton
                    :label="t('huvela.assets.work_access.reviews.keep')"
                    :disabled="commands.answerReview.pending"
                    @click="answer(row, 'keep')"
                  />
                  <UButton
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.assets.work_access.actions.remove_title')"
                    :disabled="commands.answerReview.pending"
                    @click="answer(row, 'remove')"
                  />
                </div>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
        <ImansFormError :message="commands.answerReview.message ?? null" />
      </section>
      <section class="flex flex-col gap-3">
        <ImansSectionHeader :title="t('huvela.assets.work_access.notifications.owner_approval.label')" />
        <HuvelaRegion
          :query="approvals"
          :empty="{ icon: 'i-lucide-check', title: t('huvela.assets.work_access.queue.empty_title'), description: t('huvela.assets.work_access.reviews.empty') }"
        >
          <template #default="{ data }">
            <ul class="divide-y divide-default">
              <li
                v-for="row in data"
                :key="row.id"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:justify-between"
              >
                <div>
                  <HolderLine :holder="row.holder" />
                  <p>{{ row.resourceName }} · {{ row.levelLabel }}</p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <UButton
                    :label="t('huvela.assets.work_access.reviews.approve')"
                    :disabled="commands.decideAsOwner.pending"
                    @click="decide(row, true)"
                  />
                  <UButton
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.assets.work_access.reviews.reject')"
                    :disabled="commands.decideAsOwner.pending"
                    @click="decide(row, false)"
                  />
                </div>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
        <ImansFormError :message="commands.decideAsOwner.message ?? null" />
      </section>
    </div>
  </ImansPage>
</template>
