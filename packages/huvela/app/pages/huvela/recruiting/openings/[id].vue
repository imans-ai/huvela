<script setup lang="ts">
/**
 * One Opening (`/huvela/recruiting/openings/[id]`): its requisition's headcount, its hiring team
 * with their roles, its stages in order and its Selection Criteria. A recruiter whose Grant reaches
 * it changes the team, stages and criteria and pauses, resumes, closes or cancels it; a member of
 * its hiring team reads it, in their role, and nothing else. The pipeline (`OpeningPipeline`)
 * shows its Candidacies as a board of stages with a list twin.
 */
import { computed, ref } from 'vue';
import {
  CriteriaForm, EvaluationPolicy, OpeningPipeline, PostingEditor, ReasonForm, StagesForm, TeamForm, openingStateColor, useOpening, useOpeningCommands,
} from '../../../../areas/recruiting';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.openings', to: '/huvela/recruiting/openings' }, { labelKey: 'huvela.recruiting.breadcrumbs.opening' }],
  permission: 'huvela.recruiting.participate',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const route = useRoute();
const id = computed(() => String(route.params.id));
const opening = useOpening(id);
const commands = useOpeningCommands(id);
const teamOpen = ref(false);
const stagesOpen = ref(false);
const criteriaOpen = ref(false);
const pauseOpen = ref(false);
const closeOpen = ref(false);
const cancelOpen = ref(false);
const version = () => opening.data?.version ?? 0;

