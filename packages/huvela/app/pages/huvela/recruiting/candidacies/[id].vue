<script setup lang="ts">
/**
 * The candidate record (`/huvela/recruiting/candidacies/[id]`): who the candidate is (or "Candidate
 * 12" while the Opening hides the identity from the viewer), the stage and outcome, the
 * professional profile and CV, the timeline, notes by visibility, the Messages and earlier
 * Candidacies for recruiters, and the actions the viewer may take. What a role must not see never
 * reaches the page: the server leaves it out and the page shows the section's "not shown to your
 * role" line instead. One column below `@3xl`.
 *
 * The flags (on hold, with its reason for recruiters and its review date; waiting for the
 * candidate) and the stage clock are shown under the name, each with a label; a recruiter who runs
 * the selection raises and lowers the flags here.
 */
import { computed, ref } from 'vue';
import {
  CandidacyProfile, DecisionPanel, HoldForm, MessageComposer, MoveForm, ReasonForm, SelectionRecord, WithdrawalForm, clockState, useCandidacy, useCandidacyCommands, useNoteRetraction,
} from '../../../../areas/recruiting';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.openings', to: '/huvela/recruiting/openings' }, { labelKey: 'huvela.recruiting.breadcrumbs.candidacy' }],
  permission: 'huvela.recruiting.participate',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const route = useRoute();
const id = computed(() => String(route.params.id));
const record = useCandidacy(id);
const commands = useCandidacyCommands(id);
const moveOpen = ref(false);
const moveTarget = ref<string | null>(null);
const withdrawOpen = ref(false);
const reopenOpen = ref(false);
const cannotOpen = ref(false);
const messageOpen = ref(false);
const retractOpen = ref(false);
const holdOpen = ref(false);
const retracting = ref('');
const retraction = useNoteRetraction(retracting);
const noteBody = ref('');
const noteVisibility = ref<string>('team');

const label = computed(() => (record.data ? record.data.person.name ?? t('huvela.recruiting.candidacies.hidden_name', { number: record.data.number }) : ''));
const visibilityItems = computed(() => [
  { value: 'team', label: t('huvela.recruiting.candidacies.notes.visibilities.team') },
  ...(record.data?.actions.includes('note_recruiters') ? [{ value: 'recruiters', label: t('huvela.recruiting.candidacies.notes.visibilities.recruiters') }] : []),
]);
const reasonLabel = (code: string | null, name?: string | null) => (code ? name ?? t(`huvela.recruiting.configuration.close_reasons.${code}`) : '');

async function refresh() {
  await record.refresh();
}

/** The stage clock as one line: business days counted against those the stage expects, or paused. */
const clockLine = computed(() => {
  const clock = record.data?.clock ?? null;
  const state = clockState(clock);
  if (state === null || clock === null) return null;
  if (state === 'unknown' || clock.elapsed === null) return t('huvela.recruiting.candidacies.clock.unknown');
  if (clock.expected === null) return t('huvela.recruiting.candidacies.clock.no_target', clock.elapsed);
  return t(`huvela.recruiting.candidacies.clock.${state}`, { elapsed: clock.elapsed, expected: clock.expected });
});

/** Releases the hold or raises or lowers the waiting flag; a refusal is a toast. */
async function setFlag(run: () => Promise<unknown>, failure: () => string | undefined) {
  if (!(await run())) {
    toast.add({ title: failure() ?? '', color: 'error' });
    return;
  }
  await record.refresh();
}

function openMove(target: string | null) {
  moveTarget.value = target;
  moveOpen.value = true;
}

async function addNote() {
  const saved = await commands.note.run({ candidacyId: id.value, body: noteBody.value, visibility: noteVisibility.value });
  if (!saved) {
    toast.add({ title: commands.note.message ?? '', color: 'error' });
    return;
  }
  noteBody.value = '';
  await record.refresh();
}

function startRetraction(noteId: string) {
  retracting.value = noteId;
  retractOpen.value = true;
}

/** Runs a reasoned action from a `ReasonForm`: its refusal, translated, or `null` once done. */
async function withReason(run: () => Promise<unknown>, failure: () => string | undefined): Promise<string | null> {
  if (!(await run())) return failure() ?? '';
  await record.refresh();
  return null;
}
</script>

