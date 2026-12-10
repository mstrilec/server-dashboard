import { z } from 'zod';

export const WorldPhaseSchema = z.enum(['day', 'sunset', 'night', 'sunrise']);
export type WorldPhase = z.infer<typeof WorldPhaseSchema>;

export const WorldWeatherSchema = z.enum(['clear', 'rain', 'thunder']);
export type WorldWeather = z.infer<typeof WorldWeatherSchema>;

export const WorldStateSchema = z.object({
  available: z.boolean(),
  daytime: z.number().nullable(),
  day: z.number().nullable(),
  phase: WorldPhaseSchema.nullable(),
  weather: WorldWeatherSchema.nullable(),
});
export type WorldState = z.infer<typeof WorldStateSchema>;
