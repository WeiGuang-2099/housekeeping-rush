/**
 * 考勤卡（src/ui/card.ts，docs/DESIGN.md 的"成败"第二节）的单元测试：五局三胜，卡什么时候算过、算没过，下一张换多紧。
 *
 * 1. 一格（punchOf）：今天要赶的车、章、下班时间，照 bus.ts 的 busResult 抄；判负的没有下班时间。
 * 2. 几比几（cardScore）：赶上的数一边，违规、判负和没赶上的都数另一边。
 * 3. 过没过（cardVerdict）：赶上够三班就过，漏掉三班就没过，都不必打满五格；差一班的都还没打完，两边都查。五和三从
 *    params.bus.card 读：换成七班四胜、三班三胜照样对。穷举五格以内的每一种打法，和照规矩直接数的一样，打满五格一定有结果。
 * 4. 换松紧（nextPace）：过了紧一档，没过松一档，到头照旧；没打完的还是它自己的。
 * 5. 下一格打在哪张卡上（openCard、addPunch）：没打完的接着打；打完了的留着给结算页看，下一班打卡时才换新的，新的那张松紧跟着
 *    变。不修改传入的卡。连着打的一串在 tests/ui-records.property.test.ts 和另写的模型对照。
 */

import { describe, expect, it } from 'vitest';
import { PARAMS, type BusPace, type Params } from '../src/engine';
import type { BusResult, BusStamp } from '../src/ui/bus';
import {
  addPunch,
  cardScore,
  cardVerdict,
  FIRST_CARD,
  nextPace,
  openCard,
  PACES,
  punchOf,
  type Card,
  type CardVerdict,
  type Punch,
} from '../src/ui/card';
import { deepFreeze } from './helpers/play';

const STANDARD = PARAMS.standard;

/** 参数换成 rounds 班里赶上 need 班就过。 */
function withCard(rounds: number, need: number): Params {
  return { ...STANDARD, bus: { ...STANDARD.bus, card: { rounds, need } } };
}

/** 盖着 stamp 的一格：要赶 16:10（460）那班车；赶上的早 5 分钟，没赶上的晚 5 分钟，违规的早 20 分钟，判负的没有钟点。 */
function punch(stamp: BusStamp): Punch {
  const finish = { caught: 455, missed: 465, violation: 440, failed: null }[stamp];
  return { line: 460, stamp, finish };
}

/** 一张卡：短码一个字一格，o 赶上，x 没赶上，v 违规，f 判负。 */
function card(marks: string, pace: BusPace = 'normal'): Card {
  const stamps: Readonly<Record<string, BusStamp>> = { o: 'caught', x: 'missed', v: 'violation', f: 'failed' };
  const punches = [...marks].map((mark) => {
    const stamp = stamps[mark];
    if (stamp === undefined) throw new Error(`测试：不认识的短码 ${mark}`);
    return punch(stamp);
  });
  return { pace, punches };
}

describe('第一张卡和松紧', () => {
  it('第一张卡一格没打，松紧是正常；松紧从松到紧四种，和参数里的四种一样', () => {
    expect(FIRST_CARD).toEqual({ pace: 'normal', punches: [] });
    expect(PACES).toEqual(['loose', 'normal', 'tight', 'hard']);
    expect([...PACES].sort()).toEqual(Object.keys(STANDARD.bus.share).sort());
    // 越紧，要赶的那班赶得上的把握越小。
    const shares = PACES.map((pace) => STANDARD.bus.share[pace]);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    expect(new Set(shares).size).toBe(PACES.length);
  });

  it('三档都是五班里赶上三班就过', () => {
    for (const tier of ['standard', 'tight', 'weekend'] as const) expect(PARAMS[tier].bus.card, tier).toEqual({ rounds: 5, need: 3 });
  });
});

describe('一格（punchOf）', () => {
  /** 赶车的结果，别的几项随便填。 */
  const result = (changes: Partial<BusResult>): BusResult => ({
    line: 460,
    stamp: 'caught',
    finish: 440,
    margin: 20,
    busesEarly: 1,
    veteranFinish: 450,
    veteranCaught: true,
    ...changes,
  });

  it('要赶的车、章、下班时间照抄，别的不带', () => {
    expect(punchOf(result({}))).toStrictEqual({ line: 460, stamp: 'caught', finish: 440 });
    expect(punchOf(result({ line: 480, stamp: 'missed', finish: 481, margin: -1, busesEarly: 0 }))).toStrictEqual({
      line: 480,
      stamp: 'missed',
      finish: 481,
    });
    expect(punchOf(result({ stamp: 'violation', finish: 430, margin: 30, busesEarly: 0 }))).toStrictEqual({
      line: 460,
      stamp: 'violation',
      finish: 430,
    });
  });

  it('判负的没有下班时间', () => {
    expect(punchOf(result({ stamp: 'failed', finish: null, margin: null, busesEarly: 0 }))).toStrictEqual({
      line: 460,
      stamp: 'failed',
      finish: null,
    });
  });
});

describe('几比几（cardScore）', () => {
  it('赶上的数一边，没赶上、违规、判负都数另一边', () => {
    expect(cardScore(card(''))).toEqual({ caught: 0, missed: 0 });
    expect(cardScore(card('oo'))).toEqual({ caught: 2, missed: 0 });
    expect(cardScore(card('xvf'))).toEqual({ caught: 0, missed: 3 });
    expect(cardScore(card('oxovf'))).toEqual({ caught: 2, missed: 3 });
  });

  it('违规的早到也不算赶上', () => {
    expect(punch('violation').finish).toBeLessThan(punch('violation').line);
    expect(cardScore(card('v'))).toEqual({ caught: 0, missed: 1 });
  });
});

