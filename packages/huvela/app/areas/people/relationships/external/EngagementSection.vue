<script setup lang="ts">
/**
 * The Employment tab's section about the parties of one contract (a frame section of the tab):
 * the External Party, an intern's supervisor at the school, and, for a contractor or an external
 * worker, the Contract Coordinator with what that role does not confer, the guardrails that apply
 * to the kind, and the Classification Review panel for those who hold its Permission. Renders
 * nothing for a contract that names no party.
 */
import { computed } from 'vue';
import ClassificationReviewPanel from './ClassificationReviewPanel.vue';
import { useEngagement } from './queries';

const props = defineProps<{ personId: string; relationshipId: string }>();

const { t } = useI18n();
const engagement = useEngagement(() => props.relationshipId);
const data = computed(() => engagement.data ?? null);
const shown = computed(() => data.value !== null && (data.value.nonEmployee || data.value.externalParty !== null || data.value.supervisor !== null));
const none = computed(() => t('huvela.people.relationships_external.engagement.none'));

const rows = computed(() => {
  const value = data.value;
  if (!value) return [];
  return [
    {
      key: 'party',
      label: t('huvela.people.relationships_external.engagement.external_party'),
      value: value.externalParty
        ? `${value.externalParty.name} · ${value.externalParty.roles.map(role => t(`huvela.people.relationships_external.roles.${role}`)).join(', ')}`
        : none.value,
    },
    ...(value.kind === 'intern' ? [{ key: 'supervisor', label: t('huvela.people.relationships_external.engagement.supervisor'), value: value.supervisor?.name ?? none.value }] : []),
    ...(value.nonEmployee ? [{ key: 'coordinator', label: t('huvela.people.relationships_external.engagement.coordinator'), value: value.coordinator?.name ?? none.value }] : []),
    ...(value.nonEmployee ? [{ key: 'service', label: t('huvela.people.relationships_external.engagement.service'), value: value.serviceDescription ?? none.value }] : []),
  ];
});
</script>

<template>
  <section
    v-if="shown && data"
    class="flex flex-col gap-4"
  >
    <ImansSectionHeader
      :title="t('huvela.people.relationships_external.engagement.title')"
      :description="t('huvela.people.relationships_external.engagement.description')"
    />
    <dl class="grid gap-x-6 @3xl:grid-cols-2">
      <div
        v-for="row in rows"
        :key="row.key"
        class="flex flex-col gap-1 border-b border-default py-3"
      >
        <dt class="text-sm text-muted">
          {{ row.label }}
        </dt>
        <dd class="whitespace-pre-line text-highlighted">
          {{ row.value }}
        </dd>
      </div>
    </dl>
    <p
      v-if="data.nonEmployee && data.coordinator"
      class="text-sm text-muted"
    >
      {{ t('huvela.people.relationships_external.engagement.coordinator_help') }}
    </p>
    <div
      v-if="data.nonEmployee"
      class="flex flex-col gap-1 rounded-md border border-default p-4"
      role="note"
    >
      <p class="font-medium text-highlighted">
        {{ t('huvela.people.relationships_external.engagement.guardrails_title') }}
      </p>
      <p class="text-sm text-muted">
        {{ t('huvela.people.relationships_external.engagement.guardrails') }}
      </p>
    </div>
    <ClassificationReviewPanel
      v-if="data.mayReview"
      :relationship-id="props.relationshipId"
      @changed="engagement.refresh()"
    />
  </section>
</template>
