<script setup lang="ts">
/**
 * The Check-ins of an onboarding, one per milestone in days after the start, the next one first in
 * time order: due day, state, the notes of both sides and the attention points. The manager (or HR
 * with `performance`) holds or skips one; the newcomer writes their own notes. There is no score.
 * Notes a viewer may not read show as hidden, never as empty.
 */
import { computed, ref } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { useTimeFormat } from '../../../kernel/time';
import CheckInForm from './CheckInForm.vue';
import CheckInSkipForm from './CheckInSkipForm.vue';
import { ATTENTION_TOPIC_KIND, type CheckInView, type OnboardingView } from './types';

const props = defineProps<{ onboarding: OnboardingView }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const topics = useCatalogOptions(ATTENTION_TOPIC_KIND);

const selected = ref<CheckInView | null>(null);
const holdOpen = ref(false);
const skipOpen = ref(false);
const writer = ref<'subject' | 'manager'>('manager');

const checkIns = computed(() => props.onboarding.checkIns ?? []);
const topicLabel = (code: string) => topics.options.value.find(option => option.value === code)?.label ?? code;

const stateIcon = (item: CheckInView) => (item.state === 'held' ? 'i-lucide-circle-check' : item.state === 'skipped' ? 'i-lucide-circle-slash' : 'i-lucide-circle');
const stateColor = (item: CheckInView) => (item.state === 'held' ? 'success' as const : item.overdue ? 'warning' as const : 'neutral' as const);

function hold(item: CheckInView, as: 'subject' | 'manager'): void {
  selected.value = item;
  writer.value = as;
  holdOpen.value = true;
}

function skip(item: CheckInView): void {
  selected.value = item;
  skipOpen.value = true;
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.journeys.onboarding.check_ins.title')"
      :description="t('huvela.journeys.onboarding.check_ins.description')"
    />
    <p
      v-if="checkIns.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.journeys.onboarding.check_ins.empty') }}
    </p>
    <ol
      v-else
      class="flex flex-col divide-y divide-default"
    >
      <li
        v-for="item in checkIns"
        :key="item.id"
        class="flex min-h-16 flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <UIcon
            :name="stateIcon(item)"
            class="size-5 shrink-0"
            aria-hidden="true"
          />
          <span class="font-medium text-highlighted">{{ t('huvela.journeys.onboarding.check_ins.milestone', { days: item.milestone }) }}</span>
          <UBadge
            :label="item.state ? t(`huvela.journeys.onboarding.check_in_states.${item.state}`) : t('huvela.journeys.onboarding.hidden')"
            :color="stateColor(item)"
            variant="subtle"
          />
          <UBadge
            :label="item.required ? t('huvela.journeys.onboarding.check_ins.required') : t('huvela.journeys.onboarding.check_ins.optional')"
            color="neutral"
            variant="outline"
          />
        </div>
        <p class="text-sm text-muted">
          <template v-if="item.state === 'held' && item.heldOn">
            {{ t('huvela.journeys.onboarding.check_ins.held_on_date', { date: format.date(item.heldOn) }) }}
          </template>
          <template v-else-if="item.state === 'skipped' && item.skipReason">
            {{ t('huvela.journeys.onboarding.check_ins.skipped_because', { reason: t(`huvela.journeys.onboarding.skip_reasons.${item.skipReason}`) }) }}
          </template>
          <template v-else-if="item.dueOn">
            {{ t('huvela.journeys.onboarding.check_ins.due', { date: format.date(item.dueOn) }) }}
          </template>
          <span
            v-if="item.overdue"
            class="text-warning"
          > · {{ t('huvela.journeys.onboarding.check_ins.overdue') }}</span>
        </p>
        <p
          v-if="item.notesHidden"
          class="flex items-center gap-2 text-sm text-muted"
        >
          <UIcon
            name="i-lucide-eye-off"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ t('huvela.journeys.onboarding.check_ins.notes_hidden') }}
        </p>
        <dl
          v-else-if="item.managerNotes || item.newcomerNotes || item.skipNote"
          class="grid grid-cols-1 gap-3 text-sm @3xl:grid-cols-2"
        >
          <div
            v-if="item.managerNotes"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ t('huvela.journeys.onboarding.check_ins.manager_notes') }}
            </dt>
            <dd class="whitespace-pre-line text-highlighted">
              {{ item.managerNotes }}
            </dd>
          </div>
          <div
            v-if="item.newcomerNotes"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ t('huvela.journeys.onboarding.check_ins.newcomer_notes') }}
            </dt>
            <dd class="whitespace-pre-line text-highlighted">
              {{ item.newcomerNotes }}
            </dd>
          </div>
          <div
            v-if="item.skipNote"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ t('huvela.journeys.onboarding.check_ins.skip_note') }}
            </dt>
            <dd class="whitespace-pre-line text-highlighted">
              {{ item.skipNote }}
            </dd>
          </div>
        </dl>
        <ul
          v-if="item.attentionPoints.length > 0"
          role="list"
          class="flex flex-col gap-2"
        >
          <li
            v-for="point in item.attentionPoints"
            :key="point.id"
            class="flex flex-col gap-1 rounded-md border border-default p-3 text-sm"
          >
            <span class="flex flex-wrap items-center gap-2">
              <UIcon
                name="i-lucide-flag"
                class="size-4 shrink-0"
                aria-hidden="true"
              />
              <span class="font-medium text-highlighted">{{ topicLabel(point.topic) }}</span>
              <span
                v-if="point.followUpOn"
                class="text-muted"
              >· {{ t('huvela.journeys.onboarding.check_ins.follow_up_on', { date: format.date(point.followUpOn) }) }}</span>
            </span>
            <span class="whitespace-pre-line text-default">{{ point.note }}</span>
          </li>
        </ul>
        <div
          v-if="(onboarding.may.holdCheckIns && item.state === 'scheduled') || (onboarding.may.writeOwnNotes && item.state !== 'skipped')"
          class="flex flex-wrap gap-2"
        >
          <template v-if="onboarding.may.holdCheckIns && item.state === 'scheduled'">
            <UButton
              :label="t('huvela.journeys.onboarding.check_ins.hold')"
              icon="i-lucide-message-circle"
              @click="hold(item, 'manager')"
            />
            <UButton
              :label="t('huvela.journeys.onboarding.check_ins.skip')"
              icon="i-lucide-circle-slash"
              color="neutral"
              variant="outline"
              @click="skip(item)"
            />
          </template>
          <UButton
            v-if="onboarding.may.writeOwnNotes"
            :label="item.newcomerNotes ? t('huvela.journeys.onboarding.check_ins.edit_own') : t('huvela.journeys.onboarding.check_ins.write_own')"
            icon="i-lucide-pencil"
            color="neutral"
            variant="outline"
            @click="hold(item, 'subject')"
          />
        </div>
      </li>
    </ol>
    <CheckInForm
      v-model:open="holdOpen"
      :check-in="selected"
      :writer="writer"
      @saved="emit('changed')"
    />
    <CheckInSkipForm
      v-model:open="skipOpen"
      :check-in="selected"
      @saved="emit('changed')"
    />
  </section>
</template>
