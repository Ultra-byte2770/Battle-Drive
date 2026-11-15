/**
 * Unit conventions for the whole game.
 *
 * World distances are metres. Simulation time is seconds.
 * Displayed speeds are "game km/h". ONE conversion is used everywhere
 * (cars, projectiles, AI prediction, weapon ranges stay in metres):
 *
 *     1 game km/h  =  1/6 m/s        (170 km/h -> 28.3 m/s)
 *
 * Acceleration / braking stats are "game km/h per second" and use the
 * same factor, so a stat of 42 means +7 m/s every second at low speed.
 */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export const KMH_TO_MS = 1 / 6;
export const kmhToMs = (kmh: number): number => kmh * KMH_TO_MS;
export const msToKmh = (ms: number): number => ms / KMH_TO_MS;
