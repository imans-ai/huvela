<script setup lang="ts">
/**
 * Governance → one data-subject request: who asked for what, through which channel, when it is due
 * and where the deadline comes from; gathering what Huvela holds about the person (downloaded as a
 * file to hand over, and logged); closing it with the outcome and the answer.
 *
 * Its lifecycle heads the page as a stage track (received, in progress, answered or closed),
 * horizontal from `@3xl` and vertical on a phone; selecting a stage says what happens in it. The
 * legal deadline is a countdown with its date, "Overdue" once past.
 */
import {
  CloseRequestForm, DeadlineBadge, type RequestExport, type RequestRow, STANDING_COLORS, deadlineToday, requestTrack, useRequest,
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
    { labelKey: 'huvela.governance.nav.requests', to: '/huvela/governance/requests' },
    { labelKey: 'huvela.governance.requests.detail.breadcrumb' },
  ],
  permission: 'huvela.governance.view',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const session = useImansSession();
const id = computed(() => String(route.params.id));
const request = useRequest(id);
const entities = useLegalEntities(true);
const canManage = computed(() => session.can('huvela.requests.manage'));
const closeOpen = ref(false);
const exporting = useHuvelaCommand<Record<string, never>, RequestExport>('POST', () => `/api/huvela/ui/governance/requests/${id.value}/export`);

const today = deadlineToday(new Date());
const trackCopy = useStageTrackCopy(() => t('huvela.governance.track.request_title'));
const track = (row: RequestRow) => requestTrack(row, today, (key, values) => (values ? t(key, values) : t(key)));

const entityName = (entityId: string) => (entities.data ?? []).find(entity => entity.id === entityId)?.displayName ?? entityId;

function download(row: RequestRow, gathered: RequestExport['export']) {
  const blob = new Blob([JSON.stringify(gathered, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${row.protocol.replace(/\W+/g, '-')}-export.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function exportFor(row: RequestRow) {
  const done = await exporting.run({}, { expectedVersion: row.version });
  if (!done) {
    toast.add({ title: exporting.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  download(done.request, done.export);
  toast.add({ title: t('huvela.governance.requests.detail.exported'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}

const notFound = computed(() => ({
  icon: 'i-lucide-inbox',
  title: t('huvela.governance.requests.detail.not_found.title'),
  description: t('huvela.governance.requests.detail.not_found.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-request"
    width="medium"
  >
    <HuvelaRegion
      :query="request"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-inbox"
            :title="t('huvela.governance.requests.detail.title', { protocol: data.protocol })"
            :description="data.personName ?? t('huvela.governance.unknown_person')"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`huvela.governance.standings.${data.standing}`)"
              :color="STANDING_COLORS[data.standing]"
              variant="subtle"
            />
            <UBadge
              :label="t(`huvela.governance.request_states.${data.state}`)"
              color="neutral"
              variant="outline"
            />
          </div>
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
              :title="t('huvela.governance.requests.detail.request')"
              :level="2"
            />
            <dl class="grid grid-cols-1 gap-4 @md:grid-cols-2">
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.right') }}
                </dt>
                <dd>{{ t(`huvela.governance.rights.${data.right}`) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.channel') }}
                </dt>
                <dd>{{ t(`huvela.governance.channels.${data.channel}`) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.received_on') }}
                </dt>
                <dd>{{ format.date(data.receivedOn) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.legal_entities') }}
                </dt>
                <dd>{{ data.legalEntityIds.map(entityName).join(', ') }}</dd>
              </div>
              <div class="@md:col-span-2">
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.fields.details') }}
                </dt>
                <dd class="whitespace-pre-line">
                  {{ data.details ?? (data.accessHidden.includes('details') ? t('huvela.governance.hidden') : '—') }}
                </dd>
              </div>
            </dl>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.requests.detail.deadline')"
              :level="2"
            />
            <div
              v-if="data.deadline"
              class="flex flex-col gap-2"
            >
              <DeadlineBadge
                v-if="data.state !== 'closed'"
                :due-on="data.deadline.dueOn"
                :today="today"
              />
              <p
                v-else
                class="font-medium text-highlighted"
              >
                {{ format.date(data.deadline.dueOn) }}
              </p>
              <p class="text-sm text-muted">
                {{ t('huvela.governance.deadline.source', { source: data.deadline.source, entity: entityName(data.deadline.legalEntityId) }) }}
              </p>
              <UAlert
                v-if="data.deadline.awaitingValidation"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                :title="t('huvela.governance.deadline.awaiting_validation')"
                :description="data.deadline.note ?? undefined"
              />
            </div>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.requests.detail.no_deadline') }}
            </p>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.requests.detail.answer')"
              :level="2"
            >
              <template
                v-if="canManage && data.state !== 'closed'"
                #actions
              >
                <UButton
                  :label="t('huvela.governance.requests.detail.export')"
                  icon="i-lucide-download"
                  color="neutral"
                  variant="outline"
                  :loading="exporting.pending"
                  @click="exportFor(data)"
                />
                <UButton
                  :label="t('huvela.governance.requests.detail.close')"
                  icon="i-lucide-check"
                  color="primary"
                  @click="closeOpen = true"
                />
              </template>
            </ImansSectionHeader>
            <div class="flex flex-col gap-2">
              <p class="text-sm text-muted">
                {{ data.exportedAt ? t('huvela.governance.requests.detail.exported_at', { at: format.instant(data.exportedAt) }) : t('huvela.governance.requests.detail.not_exported') }}
              </p>
              <template v-if="data.state === 'closed'">
                <p class="font-medium text-highlighted">
                  {{ data.outcome ? t(`huvela.governance.outcomes.${data.outcome}`) : '' }}
                </p>
                <p class="whitespace-pre-line">
                  {{ data.answer ?? (data.accessHidden.includes('answer') ? t('huvela.governance.hidden') : '—') }}
                </p>
                <p class="text-sm text-muted">
                  {{ t('huvela.governance.requests.detail.closed_by', { at: data.closedAt ? format.instant(data.closedAt) : '', name: data.closedByName ?? '—' }) }}
                </p>
              </template>
            </div>
          </UCard>
          <CloseRequestForm
            v-model:open="closeOpen"
            :request="data"
            @saved="request.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
