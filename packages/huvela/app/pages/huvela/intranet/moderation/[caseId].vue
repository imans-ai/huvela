<script setup lang="ts">
/**
 * One moderation case (`/huvela/intranet/moderation/[caseId]`): what was reported, as last written
 * (also when hidden or removed); the reports, with who made them (shown to the moderators deciding,
 * never to the author), the reasons and notes; the decisions so far and the author's appeal; then
 * the actions: decide (the outcomes this moderator may take, or why none: a party to the case, the
 * remover of an appealed one), hand over to the ethics channel (with the reporter's identity only
 * if a reporter agreed; the channel's address when it does not receive), and restrict the author's
 * posting. Facts above, actions below; one column on a phone.
 */
import { computed, ref } from 'vue';
import {
  DecisionSlideover, RestrictionSlideover, bylineName, spaceName, useCaseCommands, useModerationCase,
} from '../../../../areas/intranet';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.moderation', to: '/huvela/intranet/moderation' }, { labelKey: 'huvela.intranet.breadcrumbs.case' }],
  permission: 'huvela.intranet.moderate',
});

const { t } = useI18n();
const toast = useToast();
const route = useRoute();
const format = useTimeFormat();
const id = computed(() => String(route.params.caseId));
const view = useModerationCase(id);
const commands = useCaseCommands(id);
const deciding = ref(false);
const restricting = ref(false);

