<script setup lang="ts">
/**
 * How a relationship ends and what it belongs to, on the Employment tab of the Person Record (an
 * Employment section): the chain it is part of (each relationship a chapter, with its Legal Entity,
 * number, dates and how it followed the one before), the recognised service, its end (applied,
 * ahead, or waiting for approval) and the actions that apply: terminate, cancel a termination that
 * has not taken effect, reinstate, rehire or convert, transfer to another Legal Entity, correct the
 * recognised service. Props as every Employment section; it emits `changed` after an action.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { kindWord } from '../core/types';
import ChainCorrectionForm from './ChainCorrectionForm.vue';
import EndingForm from './EndingForm.vue';
import SuccessorForm from './SuccessorForm.vue';
import TransferForm from './TransferForm.vue';
import { useChain } from './queries';
import { type ChainChapter, type EndingAction, appliedTermination, openEnding } from './types';

const props = defineProps<{ personId: string; relationshipId: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const chain = useChain(() => props.personId);
const KEY = 'huvela.people.relationships_chains';

const chapter = computed(() => chain.data?.chapters.find(item => item.relationshipId === props.relationshipId) ?? null);
const today = computed(() => chain.data?.today ?? '');

/** The chapters linked to this one, oldest first, as far as the viewer sees them. */
const line = computed<ChainChapter[]>(() => {
  const chapters = chain.data?.chapters ?? [];
  const current = chapter.value;
  if (!current) return [];
  const byId = new Map(chapters.map(item => [item.relationshipId, item]));
  const before: ChainChapter[] = [];
  let cursor: ChainChapter | undefined = current;
  while (cursor?.predecessor?.relationshipId) {
    cursor = byId.get(cursor.predecessor.relationshipId);
    if (!cursor || before.includes(cursor)) break;
    before.unshift(cursor);
  }
  const after: ChainChapter[] = [];
  cursor = current;
  while (cursor?.successor) {
    cursor = byId.get(cursor.successor.relationshipId);
    if (!cursor || after.includes(cursor)) break;
    after.push(cursor);
  }
  return [...before, current, ...after];
});

const applied = computed(() => (chapter.value ? appliedTermination(chapter.value) : null));
const waiting = computed(() => (chapter.value ? openEnding(chapter.value) : null));
const endAhead = computed(() => Boolean(chapter.value?.end && today.value && chapter.value.end >= today.value));

const period = (item: ChainChapter) => (item.end
  ? t(`${KEY}.period.between`, { from: format.date(item.start), to: format.date(item.end) })
  : t(`${KEY}.period.since`, { from: format.date(item.start) }));

const followed = (item: ChainChapter) => {
  if (!item.predecessor) return null;
  if (item.predecessor.external) return t(`${KEY}.chain.after_external`, { kind: t(`${KEY}.succession.${item.predecessor.successionKind}`), name: item.predecessor.external });
  return t(`${KEY}.succession.${item.predecessor.successionKind}`);
};

const endingAction = ref<EndingAction>('terminate');
const endingMovement = ref('');
const endingMovementVersion = ref(0);
const endingOpen = ref(false);
const successorOpen = ref(false);
const transferOpen = ref(false);
const correctionOpen = ref(false);

function openEndingForm(action: EndingAction, movementId: string | null = null) {
  endingAction.value = action;
  endingMovement.value = movementId ?? '';
  endingMovementVersion.value = chapter.value?.endings.find(entry => entry.movementId === movementId)?.version ?? 0;
  endingOpen.value = true;
}

