<script setup lang="ts">
/**
 * The "Statutory and quota" tab of the Person Record: per Legal Entity, the Statutory Declaration
 * fields the country requires with the current answer and its history, and the Quota Eligibility
 * determinations with their status today. Listed by the record only for holders of
 * `huvela.protected.read` or `.manage`; a reader whose Grant does not carry `protected` sees the
 * no-access state. A holder of `huvela.protected.manage` records declarations and determinations.
 * The Voluntary Self-identification is never here.
 *
 * Props and events as every Record tab (`OverviewTab.vue`).
 */
import { computed, ref } from 'vue';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import type { PersonRecord } from '../persons';
import DeclarationForm from './DeclarationForm.vue';
import { useProtectedRecord } from './queries';
import QuotaForm from './QuotaForm.vue';
import { type DeclarationFieldView, type EntityDeclarations, type QuotaEligibility, QUOTA_COLORS, currentQuotas } from './types';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const today = new Date().toISOString().slice(0, 10);
const personId = computed(() => props.record.person.id);
const mayManage = computed(() => session.can('huvela.protected.manage') && !props.record.self);
const protectedRecord = useProtectedRecord(personId);

const declarationOpen = ref(false);
const selectedEntity = ref<EntityDeclarations | null>(null);
const selectedField = ref<DeclarationFieldView | null>(null);
const quotaOpen = ref(false);
const selectedQuota = ref<QuotaEligibility | null>(null);

const entities = computed(() => (protectedRecord.data?.declarations ?? []).map(item => ({ id: item.legalEntityId, name: item.legalEntityName })));
const entityName = (legalEntityId: string) => entities.value.find(item => item.id === legalEntityId)?.name ?? '';

function editDeclaration(entity: EntityDeclarations, field: DeclarationFieldView) {
  selectedEntity.value = entity;
  selectedField.value = field;
  declarationOpen.value = true;
}

function editQuota(quota: QuotaEligibility | null) {
  selectedQuota.value = quota;
  quotaOpen.value = true;
}

async function saved() {
  await protectedRecord.refresh();
  emit('changed');
}

const answerText = (field: DeclarationFieldView) => {
  const current = field.current;
  if (!current) return t('huvela.people.identity_protected.declarations.not_declared');
  if (current.answer === 'declined') return t('huvela.people.identity_protected.declarations.answer_declined');
  return t(field.codes.find(item => item.code === current.value)?.labelKey ?? 'huvela.people.identity_protected.declarations.unknown_value');
};

const quotaPeriod = (quota: QuotaEligibility) => (quota.validUntil
  ? t('huvela.people.identity_protected.quota.period', { from: format.date(quota.assessedOn), to: format.date(quota.validUntil) })
  : t('huvela.people.identity_protected.quota.since', { from: format.date(quota.assessedOn) }));
</script>

