/**
 * The shipped starting points of a new Review Template: "180" (self and
 * manager; questions, competencies, overall), "90" (manager only; the same sections) and
 * "development" (self and manager; questions and competencies, no overall section, so no rating).
 * Pure: the copy comes in already translated, so the definition is written in the author's locale.
 */
import type { LocalizedText, Relation } from '../reviews/types';
import type { SectionDefinition, TemplateDefinition } from './types';

export const PRESETS = ['annual_180', 'operational_90', 'development', 'leadership_360'] as const;
export type Preset = (typeof PRESETS)[number];

/** The translated copy a preset needs. */
export interface PresetCopy {
  readonly results: string;
  readonly delivery: string;
  readonly quality: string;
  readonly highlights: string;
  readonly competencies: string;
  readonly overall: string;
  /** The labels of the five points, lowest first. */
  readonly points: readonly string[];
}

const RELATIONS_OF: Readonly<Record<Preset, readonly Relation[]>> = {
  annual_180: ['self', 'manager'],
  operational_90: ['manager'],
  development: ['self', 'manager'],
  leadership_360: ['self', 'manager', 'peer', 'report', 'other'],
};

/** The definition of a preset over a Rating Scale (none for the development preset). */
export function presetDefinition(preset: Preset, input: { locale: string; copy: PresetCopy; ratingScaleId: string | null }): TemplateDefinition {
  const text = (value: string): LocalizedText => ({ [input.locale]: value });
  const relations = RELATIONS_OF[preset];
  const answeredBy = Object.fromEntries(relations.map(relation => [relation, relation === 'self' ? 0 : 1]));
  const sections: SectionDefinition[] = [
    {
      id: 'results',
      instrument: 'questions',
      title: text(input.copy.results),
      weight: 2,
      answeredBy,
      items: [
        { id: 'delivery', kind: 'rating', text: text(input.copy.delivery) },
        { id: 'quality', kind: 'rating', text: text(input.copy.quality) },
        { id: 'highlights', kind: 'comment', text: text(input.copy.highlights) },
      ],
    },
    { id: 'competencies', instrument: 'competencies', title: text(input.copy.competencies), weight: 1, answeredBy },
  ];
  const withScale = sections.map(section => (section.instrument === 'questions'
    ? { ...section, computable: true, scale: { points: input.copy.points.map(label => ({ label: text(label) })) } }
    : { ...section, allowNotApplicable: true }));
  const rated = preset !== 'development' && preset !== 'leadership_360';
  return {
    relations: [...relations],
    releaseMode: 'manager_within_window',
    conclusionApproval: false,
    ratingScaleId: rated ? input.ratingScaleId : null,
    sections: rated ? [...withScale, { id: 'overall', instrument: 'overall', title: text(input.copy.overall) }] : withScale,
  };
}
