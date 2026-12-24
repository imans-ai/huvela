import type { Ref } from 'vue';
import { useHuvelaQuery } from '../../kernel/screens';

interface Report { relationshipId: string; name: string }
interface TeamCareer {
  reports: Report[];
  selected: (Report & {
    managerPersonId: string;
    shared: { aspiration?: string; interests?: { id: string; target: { kind: string; ref: string } }[]; mobility?: { relocation: string; openToOpportunities: boolean | 'unknown' } } | null;
  }) | null;
}

export function useTeamCareer(relationshipId: Ref<string | undefined>) {
  return useHuvelaQuery<TeamCareer>('/api/huvela/ui/career/team', {
    query: () => ({ relationshipId: relationshipId.value }),
    isEmpty: data => !data.reports.length,
  });
}
