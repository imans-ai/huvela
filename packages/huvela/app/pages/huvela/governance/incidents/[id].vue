<script setup lang="ts">
/**
 * Governance → one incident record (Resolução CD/ANPD 15/2024): what happened and what it affected,
 * the assessment of the risk, the communications it owes with their legal deadlines and where those
 * come from, and closing it once nothing is owed.
 *
 * Its lifecycle heads the page as a stage track (recorded, assessed, communicated, closed),
 * horizontal from `@3xl` and vertical on a phone; selecting a stage says what happens in it. Each
 * communication still owed shows its legal deadline as a countdown with its date, "Overdue" once
 * past.
 */
import {
  AssessIncidentForm, CommunicationForm, DUTY_COLORS, DeadlineBadge, type IncidentDuty, type IncidentRow, deadlineToday, incidentTrack, useIncident,
} from '../../../../areas/governance';
import { HuvelaRegion, useHuvelaCommand } from '../../../../kernel/screens';
import { useLegalEntities } from '../../../../kernel/structure';
import { useTimeFormat } from '../../../../kernel/time';
import { StageTrack, useStageTrackCopy } from '../../../../kernel/visual';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' },
    { labelKey: 'huvela.governance.nav.incidents', to: '/huvela/governance/incidents' },
    { labelKey: 'huvela.governance.incidents.detail.breadcrumb' },
  ],
  permission: 'huvela.governance.view',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const session = useImansSession();
const id = computed(() => String(route.params.id));
const incident = useIncident(id);
const entities = useLegalEntities(true);
const canManage = computed(() => session.can('huvela.incidents.manage'));
const assessOpen = ref(false);
const communicationOpen = ref(false);
const duty = ref<IncidentDuty>('authority');
const closing = useHuvelaCommand<Record<string, never>, IncidentRow>('POST', () => `/api/huvela/ui/governance/incidents/${id.value}/close`);

const today = deadlineToday(new Date());
const trackCopy = useStageTrackCopy(() => t('huvela.governance.track.incident_title'));
const track = (row: IncidentRow) => incidentTrack(row, today, (key, values) => (values ? t(key, values) : t(key)));

const entityName = (entityId: string) => (entities.data ?? []).find(entity => entity.id === entityId)?.displayName ?? entityId;

function dutyLine(item: IncidentRow['duties'][number]): string {
  if (item.notifiedOn) return t('huvela.governance.incidents.detail.notified_on', { date: format.date(item.notifiedOn) });
  if (item.dueOn) return t('huvela.governance.incidents.detail.due_on', { date: format.date(item.dueOn) });
  return t('huvela.governance.incidents.detail.no_deadline');
}

function note(which: IncidentDuty) {
  duty.value = which;
  communicationOpen.value = true;
}

