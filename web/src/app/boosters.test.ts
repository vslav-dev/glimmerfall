import { describe, expect, it } from 'vitest';
import { added, comboGain, EARN, level, newCharges, spend, stock, winGain, withGain, withoutGain } from '@/app/boosters';
import { Booster, ComboKind } from '@/core/types';

describe('booster charges', () => {
  it('a win charges the star from the moves left and the meteor from its stars', () => {
    const c = withGain(newCharges(), winGain(EARN.star.unit + 5, 3));
    expect(stock(c, Booster.Star)).toBe(1);
    expect(level(c, Booster.Star)).toBeCloseTo(1 + 5 / EARN.star.unit);
    expect(level(c, Booster.Meteor)).toBeCloseTo(0.2);
    expect(level(withGain(c, winGain(0, 2)), Booster.Meteor)).toBeCloseTo(0.25);
    expect(level(withGain(c, winGain(0, 1)), Booster.Meteor)).toBeCloseTo(0.2125);
    expect(level(withGain(c, winGain(0, 0)), Booster.Meteor)).toBeCloseTo(0.2);
  });

  it('stops at the cap', () => {
    const c = withGain(newCharges(), winGain(1000, 3));
    expect(stock(c, Booster.Star)).toBe(EARN.star.max);
    expect(level(c, Booster.Star)).toBe(EARN.star.max);
    // Three-star wins enough for a meteor more than the cap holds.
    const meteor = Array.from({ length: 12 }, () => 3).reduce((m, stars) => withGain(m, winGain(0, stars)), c);
    expect(stock(meteor, Booster.Meteor)).toBe(EARN.meteor.max);
    expect(level(meteor, Booster.Meteor)).toBe(EARN.meteor.max);
  });

  it('spends one at a time and keeps the charge toward the next', () => {
    const c = withGain(newCharges(), winGain(2 * EARN.star.unit + 3, 0));
    expect(spend(c, Booster.Star)).toBe(true);
    expect(stock(c, Booster.Star)).toBe(1);
    expect(level(c, Booster.Star)).toBeCloseTo(1 + 3 / EARN.star.unit);
    expect(spend(c, Booster.Meteor)).toBe(false);
  });

  it('adds a unit per move to the star and per eightieth to the meteor, none past the cap', () => {
    const c = newCharges();
    const won = (moves: number, stars: number) => withGain(c, winGain(moves, stars));
    expect(added(Booster.Star, c, won(10, 1))).toBe(10);
    expect(added(Booster.Meteor, won(10, 0), won(10, 1))).toBe(1);
    expect(added(Booster.Meteor, won(10, 1), won(10, 2))).toBe(3);
    expect(added(Booster.Meteor, won(10, 2), won(10, 3))).toBe(12);
    const full = withGain(c, winGain(1000, 1));
    expect(added(Booster.Star, full, withGain(full, winGain(10, 1)))).toBe(0);
  });

  it('charges the supernova from the prisms the player swaps, most for two, and a sliver per win', () => {
    expect(comboGain(ComboKind.PrismPrism)).toBe(150);
    expect(comboGain(ComboKind.PrismBomb)).toBe(30);
    expect(comboGain(ComboKind.PrismLine)).toBe(20);
    expect(comboGain(ComboKind.PrismPlain)).toBe(7);
    expect(comboGain(ComboKind.BombBomb)).toBe(0);
    expect(comboGain(null)).toBe(0);
    expect(winGain(0, 1).supernova).toBe(2);
    expect(winGain(0, 0).supernova).toBe(0);
  });

  it('keeps one supernova at most, and shows the charge still on its way as not there yet', () => {
    const c = withGain(newCharges(), { [Booster.Supernova]: 7 * comboGain(ComboKind.PrismPrism) });
    expect(stock(c, Booster.Supernova)).toBe(1);
    expect(level(c, Booster.Supernova)).toBe(1);
    expect(added(Booster.Supernova, c, withGain(c, { [Booster.Supernova]: 30 }))).toBe(0);
    const part = withGain(newCharges(), { [Booster.Supernova]: 300 });
    expect(level(withoutGain(part, { [Booster.Supernova]: 150 }), Booster.Supernova)).toBeCloseTo(0.15);
    expect(withoutGain(part, { [Booster.Supernova]: 500 }).supernova).toBe(0);
  });
});
