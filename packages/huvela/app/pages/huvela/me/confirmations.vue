<script setup lang="ts">
/**
 * My confirmations (`/huvela/me/confirmations`): what I was asked to confirm, by due date, each
 * with the notice of what my manager and the publishing team see; what I confirmed, with when and
 * how (my own record, shown to me only); and the Attestations about me ("told in person"), each of
 * which I may dispute. A Read Confirmation is not an Acceptance and never a consent. Large rows in
 * one column: this is the phone design.
 */
import { computed, ref } from 'vue';
import { ConfirmationNotice, type MyAttestationItem, useDisputeAttestation, useMyConfirmations } from '../../../areas/intranet';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.intranet.nav.my_confirmations' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useTimeFormat();
const mine = useMyConfirmations();

const disputing = ref<MyAttestationItem | null>(null);
const disputeOpen = computed({
  get: () => disputing.value !== null,
  set: (value: boolean) => {
    if (!value) disputing.value = null;
  },
});
const disputeText = ref('');
const disputeError = ref<string | null>(null);
const dispute = useDisputeAttestation(() => disputing.value?.id ?? '');

function startDispute(item: MyAttestationItem) {
  disputing.value = item;
  disputeText.value = '';
  disputeError.value = null;
}

async function onDispute() {
  const item = disputing.value;
  if (!item) return;
  const done = await dispute.run({ text: disputeText.value.trim() }, { expectedVersion: item.version });
  if (!done) {
    disputeError.value = dispute.message ?? null;
    return;
  }
  disputing.value = null;
  await mine.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-confirmations"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-check-check"
        :title="t('huvela.intranet.nav.my_confirmations')"
        :description="t('huvela.intranet.announcements.mine.description')"
      />
    </template>
    <HuvelaRegion
      :query="mine"
      :empty="{ icon: 'i-lucide-check-check', title: t('huvela.intranet.announcements.mine.empty_title'), description: t('huvela.intranet.announcements.mine.empty_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section
            class="flex flex-col gap-2"
            :aria-label="t('huvela.intranet.announcements.mine.pending')"
          >
            <ImansSectionHeader :title="t('huvela.intranet.announcements.mine.pending')" />
            <p
              v-if="data.pending.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.intranet.announcements.mine.nothing_pending') }}
            </p>
            <ul
              v-else
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="item in data.pending"
                :key="item.requestId"
              >
                <NuxtLink
                  :to="`/huvela/feed/${item.publicationId}?notice=1`"
                  class="flex min-h-16 flex-col gap-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span class="font-medium text-highlighted">{{ item.title }}</span>
                  <span class="text-sm text-muted">
                    {{ t('huvela.intranet.announcements.home.due', { date: format.date(item.dueOn) }) }}<template v-if="item.issuer">
                      · {{ item.issuer }}
                    </template>
                  </span>
                  <ConfirmationNotice
                    :shared="item.shared"
                    compact
                  />
                </NuxtLink>
              </li>
            </ul>
          </section>

          <section
            v-if="data.done.length > 0"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.intranet.announcements.mine.done')"
          >
            <ImansSectionHeader :title="t('huvela.intranet.announcements.mine.done')" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.done"
                :key="item.requestId"
              >
                <NuxtLink
                  :to="`/huvela/feed/${item.publicationId}`"
                  class="flex min-h-16 flex-col gap-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span class="font-medium text-highlighted">{{ item.title }}</span>
                  <span
                    v-if="item.confirmed"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.intranet.announcements.mine.confirmed_at', { date: format.instant(item.confirmed.at, { dateStyle: 'medium', timeStyle: 'short' }), number: item.confirmed.versionNumber }) }}
                  </span>
                  <span
                    v-else
                    class="text-sm text-muted"
                  >
                    {{ t(item.state === 'pending' ? 'huvela.intranet.announcements.mine.expired' : 'huvela.intranet.announcements.mine.closed') }}
                  </span>
                </NuxtLink>
              </li>
            </ul>
          </section>

          <section
            v-if="data.attestations.length > 0"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.intranet.announcements.mine.attestations')"
          >
            <ImansSectionHeader :title="t('huvela.intranet.announcements.mine.attestations')" />
            <p class="text-sm text-muted">
              {{ t('huvela.intranet.announcements.mine.attestations_help') }}
            </p>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.attestations"
                :key="item.id"
                class="flex min-h-16 flex-col gap-2 px-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <span class="flex flex-col gap-1">
                  <span class="font-medium text-highlighted">{{ item.title }}</span>
                  <span class="text-sm text-muted">
                    {{ t('huvela.intranet.announcements.mine.attested_on', { date: format.date(item.heldOn) }) }}<template v-if="item.place">
                      · {{ item.place }}
                    </template>
                  </span>
                  <span
                    v-if="item.disputeText"
                    class="text-sm"
                  >{{ t('huvela.intranet.announcements.mine.your_dispute', { text: item.disputeText }) }}</span>
                </span>
                <span class="flex flex-wrap items-center gap-2">
                  <UBadge
                    :label="t(`huvela.intranet.announcements.attestation_states.${item.state}`)"
                    color="neutral"
                    variant="subtle"
                  />
                  <UButton
                    v-if="item.state === 'standing'"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-message-square-warning"
                    :label="t('huvela.intranet.announcements.mine.dispute')"
                    @click="startDispute(item)"
                  />
                </span>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>

    <ImansFormSlideover
      v-model:open="disputeOpen"
      :title="t('huvela.intranet.announcements.mine.dispute_title')"
      form-id="intranet-dispute-form"
      :submit-label="t('huvela.intranet.announcements.mine.dispute_submit')"
      :loading="dispute.pending"
      :dirty="disputeText.length > 0"
    >
      <template #intro>
        {{ t('huvela.intranet.announcements.mine.dispute_intro', { title: disputing?.title ?? '' }) }}
      </template>
      <form
        id="intranet-dispute-form"
        class="flex flex-col gap-4"
        @submit.prevent="onDispute"
      >
        <ImansFormError
          v-if="disputeError"
          :message="disputeError"
        />
        <UFormField
          name="text"
          :label="t('huvela.intranet.announcements.mine.dispute_text')"
          required
        >
          <UTextarea
            v-model="disputeText"
            class="w-full"
            :rows="4"
            :maxlength="2000"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </ImansPage>
</template>
