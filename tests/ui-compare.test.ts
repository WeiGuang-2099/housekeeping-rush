/**
 * 和上一局比（src/ui/compare.ts）的单元测试：
 *
 * 1. partsOf：一班的等效下班时间拆成十项。用一班什么都碰上的（补货、休息、敲门被拒、听到淋浴声、送毛巾、报修、失物、贵宾
 *    超时），每一项手算；做到一半停下、到了门口没进去的另算。
 * 2. compareRuns：差几分钟、差在哪几项（差 0 分钟的不列，差得多的在前，一样多的按 COMPARE_PARTS 的顺序）。
 * 3. 从哪一步起不一样：第几步从 1 数，两边在那一步各做什么；等的分钟数不同也算不同；回应事件记是哪件事、按没按规矩；一步都没变是
 *    null。
 *
 * 随机的走法、加起来正好、换个方向符号相反在 tests/ui-compare.property.test.ts；写成句子在 tests/ui-format.test.ts。
 *
 * 标准档的数值：门位间步行 1 分钟，退房房 30 分钟，续住房 15 分钟，打电话 2 分钟（HAND_PARAMS），补货 5 分钟，敲门被拒 1 分钟，淋浴声 1 分钟，
 * 送毛巾 2 分钟，报修 2 分钟，登记失物 3 分钟，120 起休息 30 分钟，还车 5 分钟，贵宾超时罚 30 分钟，催房给 75 分钟、超时罚 20 分钟，
 * 没做完一间罚 45 分钟。
 */

import { describe, expect, it } from 'vitest';
import type { Minute, World } from '../src/engine';
import { COMPARE_PARTS, compareRuns, partsOf, type ComparePart } from '../src/ui/compare';
import { act } from './helpers/drive';
import { cardAfter, cardOf, waits } from './helpers/race';
import { cutGame, evenGame, leadGame, refusedGame, refusedThenWaitGame } from './helpers/settlement';
import { controlledWorld, departure, HAND_PARAMS, stayover } from './helpers/world';

const STANDARD = HAND_PARAMS.standard;

/** 没写的项是 0。 */
function parts(given: Partial<Record<ComparePart, Minute>>): Record<ComparePart, Minute> {
  return { walk: 0, clean: 0, wait: 0, call: 0, restock: 0, break: 0, wasted: 0, events: 0, finish: 0, penalties: 0, ...given };
}

/**
 * 什么都碰上的一班的世界：1201 退房房，做完报修、有失物；1203 续住房，客人 100 出门；1205 续住房，到门口听到淋浴声；1207 退房房，
 * 贵宾时限 90；60 以后头一次经过有房间的门位时被叫住送毛巾。
 */
function busyWorld(): World {
  return controlledWorld(
    {
      1201: departure(),
      1203: stayover({ clue: 'family', availableFrom: 100 }),
      1205: stayover(),
      1207: departure({ vipDeadline: 90 }),
    },
    {
      events: [
        { type: 'maintenance', room: 1201 },
        { type: 'lostProperty', room: 1201, valuable: false },
        { type: 'showerNoise', room: 1205 },
        { type: 'extraTowels', at: 60 },
      ],
    },
  );
}

/** 只有 1201 一间退房房，做完有失物。 */
function lostWorld(): World {
  return controlledWorld({ 1201: departure() }, { events: [{ type: 'lostProperty', room: 1201, valuable: false }] });
}