async function close(row: IncidentRow) {
  const confirmed = await confirm({
    title: t('huvela.governance.incidents.close.title', { protocol: row.protocol }),
    description: t('huvela.governance.incidents.close.description'),
    confirmLabel: t('huvela.governance.incidents.close.confirm'),
  });
  if (!confirmed) return;
  const done = await closing.run({}, { expectedVersion: row.version });
  if (!done) {
    toast.add({ title: closing.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.governance.incidents.close.done'), color: 'success', icon: 'i-lucide-check' });
  await incident.refresh();
}

const notFound = computed(() => ({
  icon: 'i-lucide-siren',
  title: t('huvela.governance.incidents.detail.not_found.title'),
  description: t('huvela.governance.incidents.detail.not_found.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-incident"
    width="medium"
  >
    <HuvelaRegion
      :query="incident"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-siren"
            :title="data.title"
            :description="t('huvela.governance.incidents.detail.subtitle', { protocol: data.protocol, state: t(`huvela.governance.incident_states.${data.state}`) })"
          />
          <StageTrack
            :stages="track(data)"
            :copy="trackCopy"
          >
            <template #stage="{ stage }">
              <p class="text-sm text-muted">
                {{ t(`huvela.governance.track.help.${stage.id}`) }}
              </p>
            </template>
          </StageTrack>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.incidents.detail.what')"
              :level="2"
            />
            <dl class="grid grid-cols-1 gap-4 @md:grid-cols-2">
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.detected_at') }}
                </dt>
                <dd>{{ format.instant(data.detectedAt) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.aware_on') }}
                </dt>
                <dd>{{ format.date(data.awareOn) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.legal_entities') }}
                </dt>
                <dd>{{ data.legalEntityIds.map(entityName).join(', ') }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.subjects_affected') }}
                </dt>
                <dd>{{ data.subjectsAffected ?? '—' }}</dd>
              </div>
              <div class="@md:col-span-2">
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.data_classes') }}
                </dt>
                <dd>{{ data.dataClasses.length > 0 ? data.dataClasses.map(item => t(`huvela.access.classes.${item}`)).join(', ') : '—' }}</dd>
              </div>
              <div class="@md:col-span-2">
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.description') }}
                </dt>
                <dd class="whitespace-pre-line">
                  {{ data.description ?? '—' }}
                </dd>
              </div>
            </dl>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.incidents.detail.assessment')"
              :level="2"
            >
              <template
                v-if="canManage && data.state !== 'closed'"
                #actions
              >
                <UButton
                  :label="data.relevantRisk === null ? t('huvela.governance.incidents.assess.action') : t('huvela.governance.incidents.assess.again')"
                  color="neutral"
                  variant="outline"
                  @click="assessOpen = true"
                />
              </template>
            </ImansSectionHeader>
            <div
              v-if="data.relevantRisk !== null"
              class="flex flex-col gap-2"
            >
              <p class="font-medium text-highlighted">
                {{ data.relevantRisk ? t('huvela.governance.incidents.assess.relevant') : t('huvela.governance.incidents.assess.not_relevant') }}
              </p>
              <p class="whitespace-pre-line">
                {{ data.assessment }}
              </p>
              <p class="text-sm text-muted">
                {{ t('huvela.governance.incidents.detail.assessed_by', { at: data.assessedAt ? format.instant(data.assessedAt) : '', name: data.assessedByName ?? '—' }) }}
              </p>
            </div>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.incidents.detail.not_assessed') }}
            </p>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.incidents.detail.communications')"
              :level="2"
            />
            <p
              v-if="data.duties.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.incidents.none_owed') }}
            </p>
            <ul
              v-else
              role="list"
              class="flex flex-col gap-4"
            >
              <li
                v-for="item in data.duties"
                :key="item.duty"
                class="flex flex-col gap-2"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ t(`huvela.governance.duties.${item.duty}`) }}</span>
                  <UBadge
                    :label="t(`huvela.governance.duty_standings.${item.standing}`)"
                    :color="DUTY_COLORS[item.standing]"
                    variant="subtle"
                  />
                </div>
                <DeadlineBadge
                  v-if="item.dueOn && !item.notifiedOn && data.state !== 'closed'"
                  :due-on="item.dueOn"
                  :today="today"
                />
                <p
                  v-else
                  class="text-sm"
                >
                  {{ dutyLine(item) }}
                </p>
                <p
                  v-if="item.deadline"
                  class="text-sm text-muted"
                >
                  {{ t('huvela.governance.deadline.source', { source: item.deadline.source, entity: entityName(item.deadline.legalEntityId) }) }}
                </p>
                <UAlert
                  v-if="item.deadline?.awaitingValidation"
                  color="warning"
                  variant="subtle"
                  icon="i-lucide-triangle-alert"
                  :title="t('huvela.governance.deadline.awaiting_validation')"
                  :description="item.deadline.note ?? undefined"
                />
                <div v-if="canManage && data.relevantRisk === true && !item.notifiedOn && data.state !== 'closed'">
                  <UButton
                    :label="t(`huvela.governance.incidents.communication.action_${item.duty}`)"
                    color="neutral"
                    variant="outline"
                    @click="note(item.duty)"
                  />
                </div>
              </li>
            </ul>
          </UCard>
          <div
            v-if="canManage && data.state === 'assessed'"
            class="flex justify-end"
          >
            <UButton
              :label="t('huvela.governance.incidents.close.action')"
              icon="i-lucide-check"
              color="primary"
              :loading="closing.pending"
              @click="close(data)"
            />
          </div>
          <AssessIncidentForm
            v-model:open="assessOpen"
            :incident="data"
            @saved="incident.refresh()"
          />
          <CommunicationForm
            v-model:open="communicationOpen"
            :incident="data"
            :duty="duty"
            @saved="incident.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
