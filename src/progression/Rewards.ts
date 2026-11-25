import type { Race } from "../race/Race.js";

/** Race rewards in credits (design document, section 22). */
export const REWARDS = {
  complete: 100,
  place: [150, 100, 50, 0],
  takedown: 25,
  /** Elimination: per car knocked out before you. */
  outlasted: 15,
  /** Street Race: extra per police unit you take out (on top of the takedown). */
  police: 20,
  /** Street Race: beating ???. */
  boss: 250,
  fastestLap: 20,
  /** Team races: your team won (replaces the place bonus). */
  teamWin: 150,
  noDisablement: 30,
};

export interface RewardLine {
  label: string;
  credits: number;
}

export interface RaceReward {
  lines: RewardLine[];
  total: number;
}

/**
 * Work out the player's reward for a finished race. Called once, when the player
 * crosses the line; the race keeps a flag so it can never be paid twice.
 */
export function computeReward(race: Race): RaceReward {
  const p = race.player;
  const lines: RewardLine[] = [];
  if (!p.finished) return { lines, total: 0 };
  lines.push({ label: race.mode === "timeTrial" ? "Time trial completed" : race.mode === "battle" ? "Battle completed" : race.mode === "takeover" ? "Takeover completed" : race.mode === "street" ? "Street Race completed" : "Race completed", credits: REWARDS.complete });
  // Placing bonuses need someone to beat. In a team race the team result is what counts.
  if (race.teamResult) {
    if (race.teamResult.winner === p.team) lines.push({ label: "Your team won", credits: REWARDS.teamWin });
  } else {
    const placeBonus = race.racers.length > 1 ? (REWARDS.place[p.place - 1] ?? 0) : 0;
    if (placeBonus) lines.push({ label: ["First", "Second", "Third"][p.place - 1] + " place", credits: placeBonus });
  }
  if (race.combat.enabled) {
    const td = p.combat.takedowns;
    if (td) lines.push({ label: `${td} takedown${td > 1 ? "s" : ""}`, credits: td * REWARDS.takedown });
    if (p.combat.timesDisabled === 0) lines.push({ label: "Never disabled", credits: REWARDS.noDisablement });
    if (race.mode === "street") {
      const cops = race.policeTakedowns.get(p) ?? 0;
      if (cops) lines.push({ label: `${cops} police unit${cops > 1 ? "s" : ""} taken out`, credits: cops * REWARDS.police });
      if (race.bossResult?.byPlayer) lines.push({ label: race.bossResult.how === "finish" ? "Beat ??? to the line" : "Took out ???", credits: REWARDS.boss });
    }
    if (race.mode === "takeover" && p.points) lines.push({ label: `${p.points} car${p.points > 1 ? "s" : ""} disabled in the supertruck`, credits: p.points * REWARDS.takedown });
    if (race.mode === "elimination") {
      const out = race.eliminations.filter((e) => e.vehicle !== p && e.place > p.place).length;
      if (out) lines.push({ label: `Outlasted ${out} car${out > 1 ? "s" : ""}`, credits: out * REWARDS.outlasted });
    }
  }
  // Fastest lap is judged at the moment the player finishes. Not awarded in Battle (no lap race) or solo.
  if (race.mode !== "battle" && race.mode !== "takeover" && race.fastestLap && race.fastestLap.vehicle === p && race.racers.length > 1) lines.push({ label: "Fastest lap", credits: REWARDS.fastestLap });
  return { lines, total: lines.reduce((a, l) => a + l.credits, 0) };
}
