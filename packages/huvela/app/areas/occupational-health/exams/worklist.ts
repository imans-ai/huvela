import { type ListPage, useHuvelaList, useHuvelaListState } from '../../../kernel/screens';

const views = ['needs', 'exams', 'appointments', 'referrals', 'imports'] as const;
export type ExamView = typeof views[number];
export interface ExamWorklistRow {
  id: string;
  name: string | null;
  purpose: string;
  state: string;
  date: string | null;
  detail?: string;
  procedures?: readonly string[];
  version?: number;
  referred?: boolean;
  occasion?: { relationshipId: string; anchor: string };
}

export function useExamWorklist() {
  const list = useHuvelaListState({ filters: {} });
  const view = ref<ExamView>('needs');
  const query = useHuvelaList<ListPage<ExamWorklistRow>>('/api/huvela/ui/occupational-health/exams', list, () => ({ view: view.value }));
  return { list, query, view, views };
}