describe('过没过（cardVerdict）', () => {
  it.each<readonly [string, CardVerdict]>([
    // 一格没打、赶上两班、漏掉两班、二比二：都还没打完。
    ['', 'open'],
    ['oo', 'open'],
    ['xx', 'open'],
    ['oxox', 'open'],
    // 赶上第三班就过，三格、四格、五格都行。
    ['ooo', 'passed'],
    ['oxoo', 'passed'],
    ['xoxoo', 'passed'],
    // 漏掉第三班就没过，违规、判负算漏。
    ['xxx', 'lost'],
    ['xvf', 'lost'],
    ['oxfv', 'lost'],
    ['ooxxx', 'lost'],
    ['xxoov', 'lost'],
  ])('标准档，"%s" 是 %s', (marks, verdict) => {
    expect(cardVerdict(card(marks), STANDARD)).toBe(verdict);
  });

  it('几班、赶上几班从 params 读：七班四胜漏到第四班才没过；三班三胜漏一班就没过', () => {
    const seven = withCard(7, 4);
    expect(['ooo', 'oooo', 'xxx', 'xxxx'].map((marks) => cardVerdict(card(marks), seven))).toEqual(['open', 'passed', 'open', 'lost']);
    const three = withCard(3, 3);
    expect(['oo', 'ooo', 'x', 'oox'].map((marks) => cardVerdict(card(marks), three))).toEqual(['open', 'passed', 'lost', 'lost']);
  });

  it('穷举五格以内的每一种打法：和照规矩数的一样；打满五格一定有结果', () => {
    let boards = [''];
    const seen = { open: 0, passed: 0, lost: 0 };
    for (let length = 0; length <= 5; length += 1) {
      for (const marks of boards) {
        const caught = [...marks].filter((mark) => mark === 'o').length;
        const left = 5 - marks.length;
        // 照规矩：赶上三班就过；剩下的全赶上也凑不满三班，就没过。
        const expected = caught >= 3 ? 'passed' : caught + left < 3 ? 'lost' : 'open';
        expect(cardVerdict(card(marks), STANDARD), marks).toBe(expected);
        seen[expected] += 1;
        if (length === 5) expect(expected, marks).not.toBe('open');
      }
      boards = boards.flatMap((marks) => ['o', 'x', 'v', 'f'].map((mark) => marks + mark));
    }
    expect(seen.open).toBeGreaterThan(0);
    expect(seen.passed).toBeGreaterThan(0);
    expect(seen.lost).toBeGreaterThan(0);
  });
});

describe('换松紧（nextPace）', () => {
  it.each<readonly [BusPace, BusPace, BusPace]>([
    // 这张多紧，过了以后的下一张，没过的下一张；最松、最紧到头了照旧。
    ['loose', 'normal', 'loose'],
    ['normal', 'tight', 'loose'],
    ['tight', 'hard', 'normal'],
    ['hard', 'hard', 'tight'],
  ])('%s：过了换 %s，没过换 %s，没打完还是它自己', (pace, passed, lost) => {
    expect(nextPace(card('ooo', pace), STANDARD)).toBe(passed);
    expect(nextPace(card('xvf', pace), STANDARD)).toBe(lost);
    for (const marks of ['', 'oo', 'xx', 'oxox']) expect(nextPace(card(marks, pace), STANDARD), marks).toBe(pace);
  });

  it('过没过按 params 的几班算', () => {
    expect(nextPace(card('oo'), withCard(3, 2))).toBe('tight');
    expect(nextPace(card('oo'), STANDARD)).toBe('normal');
  });
});

describe('下一格打在哪张卡上（openCard、addPunch）', () => {
  it('没打完的就是它；打完了是一张新的，一格没打，松紧跟着换', () => {
    const open = card('oxox', 'tight');
    expect(openCard(open, STANDARD)).toEqual(open);
    expect(openCard(card('oxoo', 'tight'), STANDARD)).toEqual({ pace: 'hard', punches: [] });
    expect(openCard(card('oxvx', 'tight'), STANDARD)).toEqual({ pace: 'normal', punches: [] });
  });

  it('没打完的接着打：前面几格照原来的，这一格排在最后，松紧不变', () => {
    expect(addPunch(card('ox', 'tight'), punch('missed'), STANDARD)).toEqual(card('oxx', 'tight'));
    expect(addPunch(FIRST_CARD, punch('caught'), STANDARD)).toEqual(card('o'));
  });

  it('第三班赶上、漏掉的那一格还打在这张卡上（留着给结算页看），再下一格才换新的', () => {
    const passed = addPunch(card('oo'), punch('caught'), STANDARD);
    expect(passed).toEqual(card('ooo'));
    expect(addPunch(passed, punch('missed'), STANDARD)).toEqual(card('x', 'tight'));
    const lost = addPunch(card('oxx'), punch('failed'), STANDARD);
    expect(lost).toEqual(card('oxxf'));
    expect(addPunch(lost, punch('caught'), STANDARD)).toEqual(card('o', 'loose'));
  });

  it('打几格就打完从 params 读', () => {
    expect(addPunch(card('oo'), punch('missed'), withCard(3, 2))).toEqual(card('x', 'tight'));
  });

  it('不修改传入的卡（深度冻结的照样能用）', () => {
    for (const marks of ['', 'ox', 'ooo', 'xxx']) {
      const given = deepFreeze(card(marks));
      const before = JSON.stringify(given);
      expect(() => addPunch(given, deepFreeze(punch('caught')), STANDARD)).not.toThrow();
      expect(() => openCard(given, STANDARD)).not.toThrow();
      expect(JSON.stringify(given)).toBe(before);
    }
  });
});