describe('拆成几项', () => {
  it('什么都碰上的一班，每一项手算；加起来正好是等效下班时间', () => {
    const world = busyWorld();
    const card = cardAfter(
      world,
      act.call(), // 0 到 2
      act.service(1201), // 走 1，3 到 33 打扫，报修到 35
      act.respond('register'), // 35 到 38
      act.service(1203), // 走 1，39 敲门被拒，40
      act.service(1205), // 走 1，41 听到淋浴声，42
      act.restock(), // 走 3，45 到 50
      ...waits(50, 60),
      act.service(1207), // 60 出发，61 到门位 1 被叫住，63 接着走 3 分钟，66 到 96 打扫，超过 90
      act.service(1205), // 走 1，97 到 112
      ...waits(112, 119),
      act.service(1203), // 走 1，120 到 135
      act.break(), // 走 2，137 到 167
      act.finish(), // 167 到 172
    );
    expect(card.score).toMatchObject({ finishMinute: 172, equivalentFinish: 202 });
    expect(partsOf(card)).toEqual(
      parts({
        walk: 1 + 1 + 1 + 3 + 4 + 1 + 1 + 2,
        clean: 30 + 30 + 15 + 15,
        wait: 10 + 7,
        call: 2,
        restock: 5,
        break: 30,
        wasted: 1 + 1,
        events: 2 + 3 + 2,
        finish: 5,
        penalties: 30,
      }),
    );
    expect(COMPARE_PARTS.reduce((sum, part) => sum + partsOf(card)[part], 0)).toBe(202);
  });

  it('做到 17:00 停下的也算打扫；没做完的罚时算罚时', () => {
    // cutGame：打电话 2 分；走 1 分钟去 1201 做 9 分钟，走 1 分钟回来；17:00 停下，还车拖到 516；两间没做完。
    const { world, state } = cutGame();
    expect(partsOf(cardOf(world, state))).toEqual(
      parts({ walk: 2, clean: 9, wait: 118 + 350, call: 2, break: 30, finish: 5, penalties: 90 }),
    );
  });

  it('催房超时的罚时也算罚时', () => {
    // 休息完（150）前台催 1203，时限 225；等到 225 才去，227 到 257 打扫，走 2 分钟，264 还完车。
    const world = controlledWorld(
      { 1201: departure(), 1203: departure() },
      { events: [{ type: 'rushRequest', room: 1203, at: 150 }] },
    );
    const late = [act.call(), act.service(1201), ...waits(33, 119), act.break(), ...waits(150, 225), act.service(1203), act.finish()];
    const card = cardAfter(world, ...late);
    expect(card.score).toMatchObject({ finishMinute: 264, equivalentFinish: 284 });
    expect(partsOf(card)).toEqual(
      parts({ walk: 1 + 1 + 2 + 2, clean: 30 + 30, wait: 86 + 75, call: 2, break: 30, finish: 5, penalties: 20 }),
    );
  });

  it('十项正好是 COMPARE_PARTS，不重不漏', () => {
    const { world, state } = leadGame();
    expect(Object.keys(partsOf(cardOf(world, state))).sort()).toEqual([...COMPARE_PARTS].sort());
    expect(new Set(COMPARE_PARTS).size).toBe(COMPARE_PARTS.length);
  });
});

describe('差几分钟、差在哪', () => {
  it('同一个世界两种走法：先做贵宾房的早 161 分钟；差得多的在前，差 0 分钟的（休息、还车、步行）不列', () => {
    const { world, state } = leadGame();
    const mine = cardOf(world, state);
    const theirs = cardOf(world, evenGame().state);
    const { diff, parts: listed } = compareRuns(mine, theirs, STANDARD);
    // leadGame 155 还完车；照新手做的 286 还完车，贵宾超时罚 30，合 316。
    expect(diff).toBe(155 - 316);
    const [a, b] = [partsOf(mine), partsOf(theirs)];
    const expected = COMPARE_PARTS.map((part) => ({ part, minutes: a[part] - b[part] }))
      .filter(({ minutes }) => minutes !== 0)
      .sort((x, y) => Math.abs(y.minutes) - Math.abs(x.minutes));
    expect(listed).toEqual(expected);
    expect(listed.map(({ part }) => part)).toContain('penalties');
    expect(listed.find(({ part }) => part === 'penalties')).toEqual({ part: 'penalties', minutes: -30 });
    for (const same of ['break', 'finish', 'walk', 'clean'] as const) expect(listed.map(({ part }) => part)).not.toContain(same);
    expect(listed.reduce((sum, { minutes }) => sum + minutes, 0)).toBe(diff);
  });

  it('只多等 5 分钟：差 5 分钟，只有等待一项；换个方向是负 5', () => {
    const { world, state } = refusedGame();
    const mine = cardOf(world, state);
    const longer = cardOf(world, refusedThenWaitGame().state);
    expect(compareRuns(longer, mine, STANDARD)).toMatchObject({ diff: 5, parts: [{ part: 'wait', minutes: 5 }] });
    expect(compareRuns(mine, longer, STANDARD)).toMatchObject({ diff: -5, parts: [{ part: 'wait', minutes: -5 }] });
  });

  it('差的分钟数一样多时按 COMPARE_PARTS 的顺序', () => {
    const world = controlledWorld({ 1201: stayover() });
    // 两边都是 155 还完车：一边打了一通电话（2 分钟），另一边少等这 2 分钟。电话多 2，等待少 2，等待排在电话前面。
    const called = cardAfter(world, act.call(), act.service(1201), ...waits(18, 119), act.break(), act.finish());
    const waited = cardAfter(world, act.service(1201), ...waits(16, 119), act.break(), act.finish());
    expect(compareRuns(called, waited, STANDARD)).toMatchObject({
      diff: 0,
      parts: [
        { part: 'wait', minutes: -2 },
        { part: 'call', minutes: 2 },
      ],
    });
  });
});

