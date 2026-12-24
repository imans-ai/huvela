<script setup lang="ts">
/**
 * One Hiring Case for HR (`/huvela/journeys/hiring/[id]`): who is hired and when, the state and
 * whether they are Cleared to Start with its reasons; the sections to review (accept, return with a
 * reason, confirm what is on file) and HR's assisted entry for a hire without a login, on the same
 * path the hire sees; the Hiring Document Kit with its signers and the paper signatures HR records;
 * the document requests of the Person; formalization and cancellation. A case opened from the
 * new-person page waits for HR to draft the relationship. Cleared to Start warns and stops no date.
 */
import { computed, ref } from 'vue';
import { typeLabel } from '../../../kernel/documents';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { DraftRelationshipForm } from '../../people';
import CancelHiringForm from './CancelHiringForm.vue';
import ClearanceBadge from './ClearanceBadge.vue';
import HiringCollection from './HiringCollection.vue';
import KitSignatureForm from './KitSignatureForm.vue';
import SectionReview from './SectionReview.vue';
import { useHiringCase, useHiringCommands } from './queries';
import { CASE_STATE_COLORS, type KitDocumentView } from './types';

const props = defineProps<{ caseId: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const label = (key: string) => t(key);
const hiring = useHiringCase(() => props.caseId);
const commands = useHiringCommands();
const today = new Date().toISOString().slice(0, 10);

const tab = ref<string>('review');
const tabs = computed(() => [
  { value: 'review', label: t('huvela.journeys.hiring.case.tabs.review'), icon: 'i-lucide-list-checks' },
  { value: 'entry', label: t('huvela.journeys.hiring.case.tabs.entry'), icon: 'i-lucide-user-cog' },
]);

const drafting = ref(false);
const cancelling = ref(false);
const signing = ref<KitDocumentView | null>(null);
const signingOpen = computed({
  get: () => signing.value !== null,
  set: (value: boolean) => {
    if (!value) signing.value = null;
  },
});
const failure = ref<string | null>(null);

const KIT_COLORS: Readonly<Record<KitDocumentView['state'], 'warning' | 'success' | 'neutral'>> = { pending: 'warning', complete: 'success', superseded: 'neutral', void: 'neutral' };
const KIT_ICONS: Readonly<Record<KitDocumentView['state'], string>> = { pending: 'i-lucide-pen-line', complete: 'i-lucide-file-check', superseded: 'i-lucide-file-clock', void: 'i-lucide-file-x' };

async function refresh(): Promise<void> {
  await hiring.refresh();
}

async function attachDraft(): Promise<void> {
  const view = hiring.data;
  if (!view) return;
  failure.value = null;
  const opened = await commands.open.run({ personId: view.personId });
  if (!opened) failure.value = commands.open.message ?? null;
  await refresh();
}

async function generate(): Promise<void> {
  failure.value = null;
  const done = await commands.generateKit.run({ caseId: props.caseId });
  if (!done) failure.value = commands.generateKit.message ?? null;
  await refresh();
}

async function formalize(): Promise<void> {
  const view = hiring.data;
  if (!view) return;
  failure.value = null;
  const done = await commands.formalize.run({ caseId: props.caseId }, { expectedVersion: view.version });
  if (!done) failure.value = commands.formalize.message ?? null;
  await refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="hiring"
    :not-found="{ title: t('huvela.journeys.hiring.case.not_found_title'), description: t('huvela.journeys.hiring.case.not_found_description') }"
  >
    <template #default="{ data: view }">
      <div class="@container flex flex-col gap-6">
        <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-heading text-lg font-medium text-highlighted">
                {{ view.personName ?? t('huvela.journeys.hiring.hidden') }}
              </h2>
              <UBadge
                :label="t(`huvela.journeys.hiring.states.${view.state}`)"
                :color="CASE_STATE_COLORS[view.state]"
                variant="subtle"
              />
              <UBadge
                :icon="view.participation === 'linked_user' ? 'i-lucide-smartphone' : 'i-lucide-user-cog'"
                :label="t(`huvela.journeys.hiring.participation.${view.participation}`)"
                color="neutral"
                variant="outline"
              />
            </div>
            <p class="text-sm text-muted">
              <template v-if="view.start">
                {{ t('huvela.journeys.hiring.case.starts_on', { date: format.date(view.start) }) }} ·
              </template>
              {{ t(`huvela.journeys.hiring.sources.${view.source}`) }}
              <template v-if="view.hiringManagerName">
                · {{ t('huvela.journeys.hiring.case.hiring_manager', { name: view.hiringManagerName }) }}
              </template>
            </p>
            <ClearanceBadge
              v-if="view.clearance"
              :state="view.clearance.state"
              :clearance="view.clearance"
              detailed
            />
          </div>
          <div
            v-if="view.may.manage"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="view.state !== 'drafting'"
              icon="i-lucide-badge-check"
              :label="t('huvela.journeys.hiring.case.formalize')"
              :disabled="!view.may.formalize"
              :loading="commands.formalize.pending"
              @click="formalize"
            />
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              :label="t('huvela.journeys.hiring.case.cancel')"
              @click="cancelling = true"
            />
          </div>
        </div>
        <p
          v-if="view.may.manage && view.state !== 'drafting' && !view.may.formalize"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.hiring.case.formalize_when_ready') }}
        </p>
        <ImansFormError :message="failure" />

        <UAlert
          v-if="view.state === 'cancelled'"
          icon="i-lucide-circle-x"
          color="neutral"
          variant="subtle"
          :title="t('huvela.journeys.hiring.case.cancelled_title')"
          :description="view.cancelReason ?? ''"
        />
        <UAlert
          v-if="view.state === 'formalized' && view.onboardingJourneyId"
          icon="i-lucide-route"
          color="success"
          variant="subtle"
          :title="t('huvela.journeys.hiring.case.formalized_title')"
          :description="t('huvela.journeys.hiring.case.formalized_description')"
          :actions="[{ label: t('huvela.journeys.hiring.case.open_onboarding'), to: `/huvela/journeys/${view.onboardingJourneyId}`, color: 'neutral', variant: 'outline' }]"
        />

        <section
          v-if="view.state === 'drafting'"
          class="flex flex-col gap-3 rounded-md border border-default p-4"
        >
          <h3 class="font-heading text-base font-medium text-highlighted">
            {{ t('huvela.journeys.hiring.case.drafting_title') }}
          </h3>
          <p class="text-sm text-muted">
            {{ t('huvela.journeys.hiring.case.drafting_description') }}
          </p>
          <div
            v-if="view.may.manage"
            class="flex flex-wrap gap-2"
          >
            <UButton
              icon="i-lucide-file-plus"
              :label="t('huvela.journeys.hiring.case.draft')"
              @click="drafting = true"
            />
            <UButton
              icon="i-lucide-link"
              color="neutral"
              variant="outline"
              :label="t('huvela.journeys.hiring.case.take_draft')"
              :loading="commands.open.pending"
              @click="attachDraft"
            />
          </div>
          <DraftRelationshipForm
            v-model:open="drafting"
            :person-id="view.personId"
            :today="today"
            @saved="attachDraft"
          />
        </section>

        <section
          v-if="view.sections.length > 0 && view.state !== 'drafting'"
          class="flex flex-col gap-3"
        >
          <h3 class="font-heading text-base font-medium text-highlighted">
            {{ t('huvela.journeys.hiring.case.sections_title') }}
          </h3>
          <UTabs
            v-model="tab"
            :items="tabs"
            :content="false"
            variant="link"
          />
          <SectionReview
            v-if="tab === 'review'"
            :case-id="view.id"
            :sections="view.sections"
            :editable="view.may.manage"
            @saved="refresh"
          />
          <HiringCollection
            v-else
            :case-id="view.id"
            :sections="view.sections"
            mode="staff"
            :editable="view.may.manage"
            @saved="refresh"
          />
        </section>

        <section
          v-if="view.state !== 'drafting'"
          class="flex flex-col gap-3"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-heading text-base font-medium text-highlighted">
              {{ t('huvela.journeys.hiring.kit.title') }}
            </h3>
            <UButton
              v-if="view.may.manage && view.kitMissing > 0"
              icon="i-lucide-file-signature"
              color="neutral"
              variant="outline"
              :label="t('huvela.journeys.hiring.kit.generate')"
              :loading="commands.generateKit.pending"
              @click="generate"
            />
          </div>
          <p
            v-if="view.kit.length === 0"
            class="text-sm text-muted"
          >
            {{ view.kitMissing > 0 ? t('huvela.journeys.hiring.kit.not_generated') : t('huvela.journeys.hiring.kit.none') }}
          </p>
          <ul
            v-else
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="document in view.kit"
              :key="document.id"
              class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <div class="flex flex-col gap-1">
                <span class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ t(document.labelKey) }}</span>
                  <UBadge
                    :icon="KIT_ICONS[document.state]"
                    :label="t(`huvela.journeys.hiring.kit.states.${document.state}`)"
                    :color="KIT_COLORS[document.state]"
                    variant="subtle"
                  />
                </span>
                <span class="text-sm text-muted">
                  <template v-if="document.documentId === null">{{ t('huvela.journeys.hiring.kit.no_template') }}</template>
                  <template v-else>
                    <span
                      v-for="signer in document.signers"
                      :key="signer.id"
                      class="me-3 inline-block"
                    >{{ t(`huvela.journeys.hiring.kit.signers.${signer.role}`) }}: {{ t(`huvela.journeys.hiring.kit.signer_states.${signer.state}`) }}</span>
                  </template>
                  <template v-if="document.signedOn"> · {{ t('huvela.journeys.hiring.kit.signed_on_date', { date: format.date(document.signedOn) }) }}</template>
                </span>
              </div>
              <UButton
                v-if="view.may.manage && document.state === 'pending'"
                icon="i-lucide-scan-line"
                color="neutral"
                variant="outline"
                :label="t('huvela.journeys.hiring.kit.record')"
                @click="signing = document"
              />
            </li>
          </ul>
        </section>

        <section
          v-if="view.requests.length > 0"
          class="flex flex-col gap-3"
        >
          <h3 class="font-heading text-base font-medium text-highlighted">
            {{ t('huvela.journeys.hiring.case.requests_title') }}
          </h3>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="request in view.requests"
              :key="request.id"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 py-3"
            >
              <span class="text-default">{{ typeLabel(request.type, label) }}</span>
              <span class="text-sm text-muted">
                {{ t(`huvela.journeys.hiring.requests.${request.state}`) }} · {{ t('huvela.journeys.hiring.requests.due', { date: format.date(request.dueOn) }) }}
              </span>
            </li>
          </ul>
        </section>

        <KitSignatureForm
          v-model:open="signingOpen"
          :case-id="view.id"
          :document="signing"
          @saved="refresh"
        />
        <CancelHiringForm
          v-model:open="cancelling"
          :case-id="view.id"
          :version="view.version"
          @saved="refresh"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
