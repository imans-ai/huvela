<script setup lang="ts">
import { ref } from 'vue';
import { AssignDialog, MyLearningList } from '../../../areas/learning';
import { useAccess } from '../../../kernel/access';

definePageMeta({ layout: 'shell', section: 'talent', permission: 'huvela.learning.view',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.delivery.assignments' }] });
const { t } = useI18n();
const access = useAccess();
const open = ref(false);
const list = ref<InstanceType<typeof MyLearningList> | null>(null);
</script>

<template>
  <ImansPage
    id="huvela-learning-assignments"
    width="full"
  >
    <template #actions>
      <UButton
        v-if="access.mayOpen('huvela.learning.manage')"
        :label="t('huvela.learning.delivery.assign')"
        @click="open = true"
      />
    </template>
    <MyLearningList
      ref="list"
      lens="assignments"
    />
    <AssignDialog
      v-if="access.mayOpen('huvela.learning.manage')"
      v-model:open="open"
      @saved="list?.refresh()"
    />
  </ImansPage>
</template>
