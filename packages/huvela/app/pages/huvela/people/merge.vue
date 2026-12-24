<script setup lang="ts">
/**
 * The merge review (`/huvela/people/merge?survivor=&absorbed=`), reached from a Person's possible
 * duplicates. It answers "are these the same human, and what happens if I join them": the two
 * records side by side with only what is needed to compare (names, Person Code, birth date, which
 * identification schemes match without their values, whether each signs in, the relationships),
 * what the merge moves and why it would be refused. "Swap" chooses which record survives. The merge
 * itself opens a slideover with the reason; there is no undo.
 *
 * Phone: the two records stack, survivor first; the actions stay in the page header.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useStructureChoices } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';
import { type MergeRelationship, type MergeResult, type MergeSide, MergeForm, matchColor, useMergePreview } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.people', to: '/huvela/people' }, { labelKey: 'huvela.people.identity_lifecycle.merge.breadcrumb' }],
  permission: 'huvela.people.merge',
});

const { t } = useI18n();
const toast = useToast();
const route = useRoute();
const format = useTimeFormat();
const choices = useStructureChoices();

const param = (value: unknown) => String(Array.isArray(value) ? value[0] ?? '' : value ?? '');
const pair = computed(() => ({ survivor: param(route.query.survivor), absorbed: param(route.query.absorbed) }));
const preview = useMergePreview(pair);
const open = ref(false);

function swap() {
  void navigateTo({ query: { ...route.query, survivor: pair.value.absorbed, absorbed: pair.value.survivor } }, { replace: true });
}

const entityName = (id: string) => choices.data?.legalEntities.find(entity => entity.id === id)?.name ?? t('huvela.people.identity_lifecycle.merge.unknown_entity');
function relationshipText(relationship: MergeRelationship): string {
  const kind = relationship.kind ? t(`huvela.people.relationships_core.kinds.${relationship.kind}`) : null;
  const period = relationship.start
    ? (relationship.end ? t('huvela.people.identity_lifecycle.merge.period_ended', { start: format.date(relationship.start), end: format.date(relationship.end) }) : t('huvela.people.identity_lifecycle.merge.period_open', { start: format.date(relationship.start) }))
    : null;
  return [kind, period].filter(Boolean).join(' · ');
}

const sides = computed<{ key: 'survivor' | 'absorbed'; side: MergeSide }[]>(() => (preview.data
  ? [{ key: 'survivor', side: preview.data.survivor }, { key: 'absorbed', side: preview.data.absorbed }]
  : []));
const blocked = computed(() => (preview.data?.refusals.length ?? 1) > 0);
const refusalText = (rule: string, schemes?: readonly string[]) => t(`huvela.people.identity_lifecycle.merge.refusals.${rule}`, { schemes: (schemes ?? []).join(', ') });

async function merged(result: MergeResult) {
  toast.add({ title: t('huvela.people.identity_lifecycle.merge.done'), color: 'success' });
  await navigateTo(`/huvela/people/${result.survivorId}`);
}
</script>

<template>
  <ImansPage
    id="huvela-people-merge"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-merge"
        :title="t('huvela.people.identity_lifecycle.merge.title')"
        :description="t('huvela.people.identity_lifecycle.merge.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.people.identity_lifecycle.merge.swap')"
            icon="i-lucide-arrow-left-right"
            color="neutral"
            variant="outline"
            :disabled="!preview.data"
            @click="swap"
          />
          <UButton
            :label="t('huvela.people.identity_lifecycle.merge.open_form')"
            icon="i-lucide-merge"
            :disabled="blocked"
            @click="open = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion :query="preview">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UAlert
            v-if="data.refusals.length > 0"
            color="error"
            variant="subtle"
            icon="i-lucide-ban"
            :title="t('huvela.people.identity_lifecycle.merge.refused')"
          >
            <template #description>
              <ul class="flex list-disc flex-col gap-1 ps-4">
                <li
                  v-for="refusal in data.refusals"
                  :key="refusal.rule"
                >
                  {{ refusalText(refusal.rule, refusal.schemes) }}
                </li>
              </ul>
            </template>
          </UAlert>
          <div class="grid gap-6 @3xl:grid-cols-2">
            <UCard
              v-for="item in sides"
              :key="item.key"
            >
              <div class="flex flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <ULink
                    :to="`/huvela/people/${item.side.personId}`"
                    class="font-heading text-lg font-medium text-highlighted"
                  >
                    {{ item.side.displayName }}
                  </ULink>
                  <UBadge
                    :label="t(`huvela.people.identity_lifecycle.merge.roles.${item.key}`)"
                    :color="item.key === 'survivor' ? 'success' : 'neutral'"
                    variant="subtle"
                  />
                </div>
                <dl class="flex flex-col">
                  <div class="flex flex-col gap-1 border-b border-default py-2">
                    <dt class="text-sm text-muted">
                      {{ t('huvela.people.identity_lifecycle.merge.person_code') }}
                    </dt>
                    <dd class="text-highlighted tabular-nums">
                      {{ item.side.personCode ?? t('huvela.people.identity_lifecycle.merge.none') }}
                    </dd>
                  </div>
                  <div
                    v-if="'birthDate' in item.side"
                    class="flex flex-col gap-1 border-b border-default py-2"
                  >
                    <dt class="text-sm text-muted">
                      {{ t('huvela.people.identity_lifecycle.merge.birth_date') }}
                    </dt>
                    <dd class="text-highlighted">
                      {{ item.side.birthDate ? format.date(item.side.birthDate) : t('huvela.people.identity_lifecycle.merge.none') }}
                    </dd>
                  </div>
                  <div class="flex flex-col gap-1 border-b border-default py-2">
                    <dt class="text-sm text-muted">
                      {{ t('huvela.people.identity_lifecycle.merge.signs_in') }}
                    </dt>
                    <dd class="text-highlighted">
                      {{ item.side.linked ? t('huvela.people.identity_lifecycle.merge.yes') : t('huvela.people.identity_lifecycle.merge.no') }}
                    </dd>
                  </div>
                </dl>
                <div class="flex flex-col gap-2">
                  <h3 class="text-sm font-medium text-highlighted">
                    {{ t('huvela.people.identity_lifecycle.merge.identifiers') }}
                  </h3>
                  <p
                    v-if="item.side.schemes.length === 0"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.people.identity_lifecycle.merge.no_identifiers') }}
                  </p>
                  <ul
                    v-else
                    class="flex flex-col"
                  >
                    <li
                      v-for="scheme in item.side.schemes"
                      :key="`${scheme.scheme}:${scheme.issuingCountry}`"
                      class="flex flex-wrap items-center justify-between gap-2 py-1"
                    >
                      <span class="text-default">{{ scheme.labelKey ? t(scheme.labelKey) : scheme.scheme }} · {{ scheme.issuingCountry }}</span>
                      <UBadge
                        :label="t(`huvela.people.identity_lifecycle.merge.match.${scheme.match}`)"
                        :color="matchColor(scheme.match)"
                        variant="subtle"
                      />
                    </li>
                  </ul>
                </div>
                <div class="flex flex-col gap-2">
                  <h3 class="text-sm font-medium text-highlighted">
                    {{ t('huvela.people.identity_lifecycle.merge.relationships') }}
                  </h3>
                  <p
                    v-if="item.side.relationships.length === 0"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.people.identity_lifecycle.merge.no_relationships') }}
                  </p>
                  <ul
                    v-else
                    class="flex flex-col"
                  >
                    <li
                      v-for="relationship in item.side.relationships"
                      :key="relationship.id"
                      class="flex flex-col py-1"
                    >
                      <span class="text-default">{{ entityName(relationship.legalEntityId) }}</span>
                      <span class="text-sm text-muted">{{ relationshipText(relationship) }}</span>
                    </li>
                  </ul>
                </div>
              </div>
            </UCard>
          </div>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.people.identity_lifecycle.merge.moves_title')"
              :description="t('huvela.people.identity_lifecycle.merge.moves_description', { name: data.absorbed.displayName })"
            />
            <ul class="flex list-disc flex-col gap-1 ps-4 text-default">
              <li>{{ t('huvela.people.identity_lifecycle.merge.moves_relationships', { count: data.moves.relationships }, data.moves.relationships) }}</li>
              <li>{{ t('huvela.people.identity_lifecycle.merge.moves_identifiers', { count: data.moves.identifiers }, data.moves.identifiers) }}</li>
              <li>{{ t('huvela.people.identity_lifecycle.merge.moves_references') }}</li>
              <li>{{ t('huvela.people.identity_lifecycle.merge.moves_kept') }}</li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <MergeForm
      v-if="preview.data"
      v-model:open="open"
      :preview="preview.data"
      @merged="merged"
    />
  </ImansPage>
</template>
