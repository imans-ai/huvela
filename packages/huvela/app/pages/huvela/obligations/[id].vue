<script setup lang="ts">
/**
 * One Obligation (`/huvela/obligations/[id]`; ADR 0053): what it is and to whom it is owed, what it
 * is about, its due date with the rule and the days the calendar passed over, who delivers it, what
 * evidence completes it, and every delivery recorded with its Evidence Level. A holder of
 * `huvela.obligations.manage` records a delivery, records that it does not apply, waives an
 * Organization-defined one, or decides on one delivered before its trigger was reversed. A field
 * the viewer's rule hides reads as hidden, with the reason.
 */
import { computed, ref } from 'vue';
import {
  AttemptForm, type Closure, ClosureForm, actionsOf, counterpartyText, obligationTitle, progressBadge, subjectText, urgencyBadge, useObligation,
} from '../../../areas/obligations';
import { HuvelaRegion } from '../../../kernel/screens';
import { useStructureChoices } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.obligations.nav.obligations', to: '/huvela/obligations' },
    { labelKey: 'huvela.obligations.register.detail.breadcrumb' },
  ],
  permission: 'huvela.obligations.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.obligations.manage'));
const today = new Date().toISOString().slice(0, 10);

const obligation = useObligation(() => String(route.params.id));
const structure = useStructureChoices();
const entityName = (id: string) => structure.data?.legalEntities.find(entity => entity.id === id)?.name ?? t('huvela.obligations.register.row.legal_entity');

const attemptOpen = ref(false);
const closureOpen = ref(false);
const closure = ref<Closure>('not_applicable');
function close(kind: Closure) {
  closure.value = kind;
  closureOpen.value = true;
}

