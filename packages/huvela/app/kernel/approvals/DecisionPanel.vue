<script setup lang="ts">
/**
 * The decision of an Approval Case (ADR 0007): approve, return or reject, with a reason; a
 * sole-authority decision also asks for the requester's explicit statement. Shown only when the
 * viewer may decide now (as approver, as Substitute today or as sole authority); the case page
 * docks it under the current stage of the route. Deciding goes through the decide command, which
 * checks the case's version; `changed` tells the page to read the case again.
 */
import { computed, ref } from 'vue';
import { useHuvelaCommand } from '../screens';
import type { CaseStatus, CaseTrail, Outcome } from './forms';

const props = defineProps<{ trail: CaseTrail }>();
const emit = defineEmits<{ changed: [status: CaseStatus] }>();

const { t } = useI18n();
const toast = useToast();

const comment = ref('');
const statement = ref('');

const decide = computed(() => props.trail.viewer.decide);
const soleAuthority = computed(() => decide.value?.actedAs === 'sole_authority');

const deciding = useHuvelaCommand<{ outcome: Outcome; comment: string | null; statement: string | null }, CaseStatus>('POST', () => `/api/huvela/ui/approvals/cases/${props.trail.id}/decide`);

async function submit(outcome: Outcome) {
  const done = await deciding.run(
    { outcome, comment: comment.value.trim() || null, statement: soleAuthority.value ? statement.value.trim() || null : null },
    { expectedVersion: props.trail.version },
  );
  if (!done) return;
  comment.value = '';
  statement.value = '';
  toast.add({ title: t(`huvela.approvals.panel.done.${outcome}`), color: 'success', icon: 'i-lucide-check' });
  emit('changed', done);
}
</script>

<template>
  <section
    v-if="decide"
    class="flex flex-col gap-3"
  >
    <ImansSectionHeader
      :title="t('huvela.approvals.panel.decide.title')"
      :description="decide.actedAs === 'substitute' ? t('huvela.approvals.panel.decide.as_substitute', { name: decide.onBehalfOfName ?? t('huvela.approvals.panel.someone') }) : t('huvela.approvals.panel.decide.description')"
    />
    <UCard>
      <div class="flex flex-col gap-4">
        <UFormField
          v-if="soleAuthority"
          name="statement"
          :label="t('huvela.approvals.panel.decide.statement')"
          :description="t('huvela.approvals.panel.decide.statement_help')"
          required
        >
          <UTextarea
            v-model="statement"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="comment"
          :label="t('huvela.approvals.panel.decide.comment')"
          :description="t('huvela.approvals.panel.decide.comment_help')"
        >
          <UTextarea
            v-model="comment"
            class="w-full"
          />
        </UFormField>
        <ImansFormError :message="deciding.message ?? null" />
        <div class="flex flex-wrap gap-3">
          <UButton
            :label="t('huvela.approvals.panel.decide.approve')"
            icon="i-lucide-check"
            color="primary"
            :loading="deciding.pending"
            @click="submit('approved')"
          />
          <UButton
            :label="t('huvela.approvals.panel.decide.return')"
            icon="i-lucide-corner-up-left"
            color="neutral"
            variant="outline"
            :loading="deciding.pending"
            @click="submit('returned')"
          />
          <UButton
            :label="t('huvela.approvals.panel.decide.reject')"
            icon="i-lucide-x"
            color="error"
            variant="outline"
            :loading="deciding.pending"
            @click="submit('rejected')"
          />
        </div>
      </div>
    </UCard>
  </section>
</template>
