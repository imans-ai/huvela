<script setup lang="ts">
/**
 * Personnel administration → Collective Agreements → one agreement: its parties, term, scope and
 * related instruments (principal, addenda, predecessor, renewals); its clauses with the version in
 * effect, the draft waiting for approval and every earlier version; and where it applies, by
 * Establishment. An owner adds scope and clauses, drafts and approves versions (an approved version
 * never changes) and asks the pack to propose applicability.
 */
import {
  type AgreementSummary, type ClauseVersionView, type ClauseView, AgreementForm, ClauseForm, ScopeForm, decisionColor, decisionLabelKey, termColor,
  useAgreement, useAgreements, useApplicability, useApproveClauseVersion, useProposeApplicability, valueCopy,
} from '../../../../kernel/rules';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.agreements.nav.agreements', to: '/huvela/administration/agreements' },
    { labelKey: 'huvela.agreements.detail.breadcrumb', dynamic: true },
  ],
  permission: 'huvela.agreements.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const session = useImansSession();
const confirm = useImansConfirm();
const toast = useToast();
const canManage = computed(() => session.can('huvela.agreements.manage'));
const id = computed(() => String(route.params.id));
const agreement = useAgreement(id);
const list = useAgreements();
const applicability = useApplicability(() => ({ agreementId: id.value }));
const approve = useApproveClauseVersion();
const propose = useProposeApplicability();

const clauseOpen = ref(false);
const editingClause = ref<ClauseView | null>(null);
const scopeOpen = ref(false);
const addendumOpen = ref(false);

function openClause(clause: ClauseView | null) {
  editingClause.value = clause;
  clauseOpen.value = true;
}

const term = (row: Pick<AgreementSummary, 'validFrom' | 'validTo'>) => (row.validTo
  ? t('huvela.agreements.list.between', { from: format.date(row.validFrom), until: format.date(row.validTo) })
  : t('huvela.agreements.list.from', { from: format.date(row.validFrom) }));

function versionValue(clause: ClauseView, version: ClauseVersionView): string {
  if (clause.parameter === null) return t('huvela.agreements.clauses.no_parameter');
  if (version.value === null) return t('huvela.agreements.clauses.narrative');
  const copy = valueCopy(version.value, clause.parameter.unit);
  return t(copy.key, copy.params, copy.plural);
}

function effect(version: ClauseVersionView): string {
  if (version.effectFrom === null && version.effectTo === null) return t('huvela.agreements.clauses.effect_term');
  return t('huvela.agreements.clauses.effect_between', {
    from: version.effectFrom ? format.date(version.effectFrom) : t('huvela.agreements.clauses.term_start'),
    until: version.effectTo ? format.date(version.effectTo) : t('huvela.agreements.clauses.term_end'),
  });
}