<template>
  <ImansPage
    id="huvela-recruiting-candidacy"
    width="wide"
  >
    <HuvelaRegion
      :query="record"
      :not-found="{ title: t('huvela.recruiting.candidacies.detail.not_found_title'), description: t('huvela.recruiting.candidacies.detail.not_found_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-user-search"
            :title="label"
            :description="`${data.opening.number} · ${data.opening.title}`"
          />
          <div class="flex flex-wrap gap-2">
            <UBadge
              :color="data.state === 'active' ? 'info' : 'neutral'"
              variant="subtle"
              :label="data.outcome ? t(`huvela.recruiting.configuration.outcomes.${data.outcome}`) : (data.stage.name ?? t('huvela.recruiting.candidacies.states.active'))"
            />
            <UBadge
              v-if="data.stage.kind"
              color="neutral"
              variant="outline"
              :label="t(`huvela.recruiting.configuration.stage_kinds.${data.stage.kind}`)"
            />
            <UBadge
              v-if="data.notInformed"
              color="warning"
              variant="outline"
              icon="i-lucide-mail-warning"
              :label="t('huvela.recruiting.candidacies.flags.not_informed')"
            />
            <UBadge
              v-if="data.flags.onHold"
              color="neutral"
              variant="outline"
              icon="i-lucide-pause"
              :label="data.flags.holdReviewOn ? t('huvela.recruiting.candidacies.flags.on_hold_until', { date: format.date(data.flags.holdReviewOn) }) : t('huvela.recruiting.candidacies.flags.on_hold')"
            />
            <UBadge
              v-if="data.flags.waiting"
              color="neutral"
              variant="outline"
              icon="i-lucide-hourglass"
              :label="t('huvela.recruiting.candidacies.flags.waiting')"
            />
            <UBadge
              v-if="clockLine"
              :color="clockState(data.clock) === 'overdue' ? 'warning' : 'neutral'"
              variant="subtle"
              :icon="clockState(data.clock) === 'overdue' ? 'i-lucide-clock-alert' : clockState(data.clock) === 'paused' ? 'i-lucide-clock-pause' : 'i-lucide-clock'"
              :label="clockLine"
            />
            <UBadge
              color="primary"
              variant="outline"
              :label="t('huvela.recruiting.candidacies.detail.my_role', { role: t(`huvela.recruiting.openings.roles.${data.viewerRole}`) })"
            />
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="data.actions.includes('move')"
              icon="i-lucide-arrow-right-left"
              :label="t('huvela.recruiting.candidacies.actions.move')"
              @click="openMove(null)"
            />
            <UButton
              v-if="data.actions.includes('message')"
              color="neutral"
              variant="outline"
              icon="i-lucide-mail"
              :label="t('huvela.recruiting.candidacies.actions.message')"
              @click="messageOpen = true"
            />
            <UButton
              v-if="data.actions.includes('close')"
              color="neutral"
              variant="outline"
              icon="i-lucide-circle-x"
              :label="t('huvela.recruiting.candidacies.actions.close')"
              @click="openMove('close')"
            />
            <UButton
              v-if="data.actions.includes('withdraw')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.candidacies.actions.withdraw')"
              @click="withdrawOpen = true"
            />
            <UButton
              v-if="data.actions.includes('reopen')"
              color="neutral"
              variant="outline"
              icon="i-lucide-rotate-ccw"
              :label="t('huvela.recruiting.candidacies.actions.reopen')"
              @click="reopenOpen = true"
            />
            <UButton
              v-if="data.actions.includes('hold')"
              color="neutral"
              variant="outline"
              icon="i-lucide-pause"
              :label="t('huvela.recruiting.candidacies.actions.hold')"
              @click="holdOpen = true"
            />
            <UButton
              v-if="data.actions.includes('release')"
              color="neutral"
              variant="outline"
              icon="i-lucide-play"
              :label="t('huvela.recruiting.candidacies.actions.release')"
              :loading="commands.release.pending"
              @click="setFlag(() => commands.release.run({}, { expectedVersion: data.version }), () => commands.release.message)"
            />
            <UButton
              v-if="data.actions.includes('wait') || data.actions.includes('stop_waiting')"
              color="neutral"
              variant="outline"
              icon="i-lucide-hourglass"
              :label="data.actions.includes('wait') ? t('huvela.recruiting.candidacies.actions.wait') : t('huvela.recruiting.candidacies.actions.stop_waiting')"
              :loading="commands.waiting.pending"
              @click="setFlag(() => commands.waiting.run({ waiting: data.actions.includes('wait') }, { expectedVersion: data.version }), () => commands.waiting.message)"
            />
            <UButton
              v-if="data.actions.includes('cannot_inform')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.candidacies.actions.cannot_inform')"
              @click="cannotOpen = true"
            />
          </div>

          <p
            v-if="data.flags.onHold && data.flags.holdReason"
            class="text-sm text-muted"
          >
            {{ t('huvela.recruiting.candidacies.hold.why', { reason: data.flags.holdReason }) }}
          </p>

          <DecisionPanel :candidacy-id="id" />
          <dl class="grid gap-4 @3xl:grid-cols-3">
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.candidacies.fields.opening') }}
              </dt>
              <dd>
                <NuxtLink
                  :to="`/huvela/recruiting/openings/${data.opening.id}`"
                  class="text-primary"
                >
                  {{ data.opening.number }}
                </NuxtLink>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.candidacies.fields.origin') }}
              </dt>
              <dd>
                {{ t(`huvela.recruiting.candidacies.origins.${data.origin}`) }}
                <span
                  v-if="data.source"
                  class="block text-sm text-muted"
                >{{ data.source }}</span>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.candidacies.fields.contacts') }}
              </dt>
              <dd v-if="data.person.contacts">
                <span
                  v-for="email in data.person.contacts.emails"
                  :key="email"
                  class="block"
                >{{ email }}</span>
                <span
                  v-for="phone in data.person.contacts.phones"
                  :key="phone"
                  class="block"
                >{{ phone }}</span>
                <span v-if="data.person.contacts.emails.length + data.person.contacts.phones.length === 0">—</span>
              </dd>
              <dd
                v-else
                class="text-sm text-muted"
              >
                {{ t('huvela.recruiting.candidacies.detail.not_for_role') }}
              </dd>
            </div>
            <div v-if="data.closeReason || data.closedAt">
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.candidacies.fields.close_reason') }}
              </dt>
              <dd>
                {{ data.closeReason ? reasonLabel(data.closeReason.code, data.closeReason.name) : t('huvela.recruiting.candidacies.detail.not_for_role') }}
                <span
                  v-if="data.closeNote"
                  class="block text-sm text-muted"
                >{{ data.closeNote }}</span>
                <span
                  v-if="data.cannotInformReason"
                  class="block text-sm text-muted"
                >{{ t('huvela.recruiting.candidacies.detail.cannot_inform', { reason: data.cannotInformReason }) }}</span>
              </dd>
            </div>
          </dl>

          <CandidacyProfile
            :person-id="data.person.id"
            :can-edit="data.actions.includes('edit_profile')"
            :cv-visible="data.sight.cv"
          />

          <SelectionRecord
            v-if="data.viewerRole === 'recruiter'"
            :id="data.id"
            :version="data.version"
            :editable="data.actions.includes('edit_profile')"
            :rejected="data.outcome === 'rejected'"
            @saved="record.refresh()"
          />

          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.recruiting.candidacies.timeline.title')" />
            <ol class="flex flex-col divide-y divide-default">
              <li
                v-for="(item, index) in data.transitions"
                :key="index"
                class="flex min-h-16 flex-col justify-center gap-1 py-2"
              >
                <span class="font-medium text-highlighted">
                  {{ t(`huvela.recruiting.candidacies.timeline.events.${item.event}`, { stage: item.to?.name ?? (item.to ? t(`huvela.recruiting.configuration.stage_kinds.${item.to.kind}`) : '') }) }}
                </span>
                <span class="text-sm text-muted">{{ format.instant(item.at) }}</span>
                <span
                  v-if="item.reasonCode"
                  class="text-sm"
                >{{ reasonLabel(item.reasonCode) }}</span>
                <span
                  v-if="item.warning"
                  class="text-sm text-warning"
                >{{ t(`huvela.recruiting.candidacies.move.warnings.${item.warning}`) }}</span>
                <span
                  v-if="item.reason"
                  class="text-sm text-muted"
                >{{ item.reason }}</span>
              </li>
            </ol>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t('huvela.recruiting.candidacies.notes.title')"
              :description="t('huvela.recruiting.candidacies.notes.description')"
            />
            <ul
              v-if="data.notes.length > 0"
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="note in data.notes"
                :key="note.id"
                class="flex min-h-16 flex-col gap-1 py-2"
              >
                <span
                  v-if="note.body"
                  class="whitespace-pre-line"
                >{{ note.body }}</span>
                <span
                  v-else
                  class="text-sm text-muted"
                >{{ t('huvela.recruiting.candidacies.notes.retracted') }}</span>
                <span class="flex flex-wrap items-center gap-2 text-sm text-muted">
                  {{ note.author ?? '—' }} · {{ format.instant(note.at) }}
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    :label="t(`huvela.recruiting.candidacies.notes.visibilities.${note.visibility}`)"
                  />
                  <UButton
                    v-if="note.mine && !note.retracted"
                    color="neutral"
                    variant="link"
                    :label="t('huvela.recruiting.candidacies.notes.retract')"
                    @click="startRetraction(note.id)"
                  />
                </span>
              </li>
            </ul>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.recruiting.candidacies.notes.empty') }}
            </p>
            <form
              class="flex flex-col gap-2"
              @submit.prevent="addNote"
            >
              <UFormField
                name="body"
                :label="t('huvela.recruiting.candidacies.notes.new')"
              >
                <UTextarea
                  v-model="noteBody"
                  class="w-full"
                  :rows="3"
                />
              </UFormField>
              <div class="flex flex-wrap items-center gap-2">
                <USelect
                  v-model="noteVisibility"
                  class="w-56"
                  :items="visibilityItems"
                  :aria-label="t('huvela.recruiting.candidacies.notes.visibility')"
                />
                <UButton
                  type="submit"
                  :label="t('huvela.recruiting.candidacies.notes.add')"
                  :loading="commands.note.pending"
                  :disabled="noteBody.trim() === ''"
                />
              </div>
            </form>
          </section>

          <section
            v-if="data.messages"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.recruiting.messages.section.title')"
              :description="t('huvela.recruiting.messages.section.description')"
            />
            <ul
              v-if="data.messages.length > 0"
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="message in data.messages"
                :key="message.id"
                class="flex min-h-16 flex-col gap-1 py-2"
              >
                <span class="font-medium text-highlighted">{{ message.subject }}</span>
                <span class="text-sm text-muted">
                  {{ t(`huvela.recruiting.messages.kinds.${message.kind}`) }} · {{ t(`huvela.recruiting.messages.channels.${message.channel}`) }}
                  · {{ message.sentAt ? t('huvela.recruiting.messages.section.recorded', { at: format.instant(message.sentAt) }) : t('huvela.recruiting.messages.section.draft') }}
                </span>
              </li>
            </ul>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.recruiting.messages.section.empty') }}
            </p>
          </section>

          <section
            v-if="data.history && data.history.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.recruiting.candidacies.history.title')" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.history"
                :key="item.candidacyId"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/candidacies/${item.candidacyId}`"
                  class="flex min-h-16 flex-col justify-center gap-1 py-2"
                >
                  <span class="font-medium text-primary">{{ item.opening.number }} · {{ item.opening.title }}</span>
                  <span class="text-sm text-muted">
                    {{ format.instant(item.arrivedAt) }}
                    · {{ item.outcome ? t(`huvela.recruiting.configuration.outcomes.${item.outcome}`) : t('huvela.recruiting.candidacies.states.active') }}
                  </span>
                </NuxtLink>
              </li>
            </ul>
          </section>

          <MoveForm
            v-model:open="moveOpen"
            :candidacy="{ id: data.id, version: data.version, stageId: data.stage.id, label }"
            :stages="data.stages"
            :close-reasons="data.closeReasons"
            :target="moveTarget"
            @saved="refresh()"
          />
          <HoldForm
            v-model:open="holdOpen"
            :candidacy-id="data.id"
            :version="data.version"
            @saved="refresh()"
          />
          <WithdrawalForm
            v-model:open="withdrawOpen"
            :candidacy-id="data.id"
            :version="data.version"
            :close-reasons="data.closeReasons"
            @saved="refresh()"
          />
          <MessageComposer
            v-model:open="messageOpen"
            :candidacy-id="data.id"
            @done="refresh()"
          />
          <ReasonForm
            v-model:open="reopenOpen"
            :title="t('huvela.recruiting.candidacies.actions.reopen')"
            :intro="t('huvela.recruiting.candidacies.detail.reopen_intro')"
            :submit-label="t('huvela.recruiting.candidacies.actions.reopen')"
            :run="(reason) => withReason(() => commands.reopen.run({ reason }, { expectedVersion: data.version }), () => commands.reopen.message)"
          />
          <ReasonForm
            v-model:open="cannotOpen"
            :title="t('huvela.recruiting.candidacies.actions.cannot_inform')"
            :intro="t('huvela.recruiting.candidacies.detail.cannot_inform_intro')"
            :submit-label="t('huvela.recruiting.candidacies.actions.cannot_inform')"
            :run="(reason) => withReason(() => commands.cannotInform.run({ candidacyId: data.id, reason }, { expectedVersion: data.version }), () => commands.cannotInform.message)"
          />
          <ReasonForm
            v-model:open="retractOpen"
            :title="t('huvela.recruiting.candidacies.notes.retract')"
            :intro="t('huvela.recruiting.candidacies.notes.retract_intro')"
            :submit-label="t('huvela.recruiting.candidacies.notes.retract')"
            :run="(reason) => withReason(() => retraction.run({ reason }), () => retraction.message)"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
