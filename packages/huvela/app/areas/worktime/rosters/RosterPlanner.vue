<script setup lang="ts">
/**
 * The body of the planning pages (`/huvela/time/rosters` and the manager's `/huvela/team/time/planning`):
 * the rosters the viewer plans beside the open one (`?roster=`), and a new roster. Which rows a
 * viewer plans is decided on the server (a manager's current reports, a Grant's population).
 */
import { computed, ref, watch } from 'vue';
import { shiftDate } from './grid';
import RosterEditor from './RosterEditor.vue';
import RosterForm from './RosterForm.vue';
import RosterList from './RosterList.vue';
import { useRosters } from './queries';

const props = defineProps<{ today: string }>();

const { t } = useI18n();
const KEY = 'huvela.worktime.rosters';
const route = useRoute();
const router = useRouter();
const creating = ref(false);
const summaries = useRosters();

const selected = computed(() => (typeof route.query.roster === 'string' && route.query.roster ? route.query.roster : null));

function select(id: string) {
  void router.replace({ query: { ...route.query, roster: id } });
}

// The newest roster opens when none is chosen.
watch(() => summaries.data, (data) => {
  const first = data?.[0];
  if (!selected.value && first) select(first.id);
}, { immediate: true });

async function onCreated(id: string) {
  await summaries.refresh();
  select(id);
}

const nextMonday = computed(() => {
  const weekday = new Date(`${props.today}T00:00:00Z`).getUTCDay();
  return shiftDate(props.today, ((8 - weekday) % 7) || 7);
});
</script>

<template>
  <div class="@container flex flex-col gap-6">
    <div class="flex justify-end">
      <UButton
        icon="i-lucide-plus"
        @click="creating = true"
      >
        {{ t(`${KEY}.form.create_title`) }}
      </UButton>
    </div>
    <div class="grid gap-6 @5xl:grid-cols-4">
      <div class="@5xl:col-span-1">
        <RosterList
          :selected="selected"
          @select="select"
        />
      </div>
      <div class="@5xl:col-span-3">
        <RosterEditor
          v-if="selected"
          :key="selected"
          :roster-id="selected"
        />
      </div>
    </div>
    <RosterForm
      v-model:open="creating"
      :from="nextMonday"
      :to="shiftDate(nextMonday, 27)"
      @created="onCreated"
    />
  </div>
</template>
