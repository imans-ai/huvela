<script setup lang="ts">
/**
 * The documents the company asks of the signed-in person, each with its state (missing, waiting for
 * review, expiring, in order, kept elsewhere), for "My record" and "My documents" on a phone. The
 * Documents themselves and the upload are on "My documents" (the `documents` kernel's page).
 */
import { HuvelaRegion } from '../../../../kernel/screens';
import RequirementList from './RequirementList.vue';
import { usePersonRequirements } from './queries';

const { t } = useI18n();
const KEY = 'huvela.people.requirements_documents';
const requirements = usePersonRequirements(null);
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t(`${KEY}.tab.title`)"
      :description="t(`${KEY}.tab.description_self`)"
    />
    <HuvelaRegion
      :query="requirements"
      :empty="{ icon: 'i-lucide-file-check', title: t(`${KEY}.tab.empty.title`), description: t(`${KEY}.tab.empty.description`) }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-3">
          <RequirementList
            v-for="relationship in data.relationships"
            :key="relationship.relationshipId"
            :statuses="relationship.statuses"
            :may-review="false"
          />
          <UButton
            to="/huvela/me/documents"
            :label="t(`${KEY}.mine.open`)"
            icon="i-lucide-folder-open"
            color="neutral"
            variant="outline"
            class="self-start"
          />
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
