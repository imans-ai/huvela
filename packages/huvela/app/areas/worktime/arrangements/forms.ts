/**
 * The form states of the schedules page and their conversion to the routes' inputs. Pure.
 */
import { z } from 'zod';
import type { CrewView, ScheduleContent, ScheduleKind, ScheduleView, Segment, ShiftTemplateContent, ShiftTemplateView, WallTime } from './types';
import { wallSpan } from './types';

export interface SegmentRow {
  kind: 'work' | 'break' | 'standby';
  from: string;
  fromNextDay: boolean;
  to: string;
  toNextDay: boolean;
  paid: boolean;
  recording: 'punched' | 'pre_assigned';
  location: 'remote' | 'on_premises';
}

export interface TemplateState {
  code: string;
  name: string;
  holidayTreatment: ShiftTemplateContent['holidayTreatment'];
  leadMinutes: number;
  lagMinutes: number;
  segments: SegmentRow[];
}

export const templateSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  leadMinutes: z.number().int().min(0).max(360),
  lagMinutes: z.number().int().min(0).max(360),
});

const wall = (time: string, next: boolean): WallTime => ({ day: next ? 1 : 0, time: time.length === 5 ? `${time}:00` : time });

export function templateState(view: ShiftTemplateView | null): TemplateState {
  const content = view?.content;
  return {
    code: view?.code ?? '',
    name: view?.name ?? '',
    holidayTreatment: content?.holidayTreatment ?? 'off',
    leadMinutes: Math.round((content?.punchWindow.leadSeconds ?? 7200) / 60),
    lagMinutes: Math.round((content?.punchWindow.lagSeconds ?? 7200) / 60),
    segments: (content?.segments ?? [
      { kind: 'work', from: { day: 0, time: '08:00:00' }, to: { day: 0, time: '12:00:00' } },
      { kind: 'break', from: { day: 0, time: '12:00:00' }, to: { day: 0, time: '13:00:00' }, durationSeconds: 3600, paid: false, recording: 'punched' },
      { kind: 'work', from: { day: 0, time: '13:00:00' }, to: { day: 0, time: '17:00:00' } },
    ] as Segment[]).filter(segment => segment.from !== null).map(segment => ({
      kind: segment.kind,
      from: segment.from!.time.slice(0, 5),
      fromNextDay: segment.from!.day === 1,
      to: segment.to!.time.slice(0, 5),
      toNextDay: segment.to!.day === 1,
      paid: segment.kind === 'break' ? segment.paid : true,
      recording: segment.kind === 'break' ? segment.recording : 'punched',
      location: segment.kind === 'standby' ? segment.location : 'remote',
    })),
  };
}

export function templateInput(state: TemplateState): { code: string; name: string; content: ShiftTemplateContent } {
  const segments: Segment[] = state.segments.map((row) => {
    const from = wall(row.from, row.fromNextDay);
    const to = wall(row.to, row.toNextDay);
    if (row.kind === 'break') return { kind: 'break', from, to, durationSeconds: Math.max(1, wallSpan(from, to)), paid: row.paid, recording: row.recording };
    if (row.kind === 'standby') return { kind: 'standby', from, to, location: row.location };
    return { kind: 'work', from, to };
  });
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    content: {
      segments,
      attribution: 'start_date',
      punchWindow: { leadSeconds: state.leadMinutes * 60, lagSeconds: state.lagMinutes * 60 },
      holidayTreatment: state.holidayTreatment,
    },
  };
}

export interface ScheduleState {
  code: string;
  name: string;
  kind: ScheduleKind;
  /** Template ids, `''` for a rest day. */
  cycle: string[];
  /** Hours per weekday, Monday first. */
  targets: number[];
  coreFrom: string;
  coreTo: string;
  active: boolean;
}

export const scheduleSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
});

export function scheduleState(view: ScheduleView | null): ScheduleState {
  const content = view?.content;
  return {
    code: view?.code ?? '',
    name: view?.name ?? '',
    kind: view?.kind ?? 'pattern',
    cycle: view?.cycle.length ? view.cycle.map(day => day.templateId ?? '') : ['', '', '', '', '', '', ''],
    targets: content?.kind === 'flexible' ? content.targets.map(seconds => Math.round(seconds / 36) / 100) : [8, 8, 8, 8, 8, 0, 0],
    coreFrom: content?.kind === 'flexible' ? content.coreWindow?.from.slice(0, 5) ?? '' : '',
    coreTo: content?.kind === 'flexible' ? content.coreWindow?.to.slice(0, 5) ?? '' : '',
    active: view?.active ?? true,
  };
}

export function scheduleInput(state: ScheduleState): { code: string; name: string; content: ScheduleContent; active: boolean } {
  let content: ScheduleContent;
  if (state.kind === 'pattern') content = { kind: 'pattern', cycle: state.cycle.map(entry => entry || null) };
  else if (state.kind === 'flexible') {
    content = {
      kind: 'flexible',
      targets: state.targets.map(hours => Math.round(Number(hours) * 3600)),
      coreWindow: state.coreFrom && state.coreTo ? { from: `${state.coreFrom}:00`, to: `${state.coreTo}:00` } : null,
    };
  }
  else content = { kind: state.kind };
  return { code: state.code.trim(), name: state.name.trim(), content, active: state.active };
}

export interface CrewState {
  establishmentId: string;
  code: string;
  name: string;
  anchorDate: string;
  activeFrom: string;
  rosterVisible: boolean;
}

export const crewSchema = z.object({
  establishmentId: z.string().min(1),
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  activeFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export function crewState(view: CrewView | null, today: string): CrewState {
  return {
    establishmentId: view?.establishmentId ?? '',
    code: view?.code ?? '',
    name: view?.name ?? '',
    anchorDate: view?.anchorDate ?? today,
    activeFrom: view?.activeFrom ?? today,
    rosterVisible: view?.rosterVisible ?? true,
  };
}

/** A key for one opened create form: a repeated submit creates one record. */
export const newIdempotencyKey = (): string => `worktime:${globalThis.crypto.randomUUID()}`;
