/**
 * 走法写成短字串（src/ui/moves.ts），和照着它在同一个世界里重走一遍（src/ui/settlement.ts 的 lastRunOf）："上一局的你"。
 *
 * 1. 写法：每种动作一项，中间一个空格，回应事件也是一项。房号、分钟数、选项编号原样写。
 * 2. 读：写出来的读得回来；有一项认不出就整段不要，给 null，不抛错。
 * 3. 照着重走：成绩单和 score 直接算的一样，日志逐条相同；认不出、走不通、没走到下班、判负的都给 null，不抛错。违规的有成绩。
 * 4. 性质（三档和 ODD_PARAMS，带生成规则掷的事件）：随机合法序列做到结束，写出来、读回去、照着重走，终态逐字段相同；写出来的
 *    字串少掉末尾任意几个字，都给 null；拿到别的世界里去走，不抛错；随便一段字，读出来的要么是 null，要么再写一遍一字不差。
 *
 * 标准档的数值：门位间步行 1 分钟，退房房 30 分钟，续住房 15 分钟，10:30（120）起能休息，休息 30 分钟，还车 5 分钟。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { apply, initial, PARAMS, score, type Action, type LogEntry, type Params, type State, type World } from '../src/engine';
import { readMoves, writeMoves } from '../src/ui/moves';
import { lastRunOf } from '../src/ui/settlement';
import { act, play, waitUntil } from './helpers/drive';
import { generateWithEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, lastOf, picksArb, playShift, RUNS, seedArb, TIERS, TIMEOUT } from './helpers/play';
import { waits } from './helpers/race';
import { controlledWorld, departure, stayover } from './helpers/world';

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 只为了写走法拼的日志：writeMoves 只读 action，别的照抄一条真的。 */
function logOf(actions: readonly Action[]): LogEntry[] {
  const world = controlledWorld({});
  const [entry] = play(world, initial(world), act.call()).log;
  if (entry === undefined) throw new Error('没有日志');
  return actions.map((action) => ({ ...entry, action }));
}

/** 重走一遍的终态；走不通时 apply 抛错。 */
function walkAgain(world: World, actions: readonly Action[]): State {
  return actions.reduce((state, action) => apply(world, state, action), initial(world));
}

describe('写法和读法', () => {
  const EVERY: readonly (readonly [Action, string])[] = [
    [act.call(), 'c'],
    [act.service(1203), 's1203'],
    [act.wait(5), 'w5'],
    [act.wait(12), 'w12'],
    [act.restock(), 'r'],
    [act.break(), 'b'],
    [act.respond('register'), 'oregister'],
    [act.finish(), 'f'],
  ];

  it('每种动作一项，中间一个空格，按先后', () => {
    expect(writeMoves(logOf(EVERY.map(([action]) => action)))).toBe('c s1203 w5 w12 r b oregister f');
    for (const [action, text] of EVERY) expect(writeMoves(logOf([action])), text).toBe(text);
  });

  it('写出来的读得回来，逐个相同', () => {
    const actions = EVERY.map(([action]) => action);
    expect(readMoves('c s1203 w5 w12 r b oregister f')).toStrictEqual(actions);
    for (const [action, text] of EVERY) expect(readMoves(text), text).toStrictEqual([action]);
  });

  it.each([
    ['空的', ''],
    ['只有空格', ' '],
    ['前面多一个空格', ' c'],
    ['后面多一个空格', 'c '],
    ['中间两个空格', 'c  b'],
    ['换行', 'c\nb'],
    ['没有房号', 's'],
    ['房号是 0', 's0'],
    ['房号带前导零', 's0123'],
    ['负的房号', 's-1203'],
    ['小数', 's1203.5'],
    ['科学记数', 'w1e1'],
    ['十六进制', 's0x4b3'],
    ['大得离谱的房号', 's1234567'],
    ['没有分钟数', 'w'],
    ['等 0 分钟', 'w0'],
    ['数字后面还有字', 'w5m'],
    ['大写', 'S1203'],
    ['补货后面还有字', 'r1'],
    ['打电话后面还有字', 'call'],
    ['休息后面还有字', 'b30'],
    ['收工后面还有字', 'finish'],
    ['没有选项', 'o'],
    ['认不出的字母', 'x'],
    ['中文', '收工'],
    ['存成了 JSON', '["c","f"]'],
  ])('认不出就整段不要：%s', (_name, text) => {
    expect(readMoves(text)).toBeNull();
    // 前后都是认得的，也整段不要。
    if (text !== '') expect(readMoves(`c ${text} f`)).toBeNull();
  });
});

/** 1201 退房房，开工前已退，做完有失物（不贵重，登记 3 分钟）。 */
function lostWorld(): World {
  return controlledWorld({ 1201: departure() }, { events: [{ type: 'lostProperty', room: 1201, valuable: false }] });
}

/** 1201 续住房；30 分以后头一次做完房间时，有人在门口自称客人。 */
function impostorWorld(): World {
  return controlledWorld({ 1201: stayover() }, { events: [{ type: 'impostor', at: 30 }] });
}

