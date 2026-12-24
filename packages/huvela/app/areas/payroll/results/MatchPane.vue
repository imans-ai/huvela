<script setup lang="ts">
/**
 * One returned file of the matching queue: the file itself on the left (opened through an audited
 * read while it is still held) and, on the right, what the proposal rests on (Legal Entity,
 * Registration Number, CPF, period, kind) with the decision: confirm the proposal, assign the file
 * to someone else, keep it in quarantine, or dismiss it with a reason. Nothing is published on a
 * name match alone, and a held file is never readable by its Person. At level 1 the CPF is not read
 * from the file, and a file with several people's statements is dismissed (the office is asked for
 * one file per person).
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import ReasonForm from '../runs/ReasonForm.vue';
import type { RunDetail } from '../runs/types';
import { heldFileUrl, matchUrl } from './queries';
import { isOpen } from './queue';
import { type HeldFile, type MatchAction, type MatchRow, STATEMENT_KINDS, type StatementKind } from './types';

const props = defineProps<{
  run: RunDetail;
  match: MatchRow;
  /** The version is still being worked (not accepted or superseded). */
  workable: boolean;
  people: readonly { value: string; label: string }[];
}>();
const emit = defineEmits<{ decided: [] }>();
const { t } = useI18n();
const session = useImansSession();
const canExchange = computed(() => session.can('huvela.payroll.exchange'));
const decide = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => matchUrl(props.match.id));
const held = useHuvelaCommand<{ matchId: string }, HeldFile>('POST', () => heldFileUrl(props.match.id));
const preview = ref<string | null>(null);
const kind = ref<StatementKind>('payslip');
const assignee = ref<string | undefined>(undefined);
const dismissOpen = ref(false);
const kindItems = computed(() => STATEMENT_KINDS.map(value => ({ value, label: t(`huvela.payroll.statement_kinds.${value}`) })));
const decidable = computed(() => props.workable && canExchange.value && isOpen(props.match));

function clearPreview() {
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = null;
}

