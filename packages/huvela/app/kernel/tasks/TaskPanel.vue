<script setup lang="ts">
/**
 * A Task (ADR 0007): what is asked, for whom and by when, the evidence it requires and, for one of
 * its owners once nothing is left to wait for, the completion with that evidence. A confirmation is
 * a checkbox (with an optional note); a Document is chosen among the issued Documents of the type
 * the viewer may read; a Questionnaire or an Acceptance is the record the area linked, and the
 * panel says whether it is there yet. A manager of tasks may hand an open Task to someone. Phone
 * first: one column, full-width actions.
 */
import { computed, reactive, ref } from 'vue';
import { profileKeyLabel } from '../access';
import { typeLabel } from '../documents';
import { useHuvelaCommand } from '../screens';
import { useTimeFormat } from '../time';
import { type EvidenceState, type TaskStatus, type TaskView, evidenceToSend, ownersText, taskBadge, taskTitle, templateName } from './forms';
import { useTaskOwnerSearch } from './queries';

const props = defineProps<{ task: TaskView }>();
const emit = defineEmits<{ changed: [status: TaskStatus] }>();

const { t, te } = useI18n();
const format = useTimeFormat();
const toast = useToast();

const names = {
  profile: (key: string) => profileKeyLabel(key, t),
  role: (role: string) => (te(`huvela.tasks.roles.${role}`) ? t(`huvela.tasks.roles.${role}`) : t('huvela.tasks.owner_rules.participant')),
};

const form = reactive<{ confirmed: boolean; note: string }>({ confirmed: false, note: '' });
const documentChoice = ref('');
const searchText = ref('');
const reassignTo = ref('');
const reassignReason = ref('');

const badge = computed(() => taskBadge(props.task));
const linked = computed(() => props.task.expected !== null);
const linkedReady = computed(() => props.task.expected?.status.ready === true);
const state = computed((): EvidenceState => ({ confirmed: form.confirmed, note: form.note, documentId: documentChoice.value || null }));
const evidence = computed(() => evidenceToSend(props.task.requirement, state.value, linked.value));
const canSubmit = computed(() => props.task.viewer.complete && evidence.value !== undefined && (!linked.value || linkedReady.value));
const titles = computed(() => new Map(props.task.checklist.tasks.map(item => [item.key, taskTitle(item, t)])));
const waitingText = computed(() => props.task.waitingOn.map(key => titles.value.get(key) ?? key).join(', '));
const documentItems = computed(() => props.task.documentChoices.map(item => ({
  value: item.documentId,
  label: `${item.title || typeLabel(item.type, t)} · ${format.instant(item.createdAt)}`,
})));
const requirementText = computed(() => {
  const requirement = props.task.requirement;
  return requirement.kind === 'document'
    ? t('huvela.tasks.evidence.document', { type: typeLabel(requirement.documentType, t) })
    : t(`huvela.tasks.evidence.${requirement.kind}`);
});
const linkedText = computed(() => {
  const status = props.task.expected?.status;
  if (!status) return '';
  return status.ready ? t('huvela.tasks.panel.linked.ready') : t(`huvela.tasks.errors.${status.rule}`);
});
/** Where the person answers or accepts what the Task waits for. */
const linkedPage = computed(() => {
  const expected = props.task.expected?.evidence;
  if (expected?.kind === 'questionnaire') return `/huvela/me/questionnaires/${expected.admissionId}`;
  if (expected?.kind === 'acceptance') return '/huvela/me/policies';
  if (expected?.kind === 'document') return '/huvela/me/documents';
  return null;
});

const completing = useHuvelaCommand<{ evidence: unknown }, TaskStatus>('POST', () => `/api/huvela/ui/tasks/${props.task.id}/complete`);
const reassigning = useHuvelaCommand<{ personId: string; reason: string }, TaskStatus>('POST', () => `/api/huvela/ui/tasks/${props.task.id}/reassign`);
const matches = useTaskOwnerSearch(searchText);
const personItems = computed(() => (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));

async function complete() {
  if (evidence.value === undefined) return;
  const done = await completing.run({ evidence: evidence.value }, { expectedVersion: props.task.version });
  if (!done) return;
  form.confirmed = false;
  form.note = '';
  documentChoice.value = '';
  toast.add({ title: t(done.listState === 'done' ? 'huvela.tasks.panel.done.checklist' : 'huvela.tasks.panel.done.task'), color: 'success', icon: 'i-lucide-check' });
  emit('changed', done);
}

