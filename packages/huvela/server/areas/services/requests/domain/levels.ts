import { Instant, LocalDate, type TimeZone } from '../../../../kernel/time';

export interface Pause {
  readonly from: Instant;
  readonly until: Instant | null;
}

export interface Targets {
  readonly firstResponseDays?: number | null;
  readonly resolutionDays?: number | null;
}

interface DeskDays {
  readonly zone: TimeZone;
  readonly businessDay: (date: LocalDate) => boolean | Promise<boolean>;
}

export function afterDay(date: LocalDate, zone: TimeZone): Instant {
  return Instant.startOfDay(LocalDate.addDays(date, 1), zone);
}

/** Charge a business day at its local end. The start date itself is never charged. */
export async function targetDates(input: Targets & DeskDays & {
  readonly start: Instant;
  readonly pauses: readonly Pause[];
  /** Days ending before each transfer are charged on the departing Desk's calendar. */
  readonly transfers?: readonly (DeskDays & { readonly at: Instant })[];
}): Promise<{ firstResponse: LocalDate | null; resolution: LocalDate | null }> {
  async function due(days: number | null | undefined, pauses: readonly Pause[]): Promise<LocalDate | null> {
    if (days == null) return null;
    let start = input.start;
    let lastChargedBoundary: Instant | null = null;
    const segments = [...(input.transfers ?? []).filter(segment => segment.at > input.start), { ...input, at: null }];
    for (const { zone, businessDay, at } of segments) {
      const dateOf = (instant: Instant) => Instant.inZone(instant, zone).date;
      const firstDate = dateOf(start);
      let date = firstDate === dateOf(input.start) ? LocalDate.addDays(firstDate, 1) : firstDate;
      let pauseIndex = 0;
      while (days > 0) {
        const boundary = afterDay(date, zone);
        if (at && boundary > at) break;
        let pause = pauses[pauseIndex];
        while (pause?.until && pause.until < boundary) pause = pauses[++pauseIndex];
        if (pause && pause.from < boundary) {
          if (pause.until === null) return null;
          date = dateOf(pause.until);
          pauseIndex++;
          continue;
        }
        if ((lastChargedBoundary === null || boundary > lastChargedBoundary) && await businessDay(date)) {
          lastChargedBoundary = boundary;
          if (--days === 0) return date;
        }
        date = LocalDate.addDays(date, 1);
      }
      if (at) start = at;
    }
    return null;
  }
  return { firstResponse: await due(input.firstResponseDays, []), resolution: await due(input.resolutionDays, input.pauses) };
}