async function loadPreview() {
  clearPreview();
  if (props.match.cleared || !canExchange.value) return;
  const file = await held.run({ matchId: props.match.id });
  if (!file) return;
  const bytes = Uint8Array.from(atob(file.content), char => char.charCodeAt(0));
  preview.value = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

watch(() => props.match.id, () => {
  kind.value = props.match.kind;
  assignee.value = undefined;
  void loadPreview();
}, { immediate: true });

onBeforeUnmount(clearPreview);

async function act(action: Exclude<MatchAction, 'dismiss'>) {
  const body: Record<string, unknown> = { matchId: props.match.id, action, kind: kind.value };
  if (action === 'assign') body.relationshipId = assignee.value;
  if (await decide.run(body, { expectedVersion: props.match.version })) emit('decided');
}

async function submitDismiss(reason: string): Promise<string | null> {
  if (!(await decide.run({ matchId: props.match.id, action: 'dismiss', reason }, { expectedVersion: props.match.version }))) return decide.message ?? '';
  emit('decided');
  return null;
}

const person = computed(() => {
  if (props.match.personName) return props.match.personName;
  return props.match.restricted ? t('huvela.payroll.results.restricted') : t('huvela.payroll.results.no_person');
});
const basis = computed(() => t(`huvela.payroll.results.basis.${props.match.basis.rule}`));
const reason = computed(() => {
  const value = props.match.reason;
  if (!value) return null;
  return props.match.state === 'quarantined' ? t(`huvela.payroll.results.quarantine_reasons.${value}`) : value;
});
</script>

<template>
  <div class="grid grid-cols-1 gap-4 @5xl:grid-cols-2">
    <div class="flex flex-col gap-2">
      <iframe
        v-if="preview"
        :src="preview"
        :title="t('huvela.payroll.results.preview_title', { name: match.fileName })"
        class="h-144 w-full rounded-md border border-default"
      />
      <div
        v-else
        class="flex h-48 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-default p-4 text-center text-sm text-muted"
      >
        <UIcon
          name="i-lucide-file-text"
          class="size-6"
        />
        <span v-if="held.pending">{{ t('huvela.payroll.results.preview_loading') }}</span>
        <span v-else-if="held.message">{{ held.message }}</span>
        <span v-else-if="match.cleared">{{ t('huvela.payroll.results.preview_cleared') }}</span>
        <span v-else>{{ t('huvela.payroll.results.preview_unavailable') }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-muted">{{ match.fileName }}</span>
        <UButton
          v-if="preview"
          color="neutral"
          variant="ghost"
          icon="i-lucide-external-link"
          :to="preview"
          target="_blank"
          rel="noopener"
          :label="t('huvela.payroll.results.preview_tab')"
        />
      </div>
    </div>
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-medium text-highlighted">
          {{ person }}
        </h3>
        <UBadge
          variant="subtle"
          :color="match.state === 'confirmed' ? 'success' : match.state === 'quarantined' ? 'warning' : match.state === 'proposed' ? 'info' : 'neutral'"
          :label="t(`huvela.payroll.results.match_states.${match.state}`)"
        />
      </div>
      <p
        v-if="reason"
        class="text-sm text-muted"
      >
        {{ reason }}
      </p>
      <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm @3xl:grid-cols-2">
        <div class="flex flex-col">
          <dt class="text-muted">
            {{ t('huvela.payroll.results.fields.legal_entity') }}
          </dt>
          <dd>{{ run.legalEntityName }}</dd>
        </div>
        <div class="flex flex-col">
          <dt class="text-muted">
            {{ t('huvela.payroll.results.fields.registration_number') }}
          </dt>
          <dd>{{ match.basis.registrationNumber ?? '—' }}</dd>
        </div>
        <div class="flex flex-col">
          <dt class="text-muted">
            {{ t('huvela.payroll.results.fields.cpf') }}
          </dt>
          <dd>
            — <span class="text-muted">{{ t('huvela.payroll.results.cpf_unavailable') }}</span>
          </dd>
        </div>
        <div class="flex flex-col">
          <dt class="text-muted">
            {{ t('huvela.payroll.results.fields.period') }}
          </dt>
          <dd>{{ run.periodKey }}</dd>
        </div>
        <div class="flex flex-col">
          <dt class="text-muted">
            {{ t('huvela.payroll.results.fields.basis') }}
          </dt>
          <dd>{{ basis }}</dd>
        </div>
        <div
          v-if="!decidable"
          class="flex flex-col"
        >
          <dt class="text-muted">
            {{ t('huvela.payroll.results.fields.kind') }}
          </dt>
          <dd>{{ t(`huvela.payroll.statement_kinds.${match.kind}`) }}</dd>
        </div>
      </dl>
      <template v-if="decidable">
        <UFormField
          name="kind"
          :label="t('huvela.payroll.results.fields.kind')"
        >
          <USelect
            v-model="kind"
            class="w-full"
            :items="kindItems"
          />
        </UFormField>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="match.state === 'proposed' && match.relationshipId"
            icon="i-lucide-check"
            :loading="decide.pending"
            :label="t('huvela.payroll.results.confirm')"
            @click="act('confirm')"
          />
          <UButton
            v-if="match.state === 'proposed'"
            color="neutral"
            variant="outline"
            icon="i-lucide-shield-alert"
            :label="t('huvela.payroll.results.quarantine')"
            @click="act('quarantine')"
          />
        </div>
        <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-end">
          <UFormField
            name="relationshipId"
            class="w-full"
            :label="t('huvela.payroll.results.assign_label')"
          >
            <USelectMenu
              v-model="assignee"
              class="w-full"
              value-key="value"
              :items="[...people]"
              :placeholder="t('huvela.payroll.results.assign_placeholder')"
            />
          </UFormField>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-user-check"
            :disabled="!assignee"
            :label="t('huvela.payroll.results.assign')"
            @click="act('assign')"
          />
        </div>
        <p class="text-sm text-muted">
          {{ t('huvela.payroll.results.several_people_help') }}
        </p>
        <div>
          <UButton
            color="error"
            variant="ghost"
            icon="i-lucide-trash-2"
            :label="t('huvela.payroll.results.dismiss')"
            @click="dismissOpen = true"
          />
        </div>
      </template>
      <ImansFormError :message="decide.message ?? ''" />
    </div>
    <ReasonForm
      v-model:open="dismissOpen"
      :title="t('huvela.payroll.results.dismiss_title')"
      :intro="t('huvela.payroll.results.dismiss_intro', { name: match.fileName })"
      :label="t('huvela.payroll.fields.reason')"
      :submit-label="t('huvela.payroll.results.dismiss')"
      :min-length="3"
      :submit="submitDismiss"
    />
  </div>
</template>
