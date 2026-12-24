/**
 * Ports declared by operation group `mentoring` of the `learning` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface MentoringSeries {
  open(ctx: CommandContext, input: { pairId: Id; kind: 'mentor'; mentor: Id; mentee: Id; on: LocalDate }): Promise<Id>;
  end(ctx: CommandContext, input: { seriesId: Id; on: LocalDate }): Promise<void>;
  meetingCount?(ctx: OperationContext, input: { seriesId: Id }): Promise<number>;
}

let series: MentoringSeries | undefined;
export function registerMentoringSeries(adapter: MentoringSeries): () => void {
  const prior = series;
  series = adapter;
  return () => {
    if (series === adapter) series = prior;
  };
}

export const mentoringSeries = () => series;
