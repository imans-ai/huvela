import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import type { Position } from './domain/policy';

export const punchZonesInput = z.array(z.object({
  name: z.string().trim().min(1).max(120),
  workLocationId: Id.schema,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMeters: z.number().int().positive().max(100_000),
})).max(50);

export type PunchZone = z.infer<typeof punchZonesInput>[number];

/** Geofencing annotates only (Brazil: jornada-e-ponto.md §3.12). Never retain the position here. */
export function evaluateZones(zones: readonly PunchZone[], position: Position): { zone: 'inside' | 'outside'; distanceBand: string } | null {
  if (!zones.length || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)
    || Math.abs(position.latitude) > 90 || Math.abs(position.longitude) > 180) return null;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const distanceToBoundary = Math.min(...zones.map((zone) => {
    const a = Math.sin(radians(position.latitude - zone.latitude) / 2) ** 2
      + Math.cos(radians(position.latitude)) * Math.cos(radians(zone.latitude))
      * Math.sin(radians(position.longitude - zone.longitude) / 2) ** 2;
    return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, a))) - zone.radiusMeters;
  }));
  if (distanceToBoundary <= 0) return { zone: 'inside', distanceBand: 'inside' };
  return { zone: 'outside', distanceBand: distanceToBoundary <= 100 ? 'within_100m' : distanceToBoundary <= 1000 ? 'within_1km' : 'over_1km' };
}
