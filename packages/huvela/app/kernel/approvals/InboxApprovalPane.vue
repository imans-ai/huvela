<script setup lang="ts">
/**
 * An approval step in the Inbox's reading pane: the case view itself, with the route as a stage
 * track and the decision form docked under the current stage (`CaseView`). Deciding goes through
 * the case's own decide command; `acted` tells the Inbox to move on and read its list again.
 */
import type { InboxItem } from '../inbox';
import { HuvelaRegion } from '../screens';
import CaseView from './CaseView.vue';
import { useCaseTrail } from './queries';

const props = defineProps<{ item: InboxItem }>();
const emit = defineEmits<{ acted: [] }>();

const { t } = useI18n();
const trail = useCaseTrail(() => (props.item.kind === 'approval' ? props.item.approval.caseId : props.item.sourceId));
</script>

<template>
  <HuvelaRegion
    :query="trail"
    :not-found="{ icon: 'i-lucide-file-question', title: t('huvela.approvals.panel.not_found.title'), description: t('huvela.approvals.panel.not_found.description') }"
  >
    <template #default="{ data }">
      <CaseView
        :trail="data"
        @changed="emit('acted')"
      />
    </template>
  </HuvelaRegion>
</template>
