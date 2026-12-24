<script setup lang="ts">
/**
 * The run's inputs: each source's readiness and revision, the people of the current set with their
 * Input Lines (quantities, dated segments, the contractual rate they refer to, amounts only where
 * Huvela valued a line and the viewer may see them), and, on an open run, refresh and entries.
 * People outside the viewer's access are counted, never shown.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useInputLineDescription } from '../runs/input-line';
import { PAYROLL_API, useInputSet } from '../runs/queries';
import { type RunDetail, elementName } from '../runs/types';
import EntryForm from './EntryForm.vue';

const props = defineProps<{ run: RunDetail }>();
const emit = defineEmits<{ changed: [] }>();
const { t, locale } = useI18n();
const describe = useInputLineDescription();
const session = useImansSession();
const set = useInputSet(() => props.run.id);
const entryOpen = ref(false);
const refresh = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `${PAYROLL_API}/runs/${props.run.id}/refresh`);
const canPrepare = computed(() => session.can('huvela.payroll.prepare') && props.run.state === 'open');

async function onRefresh() {
  if (await refresh.run({})) {
    await set.refresh();
    emit('changed');
  }
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.inputs.title')"
      :description="t('huvela.payroll.inputs.description')"
    >
      <template #actions>
        <div
          v-if="canPrepare"
          class="flex flex-wrap gap-2"
        >
          <UButton
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="outline"
            :loading="refresh.pending"
            :label="t('huvela.payroll.inputs.refresh')"
            @click="onRefresh"
          />
          <UButton
            icon="i-lucide-plus"
            :label="t('huvela.payroll.entries.add')"
            @click="entryOpen = true"
          />
        </div>
      </template>
    </ImansSectionHeader>
    <p
      v-if="refresh.message"
      class="text-sm text-error"
    >
      {{ refresh.message }}
    </p>
    <ul
      v-if="run.set"
      class="flex flex-wrap gap-2"
    >
      <li
        v-for="source in run.set.sources"
        :key="source.id"
      >
        <UBadge
          variant="subtle"
          :color="source.readiness === 'ready' ? 'success' : source.readiness === 'not_ready' ? 'warning' : 'neutral'"
          :label="`${t(source.labelKey)} · ${t(`huvela.payroll.inputs.readiness.${source.readiness}`)}`"
        />
      </li>
    </ul>
    <HuvelaRegion
      :query="set"
      :empty="{ icon: 'i-lucide-inbox', title: t('huvela.payroll.inputs.empty_title'), description: t('huvela.payroll.inputs.empty_description') }"
    >
      <template #default="{ data }">
        <p
          v-if="data.outsideAccess > 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.payroll.inputs.outside_access', data.outsideAccess) }}
        </p>
        <p
          v-if="data.hidden.length > 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.payroll.inputs.amounts_hidden') }}
        </p>
        <ul class="flex flex-col gap-3">
          <li
            v-for="person in data.people"
            :key="person.relationshipId"
          >
            <UCard>
              <div class="flex flex-col gap-2">
                <NuxtLink
                  :to="`/huvela/payroll/runs/${run.id}/people/${person.relationshipId}`"
                  class="font-medium text-highlighted hover:underline"
                >
                  {{ person.personName }}
                </NuxtLink>
                <ul class="flex flex-col gap-1">
                  <li
                    v-for="line in person.lines"
                    :key="line.id"
                    class="flex flex-col text-sm @3xl:flex-row @3xl:gap-2"
                  >
                    <span class="font-medium">{{ elementName(line, locale, t) }}</span>
                    <span class="text-muted">{{ describe(line) }}</span>
                    <UBadge
                      v-if="line.entryId"
                      variant="subtle"
                      color="neutral"
                      :label="t('huvela.payroll.inputs.entry')"
                    />
                  </li>
                </ul>
              </div>
            </UCard>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <EntryForm
      v-model:open="entryOpen"
      :run-id="run.id"
      :people="set.data?.people ?? []"
      @added="set.refresh(); emit('changed')"
    />
  </section>
</template>