describe('从哪一步起不一样', () => {
  const world = controlledWorld({ 1201: stayover(), 1203: stayover() });
  const ending = [act.break(), act.finish()];

  it('第一个不同的动作：第几步从 1 数，那一刻两边的钟点相同，两边各做什么都写', () => {
    // 两边都先打电话（0 到 2），再去 1201（3 到 18）；第 3 步一边去 1203，一边先等着。
    const now = cardAfter(world, act.call(), act.service(1201), act.service(1203), ...waits(34, 118), ...ending);
    const last = cardAfter(world, act.call(), act.service(1201), act.wait(5), act.service(1203), ...waits(39, 118), ...ending);
    expect(compareRuns(now, last, STANDARD).split).toEqual({
      step: 3,
      at: 18,
      now: { type: 'service', room: 1203 },
      last: { type: 'wait', minutes: 5 },
    });
    expect(compareRuns(last, now, STANDARD).split).toEqual({
      step: 3,
      at: 18,
      now: { type: 'wait', minutes: 5 },
      last: { type: 'service', room: 1203 },
    });
  });

  it('第一步就不一样是第 1 步，08:30', () => {
    const now = cardAfter(world, act.service(1201), act.service(1203), ...waits(32, 118), ...ending);
    const last = cardAfter(world, act.service(1203), act.service(1201), ...waits(33, 119), ...ending);
    expect(compareRuns(now, last, STANDARD).split).toEqual({
      step: 1,
      at: 0,
      now: { type: 'service', room: 1201 },
      last: { type: 'service', room: 1203 },
    });
  });

  it('等的分钟数不同也算不同', () => {
    const now = cardAfter(world, act.wait(3), act.wait(2), act.service(1201), act.service(1203), ...waits(37, 118), ...ending);
    const last = cardAfter(world, act.wait(5), act.service(1201), act.service(1203), ...waits(37, 118), ...ending);
    const { diff, parts: listed, split } = compareRuns(now, last, STANDARD);
    expect(split).toEqual({ step: 1, at: 0, now: { type: 'wait', minutes: 3 }, last: { type: 'wait', minutes: 5 } });
    // 走的路不同，用的时间一样：差 0 分钟，一项都不差。
    expect({ diff, listed }).toEqual({ diff: 0, listed: [] });
  });

  it('一步都没变是 null，差 0 分钟，一项都不列', () => {
    const run = cardAfter(world, act.service(1201), act.service(1203), ...waits(32, 118), ...ending);
    const again = cardAfter(world, act.service(1201), act.service(1203), ...waits(32, 118), ...ending);
    expect(compareRuns(run, again, STANDARD)).toEqual({ diff: 0, parts: [], split: null });
  });

  it('回应事件：记是哪件事、按没按规矩；登记失物的 3 分钟算意外', () => {
    const lost = lostWorld();
    const worked = [act.call(), act.service(1201)];
    // 1201 在 3 到 33；不管失物的接着等，登记的 36 起等，都在 119 走回去休息。
    const ignored = cardAfter(lost, ...worked, act.respond('ignore'), ...waits(33, 119), ...ending);
    const registered = cardAfter(lost, ...worked, act.respond('register'), ...waits(36, 119), ...ending);
    expect(compareRuns(ignored, registered, STANDARD)).toEqual({
      diff: 0,
      parts: [
        { part: 'wait', minutes: 3 },
        { part: 'events', minutes: -3 },
      ],
      split: {
        step: 3,
        at: 33,
        now: { type: 'respond', event: 'lostProperty:1201', proper: false },
        last: { type: 'respond', event: 'lostProperty:1201', proper: true },
      },
    });
  });

  it('回应过不止一次时，说的是岔开的那一次', () => {
    // 1201、1203 两间退房房都有失物，1203 的是贵重物品（登记 5 分钟）。两边都登记了 1201 的，1203 的一边登记一边不管。
    const both = controlledWorld(
      { 1201: departure(), 1203: departure() },
      {
        events: [
          { type: 'lostProperty', room: 1201, valuable: false },
          { type: 'lostProperty', room: 1203, valuable: true },
        ],
      },
    );
    // 打电话 2 分，1201 在 3 到 33，登记到 36，走 1 分钟，1203 在 37 到 67。
    const worked = [act.call(), act.service(1201), act.respond('register'), act.service(1203)];
    const registered = cardAfter(both, ...worked, act.respond('register'), ...waits(72, 118), ...ending);
    const ignored = cardAfter(both, ...worked, act.respond('ignore'), ...waits(67, 118), ...ending);
    expect(partsOf(registered).events - partsOf(ignored).events).toBe(5);
    expect(compareRuns(ignored, registered, STANDARD).split).toEqual({
      step: 5,
      at: 67,
      now: { type: 'respond', event: 'lostProperty:1203', proper: false },
      last: { type: 'respond', event: 'lostProperty:1203', proper: true },
    });
  });
});
