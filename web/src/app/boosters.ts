import { Booster, ComboKind } from '@/core/types';

/**
 * How each booster is earned, in its own units of charge: the charge one booster takes, and how many can be kept.
 * The star charges from the moves left at each win, the meteor from the stars of each win, the supernova from the
 * player's prisms as they go off, a thousandth for each tenth of a percent. Charge past the cap is lost.
 * The twin wins with ~6 moves to spare (plans/09, balance): a star every ~7 wins.
 */
export const EARN: Record<Booster, { unit: number; max: number }> = {
  [Booster.Star]: { unit: 40, max: 3 },
  [Booster.Meteor]: { unit: 80, max: 1 },
  [Booster.Supernova]: { unit: 1000, max: 1 },
};

/**
 * Supernova charge per prism the player swapped, by its partner (plans/24). Two prisms are the rare feat, but they
 * come of a way of playing (keeping prisms), so alone they would leave most players without one: the plain prism,
 * which every player makes as often, keeps it moving for all. Over the replayed history: one every ~72 wins for the
 * player who combos most, every ~130 for the one who combos least, with the win's own sliver.
 */
const PRISM_GAIN: Partial<Record<ComboKind, number>> = {
  [ComboKind.PrismPrism]: 150,
  [ComboKind.PrismBomb]: 30,
  [ComboKind.PrismLine]: 20,
  [ComboKind.PrismPlain]: 7,
};
/** every win adds a sliver to the supernova, so its fill moves a little each level */
const SUPERNOVA_WIN_GAIN = 2;

/** Supernova charge a combo the player swapped earns: only a prism's do. */
export function comboGain(kind: ComboKind | null): number {
  return kind ? (PRISM_GAIN[kind] ?? 0) : 0;
}

/**
 * Meteor charge per win by its stars: a fifth for three, a twentieth for two, an eightieth for one. It once came only
 * from three stars, a third each, and went long stretches without moving. Over the last 150 wins in telemetry
 * (14% with three stars, 39% with two, 47% with one) two and three stars earned 4.75% a win, a meteor every ~21 wins.
 * One star, the bare win, adds a sliver (0.6% a win on average) so the meteor always moves: one every ~19 wins.
 */
const METEOR_GAIN = [0, 1, 4, 16];

/** Charge saved up per booster. */
export type Charges = Record<Booster, number>;

export function newCharges(): Charges {
  return { [Booster.Star]: 0, [Booster.Meteor]: 0, [Booster.Supernova]: 0 };
}

/** Boosters ready to use. */
export function stock(charges: Charges, b: Booster): number {
  return Math.floor(charges[b] / EARN[b].unit);
}

/** Way to the next booster, 0…1; 1 once the stock is full. */
export function progress(charges: Charges, b: Booster): number {
  const { unit, max } = EARN[b];
  return charges[b] >= unit * max ? 1 : (charges[b] % unit) / unit;
}

/** What a win earns: the moves left over feed the star, its stars the meteor, and the supernova takes a sliver. */
export function winGain(movesLeft: number, stars: number): Charges {
  return { [Booster.Star]: movesLeft, [Booster.Meteor]: METEOR_GAIN[stars] ?? 0, [Booster.Supernova]: stars > 0 ? SUPERNOVA_WIN_GAIN : 0 };
}

/** The charges with a gain added, each up to its cap. */
export function withGain(charges: Charges, gain: Partial<Charges>): Charges {
  const capped = (b: Booster): number => Math.min(EARN[b].unit * EARN[b].max, charges[b] + (gain[b] ?? 0));
  return { [Booster.Star]: capped(Booster.Star), [Booster.Meteor]: capped(Booster.Meteor), [Booster.Supernova]: capped(Booster.Supernova) };
}

/** The charges less what is still on its way to the bar: what the bar shows meanwhile. */
export function withoutGain(charges: Charges, gain: Partial<Charges>): Charges {
  const less = (b: Booster): number => Math.max(0, charges[b] - (gain[b] ?? 0));
  return { [Booster.Star]: less(Booster.Star), [Booster.Meteor]: less(Booster.Meteor), [Booster.Supernova]: less(Booster.Supernova) };
}

/** Units of booster `b` one charge adds to another: none for charge lost past the cap. */
export function added(b: Booster, before: Charges, after: Charges): number {
  return after[b] - before[b];
}

/** Takes one booster from the stock; false when there is none. */
export function spend(charges: Charges, b: Booster): boolean {
  if (stock(charges, b) < 1) return false;
  charges[b] -= EARN[b].unit;
  return true;
}