async function resume() {
  const result = await commands.resume.run({}, { expectedVersion: version() });
  if (!result) {
    toast.add({ title: commands.resume.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.recruiting.openings.detail.resumed'), color: 'success' });
  await opening.refresh();
}

async function withReason(command: typeof commands.pause, reason: string): Promise<string | null> {
  const result = await command.run({ reason }, { expectedVersion: version() });
  if (!result) return command.message ?? '';
  await opening.refresh();
  return null;
}
</script>

<template>
  <ImansPage
    id="huvela-recruiting-opening"
    width="wide"
  >
    <HuvelaRegion
      :query="opening"
      :not-found="{ title: t('huvela.recruiting.openings.detail.not_found_title'), description: t('huvela.recruiting.openings.detail.not_found_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-briefcase"
            :title="`${data.number} · ${data.title}`"
            :description="`${data.unit.name ?? '—'} · ${data.legalEntity.name ?? '—'}`"
          />
          <div class="flex flex-wrap gap-2">
            <UBadge
              :color="openingStateColor(data.state)"
              variant="subtle"
              :label="t(`huvela.recruiting.openings.states.${data.state}`)"
            />
            <UBadge
              v-if="data.confidential"
              color="neutral"
              variant="outline"
              icon="i-lucide-lock"
              :label="t('huvela.recruiting.openings.confidential')"
            />
            <UBadge
              v-for="role in data.myRoles"
              :key="role"
              color="primary"
              variant="outline"
              :label="t('huvela.recruiting.openings.detail.my_role', { role: t(`huvela.recruiting.openings.roles.${role}`) })"
            />
          </div>
          <UAlert
            v-if="data.requisition.slots.filled && data.state === 'open'"
            icon="i-lucide-badge-check"
            color="info"
            variant="subtle"
            :title="t('huvela.recruiting.openings.detail.filled_title')"
            :description="t('huvela.recruiting.openings.detail.filled_description')"
          />
          <UAlert
            v-if="data.state === 'paused' && data.pausedReason"
            icon="i-lucide-pause"
            color="warning"
            variant="subtle"
            :title="t('huvela.recruiting.openings.detail.paused_title')"
            :description="data.pausedReason"
          />
          <div
            v-if="data.actions.length > 0"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="data.actions.includes('resume')"
              icon="i-lucide-play"
              :label="t('huvela.recruiting.openings.actions.resume')"
              :loading="commands.resume.pending"
              @click="resume"
            />
            <UButton
              v-if="data.actions.includes('pause')"
              color="neutral"
              variant="outline"
              icon="i-lucide-pause"
              :label="t('huvela.recruiting.openings.actions.pause')"
              @click="pauseOpen = true"
            />
            <UButton
              v-if="data.actions.includes('close')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.openings.actions.close')"
              @click="closeOpen = true"
            />
            <UButton
              v-if="data.actions.includes('cancel')"
              color="error"
              variant="outline"
              :label="t('huvela.recruiting.openings.actions.cancel')"
              @click="cancelOpen = true"
            />
          </div>

          <dl class="grid gap-4 @3xl:grid-cols-3">
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.openings.fields.requisition') }}
              </dt>
              <dd>
                <NuxtLink
                  :to="`/huvela/recruiting/requisitions/${data.requisition.id}`"
                  class="text-primary"
                >
                  {{ data.requisition.number }}
                </NuxtLink>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.openings.fields.slots') }}
              </dt>
              <dd>{{ t('huvela.recruiting.openings.list.slots', { free: data.requisition.slots.free, live: data.requisition.slots.live }) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.openings.fields.opened_at') }}
              </dt>
              <dd>
                {{ data.openedAt ? format.instant(data.openedAt) : '—' }}
                <span
                  v-if="data.ageDays !== null"
                  class="block text-sm text-muted"
                >{{ t('huvela.recruiting.openings.detail.age', data.ageDays) }}</span>
              </dd>
            </div>
          </dl>

          <OpeningPipeline :opening-id="data.id" />
          <PostingEditor
            v-if="data.actions.includes('save_criteria') && !data.confidential"
            :opening-id="data.id"
            :criteria="data.criteria"
          />

          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.recruiting.openings.team.title')">
              <template #actions>
                <UButton
                  v-if="data.actions.includes('change_team')"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-users"
                  :label="t('huvela.recruiting.openings.team.edit')"
                  @click="teamOpen = true"
                />
              </template>
            </ImansSectionHeader>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="member in data.team"
                :key="member.id"
                class="flex min-h-16 flex-wrap items-center gap-2 py-2"
              >
                <span class="flex-1 font-medium text-highlighted">{{ member.person.name ?? '—' }}</span>
                <UBadge
                  color="neutral"
                  variant="subtle"
                  :label="t(`huvela.recruiting.openings.roles.${member.role}`)"
                />
                <UBadge
                  v-if="member.lead"
                  color="primary"
                  variant="subtle"
                  :label="t('huvela.recruiting.openings.team.lead')"
                />
                <span class="text-sm text-muted">{{ t('huvela.recruiting.openings.team.since', { date: format.date(member.validFrom) }) }}</span>
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t('huvela.recruiting.openings.stages.title')"
              :description="t('huvela.recruiting.openings.stages.revision', { revision: data.pipelineRevision })"
            >
              <template #actions>
                <UButton
                  v-if="data.actions.includes('save_stages')"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-list-ordered"
                  :label="t('huvela.recruiting.openings.stages.edit')"
                  @click="stagesOpen = true"
                />
              </template>
            </ImansSectionHeader>
            <ol class="flex flex-col divide-y divide-default">
              <li
                v-for="(stage, index) in data.stages"
                :key="stage.id"
                class="flex min-h-16 flex-wrap items-center gap-2 py-2"
              >
                <span class="text-sm text-muted">{{ index + 1 }}.</span>
                <span class="flex-1 font-medium text-highlighted">{{ stage.name }}</span>
                <UBadge
                  color="neutral"
                  variant="subtle"
                  :label="t(`huvela.recruiting.configuration.stage_kinds.${stage.kind}`)"
                />
                <span
                  v-if="stage.expectedDays"
                  class="text-sm text-muted"
                >{{ t('huvela.recruiting.openings.stages.expected', stage.expectedDays) }}</span>
              </li>
            </ol>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.recruiting.openings.criteria.title')">
              <template #actions>
                <UButton
                  v-if="data.actions.includes('save_criteria')"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-list-checks"
                  :label="t('huvela.recruiting.openings.criteria.edit')"
                  @click="criteriaOpen = true"
                />
              </template>
            </ImansSectionHeader>
            <p
              v-if="data.criteria.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.recruiting.openings.criteria.empty') }}
            </p>
            <ul
              v-else
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="criterion in data.criteria"
                :key="criterion.id"
                class="flex min-h-16 flex-col gap-1 py-2"
              >
                <span class="flex flex-wrap items-center gap-2 font-medium text-highlighted">
                  {{ criterion.name }}
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    :label="t(`huvela.recruiting.openings.criterion_kinds.${criterion.kind}`)"
                  />
                </span>
                <span
                  v-if="criterion.monthsInActivity"
                  class="text-sm text-muted"
                >{{ t('huvela.recruiting.openings.criteria.months', criterion.monthsInActivity) }}</span>
                <span
                  v-if="criterion.description"
                  class="text-sm text-muted"
                >{{ criterion.description }}</span>
              </li>
            </ul>
          </section>

          <EvaluationPolicy
            v-if="data.actions.includes('save_stages')"
            :opening="data"
            @saved="opening.refresh()"
          />
          <TeamForm
            v-model:open="teamOpen"
            :opening="data"
            @saved="opening.refresh()"
          />
          <StagesForm
            v-model:open="stagesOpen"
            :opening="data"
            @saved="opening.refresh()"
          />
          <CriteriaForm
            v-model:open="criteriaOpen"
            :opening="data"
            @saved="opening.refresh()"
          />
          <ReasonForm
            v-model:open="pauseOpen"
            :title="t('huvela.recruiting.openings.actions.pause')"
            :intro="t('huvela.recruiting.openings.detail.pause_intro')"
            :submit-label="t('huvela.recruiting.openings.actions.pause')"
            :run="(reason) => withReason(commands.pause, reason)"
          />
          <ReasonForm
            v-model:open="closeOpen"
            :title="t('huvela.recruiting.openings.actions.close')"
            :intro="t('huvela.recruiting.openings.detail.close_intro')"
            :submit-label="t('huvela.recruiting.openings.actions.close')"
            :run="(reason) => withReason(commands.close, reason)"
          />
          <ReasonForm
            v-model:open="cancelOpen"
            :title="t('huvela.recruiting.openings.actions.cancel')"
            :intro="t('huvela.recruiting.openings.detail.cancel_intro')"
            :submit-label="t('huvela.recruiting.openings.actions.cancel')"
            :run="(reason) => withReason(commands.cancel, reason)"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
