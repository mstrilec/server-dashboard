import { z } from 'zod';

const nonNegative = z.number().min(0);

export const PackPlayerStatsSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  hours: nonNegative,
  deaths: nonNegative,
  mobKills: nonNegative,
  blocksMined: nonNegative,
  itemsCrafted: nonNegative,
  walkedKm: nonNegative,
  flownKm: nonNegative,
  swumKm: nonNegative,
  ridKm: nonNegative,
  jumps: nonNegative,
  damageDealt: nonNegative,
  damageTaken: nonNegative,
  trades: nonNegative,
  advancements: nonNegative,
  /** mtime of the stats file (epoch ms). */
  lastSeen: z.number().nullable(),
});
export type PackPlayerStats = z.infer<typeof PackPlayerStatsSchema>;

export const PackAwardKindSchema = z.enum([
  'deaths',
  'miner',
  'explorer',
  'slayer',
  'trader',
  'achiever',
]);
export type PackAwardKind = z.infer<typeof PackAwardKindSchema>;

export const PackAwardSchema = z.object({
  kind: PackAwardKindSchema,
  winner: z.object({ uuid: z.string(), name: z.string() }).nullable(),
  value: nonNegative,
});
export type PackAward = z.infer<typeof PackAwardSchema>;

export const PackLoaderSchema = z.object({
  name: z.enum(['NeoForge', 'Forge', 'Fabric']),
  version: z.string(),
});
export type PackLoader = z.infer<typeof PackLoaderSchema>;

export const PackSummarySchema = z.object({
  id: z.string(),
  current: z.boolean(),
  period: z.object({ start: z.number(), end: z.number().nullable() }).nullable(),
  loader: PackLoaderSchema.nullable(),
  mods: nonNegative,
  worldBytes: nonNegative.nullable(),
  players: nonNegative,
  totalHours: nonNegative,
});
export type PackSummary = z.infer<typeof PackSummarySchema>;

export const PackDetailSchema = z.object({
  summary: PackSummarySchema,
  /** Sorted by hours, descending. */
  players: z.array(PackPlayerStatsSchema),
  awards: z.array(PackAwardSchema).length(6),
});
export type PackDetail = z.infer<typeof PackDetailSchema>;

export const PacksListSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    current: z.string().nullable(),
    packs: z.array(PackSummarySchema),
  }),
  z.object({ status: z.literal('scanning') }),
  z.object({ status: z.literal('not_configured') }),
]);
export type PacksList = z.infer<typeof PacksListSchema>;

export const HallOfFameEntrySchema = z.object({
  name: z.string(),
  uuids: z.array(z.string()),
  /** Hours per pack id. */
  hours: z.record(z.string(), nonNegative),
  total: nonNegative,
});
export type HallOfFameEntry = z.infer<typeof HallOfFameEntrySchema>;

export const PacksAllSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    packs: z.array(PackSummarySchema),
    hallOfFame: z.array(HallOfFameEntrySchema),
    awards: z.array(PackAwardSchema).length(6),
    totals: z.object({ packs: nonNegative, players: nonNegative, hours: nonNegative }),
  }),
  z.object({ status: z.literal('scanning') }),
  z.object({ status: z.literal('not_configured') }),
]);
export type PacksAll = z.infer<typeof PacksAllSchema>;
