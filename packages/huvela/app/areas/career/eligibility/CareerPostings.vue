<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string }>();
const { t } = useI18n();
const route = useRoute();
interface Posting { versionId: string; title: string; description: string; eligibility: { status: 'eligible' | 'not_eligible'; reason?: string; exceptionPath?: string; exceptionState?: string | null } }
const query = useHuvelaQuery<Posting[]>('/api/huvela/ui/recruiting/internal-postings', { isEmpty: rows => !rows.length });
const command = useHuvelaCommand<{ relationshipId: string; postingId: string; reason: string }, unknown>('POST', '/api/huvela/ui/career/exception');
const selected = ref(typeof route.query.posting === 'string' ? route.query.posting : null);
const reason = ref('');
async function request(postingId: string) {
  const relationship = typeof route.query.relationship === 'string' && route.query.posting === postingId ? route.query.relationship : props.relationshipId;
  if (await command.run({ postingId, reason: reason.value, relationshipId: relationship })) {
    reason.value = '';
    selected.value = null;
    await query.refresh();
  }
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-door-open', title: t('huvela.career_eligibility.empty') }"
  >
    <template #default="{ data }">
      <UCard
        v-for="posting in data"
        :key="posting.versionId"
        class="mb-4"
      >
        <h3>{{ posting.title }}</h3>
        <p>{{ posting.description }}</p>
        <p v-if="posting.eligibility.reason">
          {{ t(posting.eligibility.reason) }}
        </p>
        <p v-if="posting.eligibility.exceptionState">
          {{ t(`huvela.career_eligibility.state.${posting.eligibility.exceptionState}`) }}
        </p>
        <template v-else-if="posting.eligibility.status === 'not_eligible'">
          <UButton
            v-if="selected !== posting.versionId"
            class="min-h-16"
            :label="t('huvela.career_eligibility.exception')"
            @click="selected = posting.versionId; reason = ''"
          />
          <UForm
            v-else
            :state="{ reason }"
            class="space-y-3"
            @submit="request(posting.versionId)"
          >
            <UFormField :label="t('huvela.career_eligibility.explain')">
              <UTextarea
                v-model="reason"
                class="w-full"
                required
              />
            </UFormField>
            <ImansFormError
              v-if="command.message"
              :message="command.message"
            />
            <UButton
              class="min-h-16"
              type="submit"
              :loading="command.pending"
              :label="t('huvela.career_eligibility.exception')"
            />
          </UForm>
        </template>
      </UCard>
    </template>
  </HuvelaRegion>
</template>