async function approveDraft(clause: ClauseView, version: number) {
  if (!clause.draft) return;
  const confirmed = await confirm({
    title: t('huvela.agreements.clauses.approve.title', { number: clause.number }),
    description: t('huvela.agreements.clauses.approve.description'),
    confirmLabel: t('huvela.agreements.clauses.approve.confirm'),
  });
  if (!confirmed) return;
  const done = await approve.run({ versionId: clause.draft.id }, { expectedVersion: version });
  if (!done) {
    toast.add({ title: approve.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.agreements.clauses.approve.done', { number: clause.number }), color: 'success', icon: 'i-lucide-check' });
  await Promise.all([agreement.refresh(), applicability.refresh()]);
}

async function proposeAll() {
  const done = await propose.run({ agreementId: id.value });
  if (!done) {
    toast.add({ title: propose.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.agreements.applicability.proposed', { count: done.proposed.length }, done.proposed.length), color: 'success', icon: 'i-lucide-check' });
  await applicability.refresh();
}

const notFound = computed(() => ({
  icon: 'i-lucide-handshake',
  title: t('huvela.agreements.detail.not_found.title'),
  description: t('huvela.agreements.detail.not_found.description'),
  actionLabel: t('huvela.agreements.detail.back'),
  actionTo: '/huvela/administration/agreements',
}));

const applicabilityEmpty = computed(() => ({
  icon: 'i-lucide-list-checks',
  title: t('huvela.agreements.applicability.empty.title'),
  description: t('huvela.agreements.applicability.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-rules-agreement"
    width="wide"
    :title="agreement.data?.title"
  >
    <HuvelaRegion
      :query="agreement"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.agreements.detail.summary')"
              :level="3"
            />
            <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm @3xl:grid-cols-[auto_1fr]">
              <dt class="text-muted">
                {{ t('huvela.agreements.fields.instrument') }}
              </dt>
              <dd>{{ t(data.instrumentLabelKey) }}</dd>
              <dt class="text-muted">
                {{ t('huvela.agreements.list.term') }}
              </dt>
              <dd class="flex flex-wrap items-center gap-2">
                <span>{{ term(data) }}</span>
                <UBadge
                  :label="t(`huvela.agreements.statuses.${data.status}`)"
                  :color="termColor(data.status)"
                  variant="subtle"
                />
              </dd>
              <template v-if="data.registration">
                <dt class="text-muted">
                  {{ t('huvela.agreements.fields.registration') }}
                </dt>
                <dd>{{ data.registration }}</dd>
              </template>
              <template v-if="data.signedOn">
                <dt class="text-muted">
                  {{ t('huvela.agreements.fields.signed_on') }}
                </dt>
                <dd>{{ format.date(data.signedOn) }}</dd>
              </template>
              <template
                v-for="party in data.parties"
                :key="`${party.role}:${party.name}`"
              >
                <dt class="text-muted">
                  {{ t(`huvela.agreements.parties.${party.role}`) }}
                </dt>
                <dd>
                  {{ party.name }}
                  <span
                    v-if="party.taxId"
                    class="block text-muted"
                  >{{ t('huvela.agreements.fields.tax_id') }}: {{ party.taxId }}</span>
                </dd>
              </template>
              <dt class="text-muted">
                {{ t('huvela.agreements.list.scope') }}
              </dt>
              <dd>
                <ul class="flex flex-col gap-1">
                  <li
                    v-for="line in data.scope"
                    :key="line.id"
                  >
                    {{ line.legalEntityName }} · {{ line.establishmentName ?? t('huvela.agreements.form.every_establishment') }}
                    <span
                      v-if="line.category"
                      class="text-muted"
                    >· {{ t('huvela.agreements.fields.category') }}: {{ line.category }}</span>
                  </li>
                </ul>
              </dd>
            </dl>
            <div
              v-if="canManage"
              class="mt-4 flex flex-wrap gap-2"
            >
              <UButton
                v-if="data.principalId === null"
                :label="t('huvela.agreements.scope.add')"
                icon="i-lucide-map-pin-plus"
                color="neutral"
                variant="outline"
                @click="scopeOpen = true"
              />
              <UButton
                v-if="data.principalId === null"
                :label="t('huvela.agreements.detail.new_addendum')"
                icon="i-lucide-file-plus"
                color="neutral"
                variant="outline"
                @click="addendumOpen = true"
              />
            </div>
          </UCard>

          <UCard v-if="data.principal || data.predecessor || data.addenda.length > 0 || data.successors.length > 0">
            <ImansSectionHeader
              :title="t('huvela.agreements.detail.related')"
              :level="3"
            />
            <ul class="flex flex-col gap-2 text-sm">
              <li v-if="data.principal">
                {{ t('huvela.agreements.detail.principal') }}:
                <ULink :to="`/huvela/administration/agreements/${data.principal.id}`">
                  {{ data.principal.title }}
                </ULink>
              </li>
              <li v-if="data.predecessor">
                {{ t('huvela.agreements.detail.predecessor') }}:
                <ULink :to="`/huvela/administration/agreements/${data.predecessor.id}`">
                  {{ data.predecessor.title }}
                </ULink>
                ({{ term(data.predecessor) }})
              </li>
              <li
                v-for="item in data.successors"
                :key="item.id"
              >
                {{ t('huvela.agreements.detail.successor') }}:
                <ULink :to="`/huvela/administration/agreements/${item.id}`">
                  {{ item.title }}
                </ULink>
                ({{ term(item) }})
              </li>
              <li
                v-for="item in data.addenda"
                :key="item.id"
              >
                {{ t('huvela.agreements.detail.addendum') }}:
                <ULink :to="`/huvela/administration/agreements/${item.id}`">
                  {{ item.title }}
                </ULink>
                ({{ term(item) }})
              </li>
            </ul>
          </UCard>

          <UCard>
            <ImansSectionHeader
              :title="t('huvela.agreements.clauses.title_plural')"
              :description="t('huvela.agreements.clauses.description')"
              :level="3"
            >
              <template
                v-if="canManage"
                #actions
              >
                <UButton
                  :label="t('huvela.agreements.clauses.add')"
                  icon="i-lucide-plus"
                  color="primary"
                  @click="openClause(null)"
                />
              </template>
            </ImansSectionHeader>
            <p
              v-if="data.clauses.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.agreements.clauses.empty') }}
            </p>
            <div class="flex flex-col gap-4">
              <div
                v-for="clause in data.clauses"
                :key="clause.id"
                class="flex flex-col gap-2 rounded-md border border-default p-4"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ clause.number }} · {{ clause.title }}</span>
                  <UBadge
                    v-if="clause.parameter"
                    :label="t(clause.parameter.labelKey)"
                    color="neutral"
                    variant="outline"
                  />
                </div>
                <template v-if="clause.current">
                  <div class="flex flex-wrap items-center gap-2 text-sm">
                    <span>{{ versionValue(clause, clause.current) }}</span>
                    <UBadge
                      v-if="clause.parameter && clause.current.value === null"
                      :label="t('huvela.agreements.clauses.forces_review')"
                      color="warning"
                      variant="subtle"
                    />
                    <UBadge
                      v-if="clause.current.retroactive"
                      :label="t('huvela.agreements.clauses.retroactive')"
                      color="info"
                      variant="subtle"
                    />
                    <span class="text-muted">{{ effect(clause.current) }}</span>
                  </div>
                  <p class="whitespace-pre-line text-sm">
                    {{ clause.current.text }}
                  </p>
                </template>
                <p
                  v-else
                  class="text-sm text-muted"
                >
                  {{ t('huvela.agreements.clauses.none_in_effect') }}
                </p>
                <div
                  v-if="clause.draft"
                  class="flex flex-col gap-2 rounded-md bg-elevated p-3 text-sm"
                >
                  <span class="font-medium">{{ t('huvela.agreements.clauses.draft', { revision: clause.draft.revision }) }}: {{ versionValue(clause, clause.draft) }}</span>
                  <span class="text-muted">{{ effect(clause.draft) }}</span>
                  <p class="whitespace-pre-line">
                    {{ clause.draft.text }}
                  </p>
                  <div
                    v-if="canManage"
                    class="flex flex-wrap gap-2"
                  >
                    <UButton
                      :label="t('huvela.agreements.clauses.approve.action')"
                      :aria-label="t('huvela.agreements.clauses.approve.title', { number: clause.number })"
                      icon="i-lucide-badge-check"
                      color="primary"
                      :loading="approve.pending"
                      @click="approveDraft(clause, data.version)"
                    />
                  </div>
                </div>
                <div
                  v-if="canManage"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    :label="clause.draft ? t('huvela.agreements.clauses.edit_draft') : t('huvela.agreements.clauses.new_version')"
                    :aria-label="t('huvela.agreements.clauses.new_version_named', { number: clause.number })"
                    color="neutral"
                    variant="outline"
                    @click="openClause(clause)"
                  />
                </div>
                <UCollapsible v-if="clause.versions.length > 1">
                  <UButton
                    :label="t('huvela.agreements.clauses.history', { count: clause.versions.length }, clause.versions.length)"
                    color="neutral"
                    variant="ghost"
                    trailing-icon="i-lucide-chevron-down"
                  />
                  <template #content>
                    <ul class="flex flex-col gap-2 pt-2 text-sm">
                      <li
                        v-for="version in clause.versions"
                        :key="version.id"
                      >
                        <span class="font-medium">{{ t('huvela.agreements.clauses.revision', { revision: version.revision }) }}</span>
                        · {{ versionValue(clause, version) }}
                        · {{ effect(version) }}
                        · {{ version.approvedAt ? t('huvela.agreements.clauses.approved_at', { at: format.instant(version.approvedAt) }) : t('huvela.agreements.clauses.not_approved') }}
                      </li>
                    </ul>
                  </template>
                </UCollapsible>
              </div>
            </div>
          </UCard>

          <UCard>
            <ImansSectionHeader
              :title="t('huvela.agreements.applicability.title')"
              :description="t('huvela.agreements.applicability.description')"
              :level="3"
            >
              <template #actions>
                <UButton
                  v-if="canManage && data.principalId === null"
                  :label="t('huvela.agreements.applicability.propose')"
                  icon="i-lucide-sparkles"
                  color="neutral"
                  variant="outline"
                  :loading="propose.pending"
                  @click="proposeAll"
                />
                <UButton
                  :label="t('huvela.agreements.applicability.open')"
                  color="neutral"
                  variant="outline"
                  to="/huvela/administration/agreements/applicability"
                />
              </template>
            </ImansSectionHeader>
            <HuvelaRegion
              :query="applicability"
              :empty="applicabilityEmpty"
            >
              <template #default="{ data: overview }">
                <ul class="flex flex-col gap-2 text-sm">
                  <li
                    v-for="establishment in overview.establishments"
                    :key="establishment.id"
                    class="flex flex-wrap items-center gap-2"
                  >
                    <span class="font-medium">{{ establishment.legalEntityName }} · {{ establishment.name }}</span>
                    <UBadge
                      v-for="item in establishment.agreements"
                      :key="item.agreementId"
                      :label="t(decisionLabelKey(item.decision))"
                      :color="decisionColor(item.decision)"
                      variant="subtle"
                    />
                    <span
                      v-if="establishment.relationships.length > 0"
                      class="text-muted"
                    >
                      {{ t('huvela.agreements.applicability.own_decisions', { count: establishment.relationships.length }, establishment.relationships.length) }}
                    </span>
                  </li>
                </ul>
              </template>
            </HuvelaRegion>
          </UCard>

          <ClauseForm
            v-model:open="clauseOpen"
            :agreement="data"
            :clause="editingClause"
            @saved="agreement.refresh()"
          />
          <ScopeForm
            v-model:open="scopeOpen"
            :agreement="data"
            :legal-entities="list.data?.legalEntities ?? []"
            @saved="agreement.refresh()"
          />
          <AgreementForm
            v-model:open="addendumOpen"
            :legal-entities="list.data?.legalEntities ?? []"
            :agreements="[data]"
            @saved="saved => navigateTo(`/huvela/administration/agreements/${saved.id}`)"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
