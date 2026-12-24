<script setup lang="ts">
/**
 * One Meeting of a 1:1 Series (`MeetingWorkspace` of "Module map"), drawn from what the server sent
 * for the viewer's role:
 *
 * - Participants: the agenda (either adds; the author edits or removes; either ticks), the series'
 *   open action items (they stay on the agenda until closed), the Shared Notes, the viewer's own
 *   Author Note with the notice that it is personal data, the goals brief when wired, the state
 *   actions and the `.ics` file.
 * - The outgoing manager: their own Author Note, read only, for 30 days.
 * - A manager above or HR: the date and state only.
 *
 * Long text fields warn against sensitive matters. On a phone everything is one column; from
 * `@3xl` the notes sit beside the agenda.
 *
 * @example
 * <MeetingWorkspace :meeting-id="id" :series="series" @changed="refresh" />
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useMeeting, useMeetingCalendarFile, useMeetingCommands, useSeriesCommands } from './queries';
import type { ActionItemView, MeetingState, SeriesView } from './types';

const props = defineProps<{ meetingId: string; series: SeriesView }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const view = useMeeting(() => props.meetingId);
const commands = useMeetingCommands(() => props.meetingId);
const seriesCommands = useSeriesCommands(() => props.series.id);
const downloadCalendar = useMeetingCalendarFile();

const newItem = ref('');
const notes = ref('');
const authorNote = ref('');
const actionText = ref('');
const actionOwner = ref('');
const actionDue = ref('');
const error = ref<string | null>(null);

watch(() => view.data, (data) => {
  notes.value = data?.sharedNotes ?? '';
  authorNote.value = data?.authorNote?.body ?? '';
}, { immediate: true });

const participants = computed(() => [props.series.participants.a, props.series.participants.b]);
const ownerItems = computed(() => participants.value.map(person => ({ value: person.personId, label: person.displayName })));
const report = computed(() => props.series.participants.b);

async function refresh(): Promise<void> {
  await view.refresh();
  emit('changed');
}

function failed(message: string | undefined): void {
  error.value = message ?? null;
}

async function addItem(): Promise<void> {
  const text = newItem.value.trim();
  if (text === '') return;
  error.value = null;
  const done = await commands.saveAgendaItem.run({ text });
  if (!done) return failed(commands.saveAgendaItem.message);
  newItem.value = '';
  await view.refresh();
}

async function tick(itemId: string, value: boolean | 'indeterminate'): Promise<void> {
  const done = await commands.saveAgendaItem.run({ itemId, done: value === true });
  if (!done) return failed(commands.saveAgendaItem.message);
  await view.refresh();
}

async function removeItem(itemId: string): Promise<void> {
  const done = await commands.saveAgendaItem.run({ itemId, remove: true });
  if (!done) return failed(commands.saveAgendaItem.message);
  await view.refresh();
}

async function saveNotes(): Promise<void> {
  if (!view.data) return;
  error.value = null;
  const done = await commands.saveNotes.run({ notes: notes.value.trim() === '' ? null : notes.value }, { expectedVersion: view.data.version });
  if (!done) return failed(commands.saveNotes.message);
  toast.add({ title: t('huvela.performance.meetings.meeting.notes_saved'), color: 'success' });
  await view.refresh();
}

async function saveAuthorNote(): Promise<void> {
  if (!view.data) return;
  error.value = null;
  const body = authorNote.value.trim() === '' ? null : authorNote.value;
  const done = await commands.saveAuthorNote.run({ body }, { expectedVersion: view.data.authorNote?.version ?? 0 });
  if (!done) return failed(commands.saveAuthorNote.message);
  toast.add({ title: t('huvela.performance.meetings.meeting.author_note_saved'), color: 'success' });
  await view.refresh();
}

async function move(state: MeetingState): Promise<void> {
  if (!view.data) return;
  error.value = null;
  const done = await commands.setState.run({ state }, { expectedVersion: view.data.version });
  if (!done) return failed(commands.setState.message);
  toast.add({ title: t(`huvela.performance.meetings.meeting.moved.${state}`), color: 'success' });
  await refresh();
}

async function closeItem(item: ActionItemView): Promise<void> {
  const done = await seriesCommands.saveActionItem.run({ itemId: item.id, state: 'done' }, { expectedVersion: item.version });
  if (!done) return failed(seriesCommands.saveActionItem.message);
  await refresh();
}

async function addAction(): Promise<void> {
  const text = actionText.value.trim();
  if (text === '') return;
  error.value = null;
  const done = await seriesCommands.saveActionItem.run({
    text,
    ...(actionOwner.value === '' ? {} : { ownerPersonId: actionOwner.value }),
    dueOn: actionDue.value === '' ? null : actionDue.value,
    meetingId: props.meetingId,
  });
  if (!done) return failed(seriesCommands.saveActionItem.message);
  actionText.value = '';
  actionDue.value = '';
  await refresh();
}

async function calendar(): Promise<void> {
  if (!await downloadCalendar(props.meetingId)) toast.add({ title: t('huvela.performance.meetings.meeting.calendar_failed'), color: 'error' });
}
</script>

<template>
  <HuvelaRegion :query="view">
    <template #default="{ data: meeting }">
      <article
        class="flex flex-col gap-6"
        :aria-label="t('huvela.performance.meetings.meeting.label', { date: format.date(meeting.on) })"
      >
        <header class="flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between">
          <div class="flex flex-col gap-1">
            <h3 class="font-heading text-base font-semibold text-highlighted">
              {{ format.date(meeting.on) }}<template v-if="meeting.time">
                · {{ format.time(meeting.time) }}
              </template>
            </h3>
            <p class="text-sm text-muted">
              {{ t(`huvela.performance.meetings.meeting_states.${meeting.state}`) }}
              <template v-if="meeting.recordedByManager">
                · {{ t('huvela.performance.meetings.meeting.recorded_by_manager', { name: report.displayName }) }}
              </template>
            </p>
          </div>
          <div
            v-if="meeting.role === 'participant'"
            class="flex flex-wrap gap-2"
          >
            <template v-if="meeting.state === 'planned'">
              <UButton
                icon="i-lucide-check"
                :loading="commands.setState.pending"
                :label="t('huvela.performance.meetings.meeting.mark_held')"
                @click="move('held')"
              />
              <UButton
                icon="i-lucide-skip-forward"
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.meetings.meeting.mark_skipped')"
                @click="move('skipped')"
              />
              <UButton
                icon="i-lucide-calendar-x"
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.meetings.meeting.cancel')"
                @click="move('cancelled')"
              />
            </template>
            <UButton
              v-else-if="meeting.state !== 'held'"
              icon="i-lucide-rotate-ccw"
              color="neutral"
              variant="outline"
              :label="t('huvela.performance.meetings.meeting.replan')"
              @click="move('planned')"
            />
            <UButton
              icon="i-lucide-calendar-plus"
              color="neutral"
              variant="outline"
              :label="t('huvela.performance.meetings.meeting.calendar')"
              @click="calendar"
            />
          </div>
        </header>

        <p
          v-if="meeting.role === 'observer'"
          class="text-sm text-muted"
        >
          {{ t('huvela.performance.meetings.meeting.observer') }}
        </p>

        <div
          v-if="meeting.role === 'participant'"
          class="grid grid-cols-1 gap-6 @3xl:grid-cols-2"
        >
          <div class="flex flex-col gap-6">
            <section class="flex flex-col gap-3">
              <h4 class="font-heading text-sm font-semibold text-highlighted">
                {{ t('huvela.performance.meetings.meeting.agenda') }}
              </h4>
              <p
                v-if="(meeting.agenda ?? []).length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.performance.meetings.meeting.agenda_empty') }}
              </p>
              <ul
                v-else
                role="list"
                class="flex flex-col gap-2"
              >
                <li
                  v-for="item in meeting.agenda"
                  :key="item.id"
                  class="flex min-h-11 items-start gap-3 rounded-md border border-default p-3"
                >
                  <UCheckbox
                    :model-value="item.done"
                    :aria-label="t('huvela.performance.meetings.meeting.tick', { item: item.text })"
                    @update:model-value="(value) => tick(item.id, value)"
                  />
                  <span class="min-w-0 flex-1">
                    <span :class="item.done ? 'block text-muted line-through' : 'block text-default'">{{ item.text }}</span>
                    <span class="mt-1 block text-xs text-muted">
                      {{ t('huvela.performance.meetings.meeting.added_by', { name: item.addedBy.displayName }) }}
                      <template v-if="item.reference">
                        ·
                        <NuxtLink
                          v-if="item.reference.label && item.reference.href"
                          :to="item.reference.href"
                          class="text-primary underline"
                        >{{ item.reference.label }}</NuxtLink>
                        <template v-else-if="item.reference.label">{{ item.reference.label }}</template>
                        <template v-else>{{ t('huvela.performance.meetings.meeting.reference_hidden', { kind: t(`huvela.performance.meetings.reference_kinds.${item.reference.kind}`) }) }}</template>
                      </template>
                    </span>
                  </span>
                  <ImansIconButton
                    v-if="item.mine"
                    icon="i-lucide-trash-2"
                    :label="t('huvela.performance.meetings.meeting.remove_item', { item: item.text })"
                    @click="removeItem(item.id)"
                  />
                </li>
              </ul>
              <form
                class="flex flex-col gap-2 @3xl:flex-row"
                @submit.prevent="addItem"
              >
                <UInput
                  v-model="newItem"
                  class="w-full"
                  :maxlength="1000"
                  :aria-label="t('huvela.performance.meetings.meeting.new_item')"
                  :placeholder="t('huvela.performance.meetings.meeting.new_item')"
                />
                <UButton
                  type="submit"
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="outline"
                  :loading="commands.saveAgendaItem.pending"
                  :label="t('huvela.performance.meetings.meeting.add_item')"
                />
              </form>
            </section>

            <section class="flex flex-col gap-3">
              <h4 class="font-heading text-sm font-semibold text-highlighted">
                {{ t('huvela.performance.meetings.actions.heading') }}
              </h4>
              <p
                v-if="(meeting.openActionItems ?? []).length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.performance.meetings.actions.none_open') }}
              </p>
              <ul
                v-else
                role="list"
                class="flex flex-col gap-2"
              >
                <li
                  v-for="item in meeting.openActionItems"
                  :key="item.id"
                  class="flex min-h-11 items-start gap-3 rounded-md border border-default p-3"
                >
                  <UCheckbox
                    :model-value="false"
                    :aria-label="t('huvela.performance.meetings.actions.close', { item: item.text })"
                    @update:model-value="closeItem(item)"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block text-default">{{ item.text }}</span>
                    <span class="mt-1 block text-xs text-muted">
                      {{ item.owner.displayName }}
                      <template v-if="item.dueOn">
                        · {{ t('huvela.performance.meetings.actions.due', { date: format.date(item.dueOn) }) }}
                      </template>
                      <template v-if="item.carried">
                        · {{ t('huvela.performance.meetings.actions.carried') }}
                      </template>
                    </span>
                  </span>
                </li>
              </ul>
              <form
                class="flex flex-col gap-2"
                @submit.prevent="addAction"
              >
                <UInput
                  v-model="actionText"
                  class="w-full"
                  :maxlength="1000"
                  :aria-label="t('huvela.performance.meetings.actions.new')"
                  :placeholder="t('huvela.performance.meetings.actions.new')"
                />
                <div class="flex flex-col gap-2 @3xl:flex-row">
                  <USelect
                    v-model="actionOwner"
                    class="w-full"
                    :items="ownerItems"
                    :aria-label="t('huvela.performance.meetings.actions.owner')"
                    :placeholder="t('huvela.performance.meetings.actions.owner')"
                  />
                  <UInput
                    v-model="actionDue"
                    type="date"
                    class="w-full"
                    :aria-label="t('huvela.performance.meetings.actions.due_on')"
                  />
                  <UButton
                    type="submit"
                    icon="i-lucide-plus"
                    color="neutral"
                    variant="outline"
                    :loading="seriesCommands.saveActionItem.pending"
                    :label="t('huvela.performance.meetings.actions.add')"
                  />
                </div>
              </form>
            </section>

            <section
              v-if="meeting.goalsBrief"
              class="flex flex-col gap-2 rounded-md border border-default bg-elevated/50 p-4"
            >
              <h4 class="font-heading text-sm font-semibold text-highlighted">
                {{ t('huvela.performance.meetings.meeting.goals', { name: report.displayName }) }}
              </h4>
              <ul
                role="list"
                class="flex flex-col gap-1 text-sm"
              >
                <li
                  v-for="goal in meeting.goalsBrief.items"
                  :key="goal.ref"
                >
                  {{ goal.title }} · {{ goal.attainment === null ? t('huvela.performance.meetings.meeting.unmeasured') : `${goal.attainment}%` }}
                </li>
              </ul>
            </section>
          </div>

          <div class="flex flex-col gap-6">
            <section class="flex flex-col gap-2">
              <UFormField
                name="sharedNotes"
                :label="t('huvela.performance.meetings.meeting.shared_notes')"
                :description="t('huvela.performance.meetings.meeting.shared_notes_help')"
              >
                <UTextarea
                  v-model="notes"
                  class="w-full"
                  :rows="6"
                  autoresize
                  :maxlength="20000"
                />
              </UFormField>
              <UButton
                class="self-start"
                icon="i-lucide-save"
                :loading="commands.saveNotes.pending"
                :label="t('huvela.performance.meetings.meeting.save_notes')"
                @click="saveNotes"
              />
            </section>

            <section
              v-if="meeting.canWriteAuthorNote"
              class="flex flex-col gap-2 rounded-md border border-default p-4"
            >
              <UFormField
                name="authorNote"
                :label="t('huvela.performance.meetings.meeting.author_note')"
                :description="t('huvela.performance.meetings.meeting.author_note_notice')"
              >
                <UTextarea
                  v-model="authorNote"
                  class="w-full"
                  :rows="4"
                  autoresize
                  :maxlength="20000"
                />
              </UFormField>
              <UButton
                class="self-start"
                icon="i-lucide-lock"
                color="neutral"
                variant="outline"
                :loading="commands.saveAuthorNote.pending"
                :label="t('huvela.performance.meetings.meeting.save_author_note')"
                @click="saveAuthorNote"
              />
            </section>
          </div>
        </div>

        <section
          v-else-if="meeting.authorNote"
          class="flex flex-col gap-2 rounded-md border border-default p-4"
        >
          <h4 class="font-heading text-sm font-semibold text-highlighted">
            {{ t('huvela.performance.meetings.meeting.author_note') }}
          </h4>
          <p class="text-sm text-muted">
            {{ t('huvela.performance.meetings.meeting.author_note_until') }}
          </p>
          <p class="whitespace-pre-line text-default">
            {{ meeting.authorNote.body }}
          </p>
        </section>

        <ImansFormError :message="error" />
      </article>
    </template>
  </HuvelaRegion>
</template>