<template>
  <HuvelaRegion :query="protectedRecord">
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <p class="text-sm text-muted">
          {{ t('huvela.people.identity_protected.tab_notice') }}
        </p>
        <section
          v-for="entity in data.declarations"
          :key="entity.legalEntityId"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.people.identity_protected.declarations.title', { entity: entity.legalEntityName })"
            :description="t('huvela.people.identity_protected.declarations.description')"
          />
          <HuvelaRecordsOnlyNotice
            v-if="entity.recordsOnly || entity.fields.length === 0"
            level="partial"
            :notes="['huvela.people.identity_protected.declarations.no_fields']"
          />
          <ul
            v-if="entity.fields.length > 0"
            class="flex flex-col"
          >
            <li
              v-for="field in entity.fields"
              :key="field.code"
              class="flex flex-wrap items-center justify-between gap-3 border-b border-default py-3 last:border-b-0"
            >
              <div class="flex min-w-0 flex-col gap-1">
                <span class="text-sm text-muted">{{ t(field.labelKey) }}</span>
                <span class="font-medium text-highlighted">{{ answerText(field) }}</span>
                <span
                  v-if="field.current"
                  class="text-sm text-muted"
                >
                  {{ t(`huvela.people.identity_protected.declarations.sources.${field.current.source}`) }} · {{ format.date(field.current.declaredOn) }}<template v-if="field.current.answer === 'declined'"> · {{ field.current.officialCode ? t('huvela.people.identity_protected.declarations.maps_to', { code: field.current.officialCode }) : t('huvela.people.identity_protected.declarations.no_official_code') }}</template>
                </span>
                <details v-if="field.history.length > 0">
                  <summary class="cursor-pointer text-sm text-muted">
                    {{ t('huvela.people.identity_protected.declarations.history', { count: field.history.length }, field.history.length) }}
                  </summary>
                  <ul class="mt-1 flex flex-col gap-1 text-sm text-muted">
                    <li
                      v-for="item in field.history"
                      :key="item.id"
                    >
                      {{ item.answer === 'declined' ? t('huvela.people.identity_protected.declarations.answer_declined') : t(field.codes.find(code => code.code === item.value)?.labelKey ?? 'huvela.people.identity_protected.declarations.unknown_value') }} · {{ format.date(item.declaredOn) }}
                    </li>
                  </ul>
                </details>
              </div>
              <UButton
                v-if="mayManage && field.codes.length > 0"
                :label="field.current ? t('huvela.people.identity_protected.declarations.change') : t('huvela.people.identity_protected.declarations.record')"
                :aria-label="t('huvela.people.identity_protected.declarations.record_named', { field: t(field.labelKey), entity: entity.legalEntityName })"
                color="neutral"
                variant="outline"
                @click="editDeclaration(entity, field)"
              />
            </li>
          </ul>
        </section>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.people.identity_protected.quota.title')"
            :description="t('huvela.people.identity_protected.quota.description')"
          >
            <template
              v-if="mayManage && entities.length > 0"
              #actions
            >
              <UButton
                :label="t('huvela.people.identity_protected.quota.record')"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                @click="editQuota(null)"
              />
            </template>
          </ImansSectionHeader>
          <p
            v-if="currentQuotas(data.quotas).length === 0"
            class="text-muted"
          >
            {{ t('huvela.people.identity_protected.quota.none') }}
          </p>
          <ul
            v-else
            class="flex flex-col"
          >
            <li
              v-for="quota in currentQuotas(data.quotas)"
              :key="quota.id"
              class="flex flex-wrap items-center justify-between gap-3 border-b border-default py-3 last:border-b-0"
            >
              <div class="flex min-w-0 flex-col gap-1">
                <span class="text-sm text-muted">{{ entityName(quota.legalEntityId) }} · {{ t(`huvela.people.identity_protected.quota.kinds.${quota.quota}`) }}</span>
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    v-if="quota.verification === 'unverified'"
                    :label="t('huvela.people.identity_protected.quota.unverified')"
                    color="warning"
                    variant="outline"
                  />
                  <UBadge
                    :label="t(`huvela.people.identity_protected.quota.statuses.${quota.status}`)"
                    :color="QUOTA_COLORS[quota.status]"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="quota.expiring"
                    :label="t('huvela.people.identity_protected.quota.expiring')"
                    color="warning"
                    variant="outline"
                  />
                  <span
                    v-if="quota.basis"
                    class="text-highlighted"
                  >{{ t(`huvela.people.identity_protected.quota.bases.${quota.basis}`) }}</span>
                </div>
                <span class="text-sm text-muted">
                  {{ quotaPeriod(quota) }}<template v-if="quota.assessorName"> · {{ quota.assessorName }}</template>
                </span>
                <span
                  v-if="quota.source"
                  class="text-sm text-muted"
                >{{ t(`huvela.people.identity_protected.quota.sources.${quota.source}`) }}</span>
                <span
                  v-if="quota.evidenceDocumentId"
                  class="text-sm text-muted"
                >{{ t('huvela.people.identity_protected.quota.evidence_held') }}</span>
              </div>
              <UButton
                v-if="mayManage"
                :label="t('huvela.people.identity_protected.quota.update')"
                :aria-label="t('huvela.people.identity_protected.quota.update_named', { entity: entityName(quota.legalEntityId) })"
                color="neutral"
                variant="outline"
                @click="editQuota(quota)"
              />
            </li>
          </ul>
        </section>
      </div>
      <DeclarationForm
        v-model:open="declarationOpen"
        :person-id="personId"
        :entity="selectedEntity"
        :field="selectedField"
        :sources="data.options.sources"
        :today="today"
        @saved="saved"
      />
      <QuotaForm
        v-model:open="quotaOpen"
        :person-id="personId"
        :entities="entities"
        :statuses="data.options.statuses"
        :bases="data.options.bases"
        :current="selectedQuota"
        :legal-entity-id="null"
        :today="today"
        @saved="saved"
      />
    </template>
  </HuvelaRegion>
</template>