const notFound = computed(() => ({
  icon: 'i-lucide-calendar-x',
  title: t('huvela.obligations.register.detail.not_found.title'),
  description: t('huvela.obligations.register.detail.not_found.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-obligation"
    width="medium"
  >
    <HuvelaRegion
      :query="obligation"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            :icon="data.kind === 'filing' ? 'i-lucide-file-up' : 'i-lucide-calendar-check'"
            :title="obligationTitle(data, t)"
            :description="t('huvela.obligations.register.detail.owed_to', { counterparty: counterpartyText(data, t) })"
          />
          <div class="flex flex-wrap gap-2">
            <UBadge
              :label="t(`huvela.obligations.register.urgency.${urgencyBadge(data.urgency).key}`)"
              :color="urgencyBadge(data.urgency).color"
              :icon="urgencyBadge(data.urgency).icon"
              variant="subtle"
            />
            <UBadge
              :label="t(`huvela.obligations.register.progress.${progressBadge(data).key}`)"
              :color="progressBadge(data).color"
              :icon="progressBadge(data).icon"
              variant="subtle"
            />
            <UBadge
              :label="data.definitionSource === 'pack' ? t('huvela.obligations.register.detail.statutory') : t('huvela.obligations.register.detail.organization')"
              color="neutral"
              variant="outline"
            />
            <UBadge
              v-if="data.stale"
              :label="t('huvela.obligations.register.detail.stale')"
              icon="i-lucide-triangle-alert"
              color="warning"
              variant="outline"
            />
          </div>
          <UAlert
            v-if="data.decisionNeeded"
            color="warning"
            variant="subtle"
            icon="i-lucide-circle-help"
            :title="t('huvela.obligations.register.detail.decision.title')"
            :description="t('huvela.obligations.register.detail.decision.description')"
          />
          <UAlert
            v-if="data.state === 'delivered'"
            color="warning"
            variant="subtle"
            icon="i-lucide-send"
            :title="t(`huvela.obligations.register.progress.${progressBadge(data).key}`)"
            :description="t('huvela.obligations.register.detail.evidence_missing', { evidence: t(`huvela.obligations.register.completion.${data.completion}`) })"
          />
          <UAlert
            v-if="data.hidden.length > 0"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye-off"
            :title="t('huvela.obligations.register.detail.hidden.title')"
            :description="t('huvela.obligations.register.detail.hidden.description')"
          />
          <div
            v-if="canManage"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="actionsOf(data).deliver"
              :label="t('huvela.obligations.register.actions.deliver')"
              icon="i-lucide-send"
              color="primary"
              @click="attemptOpen = true"
            />
            <UButton
              v-if="actionsOf(data).decide"
              :label="t('huvela.obligations.register.actions.keep')"
              color="neutral"
              variant="outline"
              @click="close('keep')"
            />
            <UButton
              v-if="actionsOf(data).decide"
              :label="t('huvela.obligations.register.actions.lapse')"
              color="neutral"
              variant="outline"
              @click="close('lapse')"
            />
            <UButton
              v-if="actionsOf(data).notApplicable"
              :label="t('huvela.obligations.register.actions.not_applicable')"
              color="neutral"
              variant="outline"
              @click="close('not_applicable')"
            />
            <UButton
              v-if="actionsOf(data).waive"
              :label="t('huvela.obligations.register.actions.waive')"
              color="neutral"
              variant="ghost"
              @click="close('waive')"
            />
          </div>
          <dl class="grid gap-4 @3xl:grid-cols-2">
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.legal_entity') }}
              </dt>
              <dd>{{ entityName(data.legalEntityId) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.about') }}
              </dt>
              <dd>
                <NuxtLink
                  v-if="data.personId && data.personName"
                  :to="`/huvela/directory/${data.personId}`"
                  class="hover:underline"
                >
                  {{ data.personName }}
                </NuxtLink>
                <span v-else>{{ subjectText(data, t) }}</span>
              </dd>
            </div>
            <div v-if="data.personId">
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.fact_date') }}
              </dt>
              <dd>
                <span v-if="data.factDate">{{ format.date(data.factDate) }}</span>
                <span
                  v-else
                  class="text-muted"
                >{{ t('huvela.obligations.register.detail.hidden.value') }}</span>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.due') }}
              </dt>
              <dd>{{ format.date(data.dueOn) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.deliverer') }}
              </dt>
              <dd>{{ t(`huvela.obligations.register.deliverers.${data.deliverer}`) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.completion') }}
              </dt>
              <dd>{{ t(`huvela.obligations.register.completion.${data.completion}`) }}</dd>
            </div>
            <div v-if="data.eventType">
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.event_type') }}
              </dt>
              <dd>{{ data.eventType }}</dd>
            </div>
            <div v-if="data.deliveredOn">
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.delivered_on') }}
              </dt>
              <dd>
                {{ format.date(data.deliveredOn) }}
                <span
                  v-if="data.daysLate"
                  class="text-sm text-muted"
                >· {{ t('huvela.obligations.register.detail.days_late', { count: data.daysLate }) }}</span>
              </dd>
            </div>
            <div v-if="data.closedReason">
              <dt class="text-sm text-muted">
                {{ t('huvela.obligations.register.detail.closed_reason') }}
              </dt>
              <dd>{{ data.closedReason }}</dd>
            </div>
          </dl>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.obligations.register.detail.explanation.title')"
              :description="t('huvela.obligations.register.detail.explanation.description')"
            />
            <p
              v-if="!data.dueExplanation"
              class="text-sm text-muted"
            >
              {{ t('huvela.obligations.register.detail.hidden.value') }}
            </p>
            <ul
              v-else
              class="flex flex-col gap-1 text-sm"
            >
              <li v-if="data.dueExplanation.anchor">
                {{ t('huvela.obligations.register.detail.explanation.anchor', { date: format.date(data.dueExplanation.anchor) }) }}
              </li>
              <li v-if="data.dueExplanation.start && data.dueExplanation.start !== data.dueOn">
                {{ t('huvela.obligations.register.detail.explanation.moved', { from: format.date(data.dueExplanation.start), to: format.date(data.dueOn) }) }}
              </li>
              <li
                v-for="skipped in data.dueExplanation.skipped"
                :key="skipped.date"
                class="text-muted"
              >
                {{ t('huvela.obligations.register.detail.explanation.skipped', { date: format.date(skipped.date), reason: skipped.reason }) }}
              </li>
              <li
                v-if="data.dueExplanation.legalReference"
                class="text-muted"
              >
                {{ t('huvela.obligations.register.detail.explanation.source', { source: data.dueExplanation.legalReference }) }}
              </li>
              <li
                v-if="data.dueExplanation.unconfirmed"
                class="text-warning"
              >
                {{ t('huvela.obligations.register.detail.explanation.unconfirmed', { note: data.dueExplanation.unconfirmed }) }}
              </li>
              <li
                v-if="data.dueExplanation.stale"
                class="text-warning"
              >
                {{ t('huvela.obligations.register.detail.explanation.stale') }}
              </li>
            </ul>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.obligations.register.detail.attempts.title')"
              :description="t('huvela.obligations.register.detail.attempts.description')"
            />
            <p
              v-if="data.attempts.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.obligations.register.detail.attempts.none') }}
            </p>
            <ul
              v-else
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="attempt in data.attempts"
                :key="attempt.id"
                class="flex flex-col gap-1 py-3"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    :label="t(`huvela.obligations.register.evidence.${attempt.level}`)"
                    :icon="attempt.level === 'receipt' ? 'i-lucide-badge-check' : attempt.level === 'document' ? 'i-lucide-file-check' : 'i-lucide-message-square-quote'"
                    :color="attempt.level === 'receipt' ? 'success' : 'neutral'"
                    variant="subtle"
                  />
                  <span class="text-sm">{{ t('huvela.obligations.register.detail.attempts.delivered_on', { date: format.date(attempt.deliveredOn) }) }}</span>
                </div>
                <span
                  v-if="attempt.receipt"
                  class="text-sm text-muted"
                >{{ t('huvela.obligations.register.detail.attempts.receipt', { receipt: attempt.receipt }) }}</span>
                <span
                  v-if="attempt.onBehalfOf"
                  class="text-sm text-muted"
                >{{ t('huvela.obligations.register.detail.attempts.on_behalf_of', { name: attempt.onBehalfOf }) }}</span>
                <span
                  v-if="attempt.paymentProof"
                  class="text-sm text-muted"
                >{{ t('huvela.obligations.register.detail.attempts.payment_proof') }}</span>
                <span
                  v-if="attempt.note"
                  class="text-sm"
                >{{ attempt.note }}</span>
                <span class="text-xs text-muted">{{ t('huvela.obligations.register.detail.attempts.recorded_at', { at: format.instant(attempt.recordedAt) }) }}</span>
              </li>
            </ul>
          </section>
          <AttemptForm
            v-model:open="attemptOpen"
            :obligation="data"
            :today="today"
            @saved="obligation.refresh()"
          />
          <ClosureForm
            v-model:open="closureOpen"
            :obligation="data"
            :closure="closure"
            @saved="obligation.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