describe('照着上一局重走', () => {
  it('成绩单和直接计分的一样，日志逐条相同；世界深度冻结也不碍事', () => {
    const world = deepFreeze(controlledWorld({ 1201: stayover(), 1203: departure() }));
    // 打电话 2 分，1201 在 3 到 18，1203 走 1 分钟在 19 到 49；等到 118，走 2 分钟回去 120 到 150 休息，155 还完车。
    const state = play(world, initial(world), act.call(), act.service(1201), act.service(1203), ...waits(49, 118), act.break(), act.finish());
    const card = lastRunOf(world, writeMoves(state.log));
    if (card === null) throw new Error('应当有成绩单');
    expect(state.minute).toBe(155);
    expect(card.score).toStrictEqual(score(world, state));
    expect(card.log).toStrictEqual(state.log);
    expect(card.forced).toBe(false);
    expect(card.penaltyRooms).toEqual({ vipLate: [], rushLate: [], unfinished: [] });
  });

  it('违规的有成绩，记着违规；和按规矩回应的走法不混', () => {
    const world = lostWorld();
    // 打电话 2 分，1201 在 3 到 33，回应失物；不管它是 0 分钟，登记是 3 分钟。
    const worked = play(world, initial(world), act.call(), act.service(1201));
    const ignored = play(world, waitUntil(world, play(world, worked, act.respond('ignore')), 119), act.break(), act.finish());
    const registered = play(world, waitUntil(world, play(world, worked, act.respond('register')), 119), act.break(), act.finish());
    expect(writeMoves(ignored.log)).toContain(' oignore ');
    const card = lastRunOf(world, writeMoves(ignored.log));
    expect(card?.score).toMatchObject({ violation: true, equivalentFinish: 155 });
    expect(lastRunOf(world, writeMoves(registered.log))?.score).toMatchObject({ violation: false, equivalentFinish: 155 });
  });

  it('判负的没有成绩可比：null', () => {
    const world = impostorWorld();
    // 20 出发，21 到 36 做完 1201，门口有人自称客人，帮他开门。
    const state = play(world, waitUntil(world, initial(world), 20), act.service(1201), act.respond('open'));
    expect(state).toMatchObject({ ended: 'failed', minute: 36 });
    expect(lastRunOf(world, writeMoves(state.log))).toBeNull();
  });

  it('走不通、没走到下班、认不出的：null，不抛错', () => {
    const world = controlledWorld({ 1201: stayover() });
    const state = play(world, waitUntil(world, play(world, initial(world), act.service(1201)), 119), act.break(), act.finish());
    const text = writeMoves(state.log);
    expect(lastRunOf(world, text)).not.toBeNull();
    const broken: readonly (readonly [string, string])[] = [
      ['没有这间房', text.replace('s1201', 's999')],
      ['请勿打扰房进不去', text.replace('s1201', 's1202')],
      ['等得比上限久', text.replace('w5', 'w6')],
      ['没休息就收工', text.replace(' b', '')],
      ['没有要回应的事件', text.replace(' b', ' oregister b')],
      ['班次结束以后还有动作', `${text} f`],
      ['没有收工', text.slice(0, -2)],
      ['只有开头', 's1201'],
      ['空的', ''],
      ['认不出', `${text}?`],
    ];
    for (const [name, moves] of broken) expect(lastRunOf(world, moves), name).toBeNull();
  });
});

describe('走法：性质', () => {
  it.each(PARAM_SETS)(
    '%s：随机合法序列做到结束，写出来、读回去、照着重走，终态相同；成绩单和直接计分的一样，判负的没有',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, (seed, picks) => {
          const world = generateWithEvents(seed, params);
          const { states, actions } = playShift(world, picks);
          const final = lastOf(states);
          const text = writeMoves(final.log);
          expect(readMoves(text)).toStrictEqual(actions);
          expect(walkAgain(world, readMoves(text) ?? [])).toStrictEqual(final);
          const card = lastRunOf(world, text);
          if (final.ended === 'failed') {
            expect(card).toBeNull();
            return;
          }
          expect(card?.score).toStrictEqual(score(world, final));
          expect(card?.log).toStrictEqual(final.log);
          expect(card?.forced).toBe(final.ended === 'hardStop');
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)(
    '%s：少掉末尾任意几个字都给 null；拿到别的世界里去走，也不抛错',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, fc.nat(), seedArb, (seed, picks, cut, other) => {
          const world = generateWithEvents(seed, params);
          const text = writeMoves(lastOf(playShift(world, picks).states).log);
          expect(lastRunOf(world, text.slice(0, cut % text.length))).toBeNull();
          expect(() => lastRunOf(generateWithEvents(other, params), text)).not.toThrow();
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '随便一段字：读出来要么是 null，要么再写一遍一字不差；照着走不抛错',
    () => {
      const world = controlledWorld({ 1201: stayover() });
      const known = ['c', 'r', 'b', 'f', 's1201', 'w5', 'w1', 'oregister'];
      const item = fc.oneof(fc.constantFrom(...known, 's01', 'w', '', 'x'), fc.string({ maxLength: 6 }));
      // 三种各占三分之一：随便的字；认得的和认不出的混在一起；每一项都认得。前两种碰巧整段都读得出来的只有百分之几，还多半只有
      // 一步，单靠它们凑不出多少读得出来的。
      const texts = fc.oneof(
        fc.string({ maxLength: 40 }),
        fc.array(item, { maxLength: 12 }).map((items) => items.join(' ')),
        fc.array(fc.constantFrom(...known), { minLength: 1, maxLength: 12 }).map((items) => items.join(' ')),
      );
      let read = 0;
      let refused = 0;
      fc.assert(
        fc.property(texts, (text) => {
          const actions = readMoves(text);
          if (actions === null) refused++;
          else {
            read++;
            expect(writeMoves(logOf(actions))).toBe(text);
          }
          expect(() => lastRunOf(world, text)).not.toThrow();
        }),
        { numRuns: 1000 },
      );
      // 两种都走到了：平均三百五十段上下读得出来，六百五十段上下认不出，离 200 都很远，不会碰巧凑不够。
      expect(read).toBeGreaterThan(200);
      expect(refused).toBeGreaterThan(200);
    },
    TIMEOUT,
  );
});
