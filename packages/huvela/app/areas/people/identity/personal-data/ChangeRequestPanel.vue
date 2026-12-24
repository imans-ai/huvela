<script setup lang="ts">
/**
 * One Personal Data Change Request for its decider: who asked, which field group, from when, the
 * values in force beside the proposed ones, the evidence (each Document opens in the viewer), the
 * person's note, and, when the viewer holds the step, the decision: approve (the change applies),
 * return to the person with a comment, or refuse with a reason; a Change may be recorded as a
 * Correction or the other way round. Someone who may not decide (the person's own line manager,
 * the requester) sees the request without the decision.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { countryName } from '../persons';
import { linesOf, withProposed } from './display';
import EvidenceDocument from './EvidenceDocument.vue';
import { useChangeRequestDetail, useDecideChangeRequest } from './queries';
import { CIVIL_GROUPS, type ChangeKind, requestColor } from './types';

const props = defineProps<{ requestId: string }>();
const emit = defineEmits<{ decided: [] }>();

const { t, locale } = useI18n();
const format = useImansFormat();
const KEY = 'huvela.people.identity_personal_data';
const detail = useChangeRequestDetail(() => props.requestId);
const decide = useDecideChangeRequest(() => props.requestId);
const comment = ref('');
const kind = ref<ChangeKind>('change');
const evidenceIndex = ref(0);

watch(() => detail.data?.request.kind, (value) => {
  if (value) kind.value = value;
}, { immediate: true });

const formatters = computed(() => ({
  t: (key: string, params?: Record<string, unknown>) => t(key, params ?? {}),
  date: (value: string) => format.date(value),
  country: (code: string) => countryName(code, locale.value),
  code: (_kind: 'marital_status' | 'education', code: string) => code,
}));
const currentLines = computed(() => {
  const data = detail.data;
  if (!data) return [];
  if (CIVIL_GROUPS.includes(data.request.group) && data.current.civil === null) return [{ label: t(`${KEY}.groups.${data.request.group}.title`), value: t(`${KEY}.queue.see_personal_tab`) }];
  return linesOf(data.request.group, data.current, formatters.value);
});
const proposedLines = computed(() => {
  const data = detail.data;
  if (!data || !data.request.proposed) return [];
  return linesOf(data.request.group, withProposed(data.request.group, data.current, data.request.proposed, data.request.effectiveDate), formatters.value);
});
const evidenceId = computed(() => detail.data?.request.evidence[evidenceIndex.value] ?? '');
const kindItems = computed(() => (['change', 'correction'] as const).map(value => ({ value, label: t(`${KEY}.kinds.${value}`), description: t(`${KEY}.kinds.${value}_help`) })));

async function run(outcome: 'approved' | 'returned' | 'rejected') {
  const request = detail.data?.request;
  if (!request) return;
  const done = await decide.run({ outcome, comment: comment.value.trim() || null, kind: kind.value }, { expectedVersion: request.version });
  if (!done) return;
  comment.value = '';
  await detail.refresh();
  emit('decided');
}
</script>

<template>
  <HuvelaRegion :query="detail">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <header class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <NuxtLink
              :to="`/huvela/people/${data.request.personId}`"
              class="font-heading text-lg font-medium text-highlighted hover:underline"
            >
              {{ data.request.personName }}
            </NuxtLink>
            <UBadge
              :label="t(`${KEY}.states.${data.request.state}`)"
              :color="requestColor(data.request.state)"
              variant="subtle"
            />
          </div>
          <p class="text-sm text-muted">
            {{ t(`${KEY}.groups.${data.request.group}.title`) }} · {{ t(`${KEY}.kinds.${data.request.kind}`) }} · {{ t(`${KEY}.queue.effective`, { date: format.date(data.request.effectiveDate) }) }}
          </p>
        </header>
        <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
          <section class="flex flex-col gap-2 rounded-md border border-default p-4">
            <h3 class="text-sm font-medium text-muted">
              {{ t(`${KEY}.queue.current`) }}
            </h3>
            <dl class="flex flex-col gap-2">
              <div
                v-for="(line, index) in currentLines"
                :key="index"
              >
                <dt class="text-sm text-muted">
                  {{ line.label }}
                </dt>
                <dd class="break-words text-highlighted">
                  {{ line.value }}
                </dd>
              </div>
            </dl>
          </section>
          <section class="flex flex-col gap-2 rounded-md border border-primary p-4">
            <h3 class="text-sm font-medium text-primary">
              {{ t(`${KEY}.queue.proposed`) }}
            </h3>
            <p
              v-if="proposedLines.length === 0"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.hidden`) }}
            </p>
            <dl
              v-else
              class="flex flex-col gap-2"
            >
              <div
                v-for="(line, index) in proposedLines"
                :key="index"
              >
                <dt class="text-sm text-muted">
                  {{ line.label }}
                </dt>
                <dd class="break-words text-highlighted">
                  {{ line.value }}
                </dd>
              </div>
            </dl>
          </section>
        </div>
        <p
          v-if="data.request.note"
          class="text-default"
        >
          <span class="font-medium">{{ t(`${KEY}.queue.note`) }}</span> {{ data.request.note }}
        </p>
        <section
          v-if="data.request.evidence.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.queue.evidence`, { count: data.request.evidence.length })" />
          <div
            v-if="data.request.evidence.length > 1"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-for="(id, index) in data.request.evidence"
              :key="id"
              :label="t(`${KEY}.queue.evidence_item`, { number: index + 1 })"
              :color="index === evidenceIndex ? 'primary' : 'neutral'"
              variant="outline"
              @click="evidenceIndex = index"
            />
          </div>
          <EvidenceDocument
            v-if="evidenceId"
            :key="evidenceId"
            :document-id="evidenceId"
          />
        </section>
        <section
          v-if="data.request.waitingForYou && data.request.state === 'submitted'"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader :title="t(`${KEY}.queue.decide`)" />
          <URadioGroup
            v-model="kind"
            :items="kindItems"
            :legend="t(`${KEY}.queue.record_as`)"
          />
          <UFormField
            :label="t(`${KEY}.queue.comment`)"
            :description="t(`${KEY}.queue.comment_help`)"
          >
            <UTextarea
              v-model="comment"
              :rows="3"
              class="w-full"
            />
          </UFormField>
          <ImansFormError :message="decide.message" />
          <div class="flex flex-col gap-2 @md:flex-row">
            <UButton
              :label="t(`${KEY}.queue.approve`)"
              icon="i-lucide-check"
              color="primary"
              class="min-h-12 justify-center"
              :loading="decide.pending"
              @click="run('approved')"
            />
            <UButton
              :label="t(`${KEY}.queue.return`)"
              icon="i-lucide-corner-up-left"
              color="neutral"
              variant="outline"
              class="min-h-12 justify-center"
              :loading="decide.pending"
              @click="run('returned')"
            />
            <UButton
              :label="t(`${KEY}.queue.reject`)"
              icon="i-lucide-x"
              color="error"
              variant="outline"
              class="min-h-12 justify-center"
              :loading="decide.pending"
              @click="run('rejected')"
            />
          </div>
        </section>
        <p
          v-else-if="data.request.state === 'submitted'"
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.queue.not_yours`) }}
        </p>
        <p
          v-if="data.request.decisionComment"
          class="text-default"
        >
          <span class="font-medium">{{ t(`${KEY}.history.decider_said`) }}</span> {{ data.request.decisionComment }}
        </p>
      </div>
    </template>
  </HuvelaRegion>
</template>