async function reassign() {
  const done = await reassigning.run({ personId: reassignTo.value, reason: reassignReason.value.trim() }, { expectedVersion: props.task.version });
  if (!done) return;
  reassignTo.value = '';
  reassignReason.value = '';
  toast.add({ title: t('huvela.tasks.panel.reassign.done'), color: 'success', icon: 'i-lucide-user-round-check' });
  emit('changed', done);
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <UCard>
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <h2 class="font-heading text-lg font-medium text-highlighted">
            {{ taskTitle(task, t) }}
          </h2>
          <UBadge
            :label="t(`huvela.tasks.badges.${badge.key}`)"
            :color="badge.color"
            variant="subtle"
          />
        </div>
        <p
          v-if="task.description"
          class="text-sm"
        >
          {{ task.description }}
        </p>
        <dl class="grid grid-cols-1 gap-3 text-sm @md:grid-cols-2">
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.tasks.panel.owners') }}
            </dt>
            <dd>{{ ownersText(task, t, names) }}</dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.tasks.panel.due') }}
            </dt>
            <dd>{{ task.dueOn ? format.date(task.dueOn) : t('huvela.tasks.panel.no_due') }}</dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.tasks.panel.checklist') }}
            </dt>
            <dd>
              <ULink :to="task.checklist.link">
                {{ templateName(task.checklist, t) }}
              </ULink>
              <template v-if="task.checklist.personName">
                · {{ task.checklist.personName }}
              </template>
            </dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.tasks.panel.requirement') }}
            </dt>
            <dd>{{ requirementText }}</dd>
          </div>
        </dl>
      </div>
    </UCard>

    <UCard v-if="task.state === 'open'">
      <div class="flex flex-col gap-4">
        <h3 class="font-heading font-medium text-highlighted">
          {{ t('huvela.tasks.panel.complete.title') }}
        </h3>
        <UAlert
          v-if="task.waitingOn.length > 0"
          :title="t('huvela.tasks.panel.waiting.title')"
          :description="t('huvela.tasks.panel.waiting.description', { tasks: waitingText })"
          color="neutral"
          variant="subtle"
          icon="i-lucide-hourglass"
        />
        <p
          v-else-if="!task.mine"
          class="text-sm text-muted"
        >
          {{ t('huvela.tasks.panel.not_yours') }}
        </p>
        <template v-else-if="task.viewer.complete">
          <template v-if="linked">
            <UAlert
              :title="t('huvela.tasks.panel.linked.title')"
              :description="linkedText"
              :color="linkedReady ? 'success' : 'info'"
              variant="subtle"
              :icon="linkedReady ? 'i-lucide-circle-check' : 'i-lucide-clock'"
            />
            <div v-if="linkedPage && !linkedReady">
              <UButton
                :label="t('huvela.tasks.panel.linked.open')"
                :to="linkedPage"
                color="neutral"
                variant="outline"
                icon="i-lucide-external-link"
              />
            </div>
          </template>
          <template v-else-if="task.requirement.kind === 'confirmation'">
            <UCheckbox
              v-model="form.confirmed"
              :label="t('huvela.tasks.panel.confirmation.label')"
            />
            <UFormField
              name="note"
              :label="t('huvela.tasks.panel.confirmation.note')"
              :hint="t('huvela.tasks.panel.optional')"
            >
              <UTextarea
                v-model="form.note"
                class="w-full"
                :rows="3"
                :maxlength="1000"
              />
            </UFormField>
          </template>
          <template v-else-if="task.requirement.kind === 'document'">
            <UFormField
              v-if="documentItems.length > 0"
              name="documentId"
              :label="t('huvela.tasks.panel.document.label')"
              required
            >
              <USelect
                v-model="documentChoice"
                class="w-full"
                :items="documentItems"
                :placeholder="t('huvela.tasks.panel.document.placeholder')"
              />
            </UFormField>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.tasks.panel.document.none') }}
            </p>
          </template>
          <p
            v-else-if="task.requirement.kind !== 'none'"
            class="text-sm text-muted"
          >
            {{ t('huvela.tasks.panel.linked.missing') }}
          </p>
          <ImansFormError :message="completing.message ?? null" />
          <div>
            <UButton
              :label="t('huvela.tasks.panel.complete.action')"
              icon="i-lucide-check"
              color="primary"
              block
              :disabled="!canSubmit"
              :loading="completing.pending"
              @click="complete()"
            />
          </div>
        </template>
      </div>
    </UCard>

    <UCard v-else-if="task.state === 'done'">
      <div class="flex flex-col gap-2">
        <h3 class="font-heading font-medium text-highlighted">
          {{ t('huvela.tasks.panel.completed.title') }}
        </h3>
        <p class="text-sm text-muted">
          {{ t('huvela.tasks.panel.completed.by', { name: task.completedBy ?? t('huvela.tasks.panel.someone'), date: task.completedAt ? format.instant(task.completedAt) : '' }) }}
        </p>
        <p v-if="task.evidence?.kind === 'confirmation' && task.evidence.note">
          {{ task.evidence.note }}
        </p>
        <p
          v-else-if="task.evidence && task.evidence.kind !== 'none' && task.evidence.kind !== 'confirmation'"
          class="text-sm"
        >
          {{ t(`huvela.tasks.panel.completed.evidence.${task.evidence.kind}`) }}
        </p>
      </div>
    </UCard>

    <UCard v-if="task.viewer.reassign">
      <div class="flex flex-col gap-4">
        <h3 class="font-heading font-medium text-highlighted">
          {{ t('huvela.tasks.panel.reassign.title') }}
        </h3>
        <UFormField
          name="personId"
          :label="t('huvela.tasks.panel.reassign.person')"
          :description="t('huvela.tasks.panel.reassign.person_help')"
          required
        >
          <USelectMenu
            v-model="reassignTo"
            v-model:search-term="searchText"
            class="w-full"
            value-key="value"
            ignore-filter
            :items="personItems"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t('huvela.tasks.panel.reassign.reason')"
          required
        >
          <UInput
            v-model="reassignReason"
            class="w-full"
            :maxlength="500"
          />
        </UFormField>
        <ImansFormError :message="reassigning.message ?? null" />
        <div>
          <UButton
            :label="t('huvela.tasks.panel.reassign.action')"
            icon="i-lucide-user-round-check"
            color="neutral"
            variant="outline"
            :disabled="!reassignTo || !reassignReason.trim()"
            :loading="reassigning.pending"
            @click="reassign()"
          />
        </div>
      </div>
    </UCard>
  </div>
</template>