async function handOver(version: number) {
  const done = await commands.handOver.run({}, { expectedVersion: version });
  toast.add(done ? { title: t('huvela.intranet.moderation.case.handed_over'), color: 'success' } : { title: commands.handOver.message ?? '', color: 'error' });
  await view.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-moderation-caseId"
    width="medium"
  >
    <HuvelaRegion
      :query="view"
      :not-found="{ icon: 'i-lucide-shield-alert', title: t('huvela.intranet.moderation.case.not_found_title'), description: t('huvela.intranet.moderation.case.not_found_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section class="flex flex-col gap-2">
            <span class="flex flex-wrap items-center gap-2">
              <UBadge
                v-if="data.urgent"
                icon="i-lucide-siren"
                color="error"
                variant="subtle"
                :label="t('huvela.intranet.moderation.queue.urgent')"
              />
              <UBadge
                v-if="data.heldBy"
                icon="i-lucide-eye-off"
                color="warning"
                variant="subtle"
                :label="t(`huvela.intranet.moderation.held_by.${data.heldBy}`)"
              />
              <UBadge
                color="neutral"
                variant="outline"
                :label="t(`huvela.intranet.moderation.states.${data.state}`)"
              />
            </span>
            <h2 class="font-heading text-xl font-semibold text-highlighted">
              {{ t(`huvela.intranet.moderation.targets.${data.target.kind === 'publication' ? data.target.publicationKind : data.target.kind}`) }}
            </h2>
            <p class="text-sm text-muted">
              {{ bylineName(data.author, t) ?? '—' }} · {{ spaceName(data.space, t) }}
            </p>
            <blockquote class="rounded-md border border-default p-3 text-sm">
              {{ data.text || '—' }}
            </blockquote>
            <UButton
              v-if="data.attachmentLink"
              class="self-start"
              color="neutral"
              variant="outline"
              icon="i-lucide-paperclip"
              :label="t('huvela.intranet.moderation.attachments.open')"
              :to="data.attachmentLink.url"
              target="_blank"
              rel="noopener noreferrer"
            />
            <UButton
              class="self-start"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              :label="t('huvela.intranet.moderation.case.open_target')"
              :to="`/huvela/feed/${data.target.publicationId}`"
            />
          </section>

          <section
            class="flex flex-col gap-2"
            :aria-label="t('huvela.intranet.moderation.case.reports')"
          >
            <ImansSectionHeader :title="t('huvela.intranet.moderation.case.reports')" />
            <p class="text-sm text-muted">
              {{ t('huvela.intranet.moderation.case.reporters_notice') }}
            </p>
            <p
              v-if="data.reportsMade.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.intranet.moderation.case.no_reports') }}
            </p>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="(entry, index) in data.reportsMade"
                :key="index"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <span class="font-medium">{{ t(`huvela.intranet.moderation.reasons.${entry.reason}`) }}</span>
                <span class="text-sm text-muted">{{ bylineName(entry.reporter, t) }} · {{ format.instant(entry.reportedAt, { dateStyle: 'medium', timeStyle: 'short' }) }}<template v-if="entry.shareWithEthics">
                  · {{ t('huvela.intranet.moderation.case.shares_with_ethics') }}
                </template></span>
                <span
                  v-if="entry.note"
                  class="text-sm"
                >{{ entry.note }}</span>
              </li>
            </ul>
          </section>

          <section
            v-if="data.decisions.length > 0 || data.appealText"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.intranet.moderation.case.history')"
          >
            <ImansSectionHeader :title="t('huvela.intranet.moderation.case.history')" />
            <ol class="flex flex-col divide-y divide-default">
              <li
                v-for="(decision, index) in data.decisions"
                :key="index"
                class="flex flex-col gap-1 py-3"
              >
                <span class="font-medium">{{ t(`huvela.intranet.moderation.stages.${decision.stage}`) }}: {{ t(`huvela.intranet.moderation.outcomes.${decision.outcome}`) }}</span>
                <span class="text-sm text-muted">{{ decision.decidedBy ?? '—' }} · {{ format.instant(decision.decidedAt, { dateStyle: 'medium', timeStyle: 'short' }) }}</span>
                <span
                  v-if="decision.reason"
                  class="text-sm"
                >{{ decision.reason }}</span>
              </li>
            </ol>
            <div
              v-if="data.appealText"
              class="flex flex-col gap-1 rounded-md border border-default p-3"
            >
              <span class="font-medium">{{ t('huvela.intranet.moderation.case.appeal') }}</span>
              <span class="text-sm">{{ data.appealText }}</span>
            </div>
          </section>

          <section
            class="flex flex-col gap-3"
            :aria-label="t('huvela.intranet.moderation.case.actions')"
          >
            <ImansSectionHeader :title="t('huvela.intranet.moderation.case.actions')" />
            <UAlert
              v-if="data.blocked && data.blocked !== 'case_closed'"
              color="neutral"
              variant="subtle"
              icon="i-lucide-info"
              :title="t(`huvela.intranet.moderation.errors.${data.blocked}`)"
            />
            <UAlert
              v-if="data.ethicsSuggested && !data.handover"
              color="info"
              variant="subtle"
              icon="i-lucide-shield"
              :title="t('huvela.intranet.moderation.case.ethics_title')"
              :description="data.ethics?.address
                ? t('huvela.intranet.moderation.case.ethics_address', { address: data.ethics.address })
                : t('huvela.intranet.moderation.case.ethics_no_intake')"
            />
            <p
              v-if="data.handover"
              class="text-sm"
            >
              {{ t(data.handover.reporterShared ? 'huvela.intranet.moderation.case.handed_with_reporter' : 'huvela.intranet.moderation.case.handed_without_reporter', { date: format.instant(data.handover.at, { dateStyle: 'medium' }) }) }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="data.outcomes.length > 0"
                icon="i-lucide-gavel"
                :label="data.state === 'appealed' ? t('huvela.intranet.moderation.decision.appeal_title') : t('huvela.intranet.moderation.decision.title')"
                @click="deciding = true"
              />
              <UButton
                v-if="!data.handover && data.ethics?.receiving"
                color="neutral"
                variant="outline"
                icon="i-lucide-shield"
                :label="t('huvela.intranet.moderation.case.hand_over')"
                :loading="commands.handOver.pending"
                @click="handOver(data.version)"
              />
              <UButton
                v-if="data.author && data.author.standing === 'current'"
                color="neutral"
                variant="outline"
                icon="i-lucide-ban"
                :label="t('huvela.intranet.moderation.restriction.open')"
                @click="restricting = true"
              />
            </div>
          </section>
          <DecisionSlideover
            v-model:open="deciding"
            :view="data"
            @decided="view.refresh()"
          />
          <RestrictionSlideover
            v-if="data.author"
            v-model:open="restricting"
            :person-id="data.author.personId"
            :person-name="bylineName(data.author, t) ?? ''"
            :space="data.space"
            :case-id="data.id"
            @saved="view.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
