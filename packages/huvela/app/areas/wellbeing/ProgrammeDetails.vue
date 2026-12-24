<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../kernel/screens';
import { BASE, CATEGORIES, type ManagedProgramme, useWellbeingCommand, useWellbeingList } from './queries';
import ProviderReports from './ProviderReports.vue';

const props = defineProps<{ programme: ManagedProgramme }>();
const emit = defineEmits<{ changed: [] }>();
const { t, n } = useI18n();
const session = useImansSession();
const query = { programmeId: props.programme.id };
const canRoster = props.programme.kind === 'enrolment' && session.can('huvela.wellbeing.roster');
const roster = canRoster ? useWellbeingList<{ id: string; name: string | null; state: string }>('roster', query.programmeId) : null;
const poll = props.programme.kind === 'information' && CATEGORIES.indexOf(props.programme.category) >= 4;
const result = poll ? useHuvelaQuery<{ state: 'pending' | 'insufficient' | 'released'; item?: { decision: string; bands?: { value: string; percent: number }[] } }>(`${BASE}/interest`, { query }) : null;
const start = useWellbeingCommand<typeof query>('open-interest');
const close = useWellbeingCommand<typeof query>('close-interest');
const empty = { icon: 'i-lucide-list', title: t('huvela.wellbeing.empty') };

async function change(command: typeof start) {
  if (await command.run(query)) {
    await result?.refresh();
    emit('changed');
  }
}
</script>

<template>
  <div class="space-y-4">
    <p>{{ programme.description }}</p>
    <template v-if="roster">
      <ImansSectionHeader :title="t('huvela.wellbeing.roster')" />
      <HuvelaRegion
        :query="roster"
        :empty="empty"
      >
        <template #default="{ data }">
          <ul>
            <li
              v-for="entry in data"
              :key="entry.id"
            >
              {{ entry.name ?? '—' }} · {{ t(`huvela.wellbeing.states.${entry.state}`) }}
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </template>
    <template v-if="result">
      <ImansSectionHeader :title="t('huvela.wellbeing.interest')" />
      <ImansFormError
        v-if="start.message || close.message"
        :message="start.message || close.message || ''"
      />
      <UButton
        v-if="programme.interest === 'none'"
        :loading="start.pending"
        @click="change(start)"
      >
        {{ t('huvela.wellbeing.open_interest') }}
      </UButton>
      <UButton
        v-else-if="programme.interest === 'open'"
        :loading="close.pending"
        @click="change(close)"
      >
        {{ t('huvela.wellbeing.close_interest') }}
      </UButton>
      <HuvelaRegion
        :query="result"
        :empty="empty"
      >
        <template #default="{ data }">
          <ul v-if="data.item?.bands?.length">
            <li
              v-for="band in data.item.bands"
              :key="band.value"
            >
              {{ t(`huvela.wellbeing.answers.${band.value}`) }}: {{ n(band.percent / 100, { style: 'percent' }) }}
            </li>
          </ul>
          <p v-else>
            {{ t(`huvela.wellbeing.release.${data.state}`) }}
          </p>
        </template>
      </HuvelaRegion>
    </template>
    <ProviderReports
      v-if="session.can('huvela.wellbeing.reports')"
      :programme-id="programme.id"
    />
  </div>
</template>