async function saved() {
  await chain.refresh();
  emit('changed');
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
    />
    <HuvelaRegion
      :query="chain"
      :empty="{ icon: 'i-lucide-link', title: t(`${KEY}.chain.empty_title`), description: t(`${KEY}.chain.empty_description`) }"
    >
      <template #default>
        <div
          v-if="chapter"
          class="flex flex-col gap-4"
        >
          <UAlert
            v-if="applied && endAhead"
            color="warning"
            variant="subtle"
            icon="i-lucide-calendar-clock"
            :title="t(`${KEY}.ending.ahead_title`, { date: format.date(chapter.end!) })"
            :description="t(`${KEY}.ending.ahead_description`)"
          />
          <UAlert
            v-else-if="chapter.end && chapter.recordState === 'confirmed'"
            color="neutral"
            variant="subtle"
            icon="i-lucide-calendar-x"
            :title="t(`${KEY}.ending.ended_title`, { date: format.date(chapter.end) })"
            :description="t(`${KEY}.ending.ended_description`)"
          />
          <UAlert
            v-if="waiting"
            :color="waiting.state === 'pending' ? 'info' : 'warning'"
            variant="subtle"
            icon="i-lucide-hourglass"
            :title="t(`${KEY}.ending.${waiting.type}_${waiting.state === 'pending' ? 'pending' : 'returned'}`, { date: waiting.lastDay ? format.date(waiting.lastDay) : '' })"
            :description="waiting.transfer ? t(`${KEY}.ending.transfer_pending`) : undefined"
          />
          <ol class="flex flex-col gap-2">
            <li
              v-for="item in line"
              :key="item.relationshipId"
              class="rounded-md border border-default p-3"
              :class="item.relationshipId === relationshipId ? 'bg-elevated' : ''"
            >
              <p class="font-medium text-highlighted">
                {{ item.legalEntity.name }} · {{ t(kindWord(item.kind, 'relationship')) }}
              </p>
              <p class="text-sm text-muted">
                {{ period(item) }}
                <template v-if="item.registrationNumber">
                  · {{ t(kindWord(item.kind, 'number')) }} {{ item.registrationNumber }}
                </template>
              </p>
              <p
                v-if="followed(item)"
                class="text-sm text-muted"
              >
                {{ followed(item) }}
              </p>
            </li>
          </ol>
          <p
            v-if="line.length === 1 && !chapter.predecessor"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.chain.alone`) }}
          </p>
          <dl
            v-if="chapter.recognisedServiceFrom"
            class="grid gap-1"
          >
            <dt class="text-sm text-muted">
              {{ t(`${KEY}.fields.recognised_service_from`) }}
            </dt>
            <dd class="text-highlighted">
              {{ format.date(chapter.recognisedServiceFrom) }}
            </dd>
          </dl>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="chapter.actions.terminate"
              :label="t(`${KEY}.actions.terminate`)"
              icon="i-lucide-log-out"
              color="neutral"
              variant="outline"
              @click="openEndingForm('terminate')"
            />
            <UButton
              v-if="chapter.actions.transfer"
              :label="t(`${KEY}.actions.transfer`)"
              icon="i-lucide-building-2"
              color="neutral"
              variant="outline"
              @click="transferOpen = true"
            />
            <UButton
              v-if="chapter.actions.cancelTermination"
              :label="t(`${KEY}.actions.cancel`)"
              icon="i-lucide-undo-2"
              color="neutral"
              variant="outline"
              @click="openEndingForm('cancel', chapter.actions.cancelTermination)"
            />
            <UButton
              v-if="chapter.actions.reinstate"
              :label="t(`${KEY}.actions.reinstate`)"
              icon="i-lucide-rotate-ccw"
              color="neutral"
              variant="outline"
              @click="openEndingForm('reinstate')"
            />
            <UButton
              v-if="chapter.actions.succeed"
              :label="t(`${KEY}.actions.succeed`)"
              icon="i-lucide-user-plus"
              color="neutral"
              variant="outline"
              @click="successorOpen = true"
            />
            <UButton
              v-if="chapter.actions.resubmit"
              :label="t(`${KEY}.actions.resubmit`)"
              icon="i-lucide-send"
              color="neutral"
              variant="outline"
              @click="openEndingForm('resubmit', chapter.actions.resubmit)"
            />
            <UButton
              v-if="chapter.actions.withdraw"
              :label="t(`${KEY}.actions.withdraw`)"
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              @click="openEndingForm('withdraw', chapter.actions.withdraw)"
            />
            <UButton
              v-if="chapter.actions.withdrawTransfer"
              :label="t(`${KEY}.actions.withdraw_transfer`)"
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              @click="openEndingForm('withdraw_transfer', chapter.actions.withdrawTransfer)"
            />
            <UButton
              v-if="chapter.actions.correctChain && chapter.recordState === 'confirmed'"
              :label="t(`${KEY}.actions.correct`)"
              icon="i-lucide-pencil"
              color="neutral"
              variant="ghost"
              @click="correctionOpen = true"
            />
          </div>
        </div>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.chain.not_visible`) }}
        </p>
      </template>
    </HuvelaRegion>
    <EndingForm
      v-model:open="endingOpen"
      :chapter="chapter"
      :action="endingAction"
      :movement-id="endingMovement"
      :movement-version="endingMovementVersion"
      :today="today"
      @saved="saved"
    />
    <SuccessorForm
      v-model:open="successorOpen"
      :predecessor="chapter"
      :person-id="personId"
      :today="today"
      @saved="saved"
    />
    <TransferForm
      v-model:open="transferOpen"
      :origin="chapter"
      :person-id="personId"
      :today="today"
      @saved="saved"
    />
    <ChainCorrectionForm
      v-model:open="correctionOpen"
      :chapter="chapter"
      @saved="saved"
    />
  </section>
</template>
