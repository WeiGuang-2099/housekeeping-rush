/**
 * 结算的数据（src/ui/settlement.ts）的单元测试：
 *
 * 1. 班次结束以后才有结算，进行中抛结算自己的报错，而且先查结束（不跑幽灵，也不先计分）。
 * 2. 四边的成绩和 score 一致：你的是 score(world, state)，新手和老手的是从开工经 runShift 做一班再 score；lead、veteranLead 是它们减你的。
 * 3. 各类罚时落在哪几间房（逐间探测）：贵宾超时、催房超时、没做完的房间，含 17:00 截断的和收工时已经摘牌、你却不知道的
 *    请勿打扰房；按 world.rooms 的顺序；间数乘每间罚时等于 score 的这一类（ODD_PARAMS 的每间罚时和三档都不同）。
 *    收工时还挂着请勿打扰、不算没做完的房间（hungAtQuit）：摘牌时刻和收工时刻的边界两侧，自己收工和强制下班各一组。
 * 4. 早、晚、一样三种结论和边界；成绩表要列的罚时（四边任一边罚过的都列）；贵宾房和时限的名单。
 * 5. 纯函数：深度冻结的 world 和 state 照样算，同样的输入结果相同，不修改传入的对象；房间对不上时抛 score 的报错。
 * 6. 全知：开工搜的计划照做一班的成绩单（和你照这份计划做时你的那一份完全相同：成绩、罚在哪几间、还挂着的、强制下班、日志）；
 *    老手的走法更早时换成老手的那一份（veteranFirstGame），一样早时还是自己的计划。遗憾值是你减全知，可以是负数
 *    （beatOracleGame）；全知不晚于新手，也不晚于老手；三个幽灵都不取决于你怎么玩；进行中先抛结算的报错，不搜计划。
 * 7. 星级：三条线两侧各一分钟；下一颗差几分钟，隔着跳到三星、几条线挤在一起、老手比新手还晚时怎么算；违规不计星在
 *    tests/ui-settlement-events.test.tsx。
 * 8. 两本账：不知情的代价是老手减全知，不是负数；比老手早晚的分钟数两侧各一分钟；两本账和遗憾值对得上。
 * 9. 房里多乱：受控世界上算准间数、实际和期望（整班不摘牌的请勿打扰房不算，会摘牌的按续住房算，不管你做没做；
 *    权重加起来不是 1 时按和归一；ODD_PARAMS 下打扫分钟从参数读）；只由世界定。
 *
 * 上一局的你（lastRunOf）在 tests/ui-moves.test.ts。局面在 tests/helpers/settlement.ts，都没有事件，结算都有成绩（scoredSettle
 * 收窄，判负和违规的结算在 tests/ui-settlement-events.test.tsx）。预期的成绩从 score 和 runShift 算，不写死幽灵的数；你的数照局面
 * 的说明写。全知的数从 oraclePlan 算，只有局面说明里讲了全知怎么走的（beatOracleGame）才写出来。
 */

import { describe, expect, it } from 'vitest';
import { initial, PARAMS, runShift, score, type Action, type Params, type RoomId, type State, type World } from '../src/engine';
import { oraclePlan } from '../src/policies/oracle';
import {
  penaltyRows,
  PENALTY_KINDS,
  settle,
  starsOf,
  verdictOf,
  type ScoreCard,
  type ScoredSettlement,
  type Settlement,
} from '../src/ui/settlement';
import { act, errorOf, last, play, waitUntil, withRush } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { at, deepFreeze } from './helpers/play';
import {
  beatOracleGame,
  behindGame,
  busyGame,
  cleanGame,
  cutGame,
  dndGame,
  evenGame,
  followPlanGame,
  forcedGame,
  gainThenLoseGame,
  idleBetweenRoomsGame,
  idleGame,
  leadGame,
  loseThenGainGame,
  NOVICE_GHOST,
  refusedGame,
  scoredSettle,
  VETERAN_GHOST,
  veteranFirstGame,
  type Game,
} from './helpers/settlement';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover } from './helpers/world';

/** 三类都没罚过。 */
const NO_ROOMS = { vipLate: [], rushLate: [], unfinished: [] };

describe('班次结束以后才有结算', () => {
  it('开工时、班次中途、17:00 以后还没还车：都抛结算自己的报错', () => {
    const { world } = leadGame();
    const start = initial(world);
    const midway = play(world, start, act.call(), act.service(1307));
    const late = waitUntil(world, play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break()), world.params.shift.hardStop);
    for (const state of [start, midway, late]) {
      expect(state.ended).toBeNull();
      expect(errorOf(() => settle(world, state))).toBe('结算：班次还没结束，收工还车以后才有结算');
    }
  });

  it('先查结束：runShift 一跑就抛错、score 也会抛错的世界上，进行中抛出的仍是结算的那一句（没跑幽灵，也没先计分）', () => {
    const { world } = leadGame();
    // hardStop 改成 -1，runShift 的步数上界 hardStop + 事件数 + 1 就是 0，一跑就抛"runShift: 走了 0 步"。
    const broken: World = { ...world, params: { ...world.params, shift: { ...world.params.shift, hardStop: -1 } } };
    const start = initial(broken);
    expect(errorOf(() => runShift(broken, NOVICE_GHOST))).toContain('runShift: 走了 0 步');
    expect(errorOf(() => score(broken, start))).toMatch(/^score:/);
    expect(errorOf(() => settle(broken, start))).toBe('结算：班次还没结束，收工还车以后才有结算');
  });
});

describe('四边的成绩和 score 一致', () => {
  it('leadGame：你的成绩是 score(world, state)，新手的是从开工经 runShift 做一班再计分；你比新手早', () => {
    const { world, state } = leadGame();
    const result = scoredSettle(world, state);
    expect(result.you.score).toStrictEqual(score(world, state));
    expect(result.you.score).toMatchObject({ finishMinute: 155, equivalentFinish: 155, walkedMinutes: 18 });
    const run = runShift(world, NOVICE_GHOST);
    expect(result.novice.score).toStrictEqual(score(world, run.final));
    expect(result.lead).toBe(result.novice.score.equivalentFinish - result.you.score.equivalentFinish);
    expect(result.lead).toBeGreaterThan(0);
    expect(verdictOf(result.lead).code).toBe('ahead');
  });

  it('老手的是从开工经 runShift 做一班再计分；veteranLead 是它减你的，正数是你早', () => {
    const veteranAt = (world: World): number => score(world, runShift(world, VETERAN_GHOST).final).equivalentFinish;
    for (const { world, state } of [beatOracleGame(), dndGame(), forcedGame()]) {
      const result = scoredSettle(world, state);
      const run = runShift(world, VETERAN_GHOST);
      expect(result.veteran.score).toStrictEqual(score(world, run.final));
      expect(result.veteran.log).toStrictEqual(run.final.log);
      expect(result.veteran.forced).toBe(false);
      expect(result.veteranLead).toBe(veteranAt(world) - score(world, state).equivalentFinish);
    }
    // 早的、晚的都有：beatOracleGame 你 239，老手更晚；dndGame 你 250，老手得知摘牌、做完了 1207。
    const ahead = beatOracleGame();
    expect(verdictOf(scoredSettle(ahead.world, ahead.state).veteranLead).code).toBe('ahead');
    const behind = dndGame();
    expect(verdictOf(scoredSettle(behind.world, behind.state).veteranLead).code).toBe('behind');
  });

  it('leadGame：新手 1307 贵宾超时，你三类都没罚过；成绩表只列贵宾超时', () => {
    const { world, state } = leadGame();
    const result = scoredSettle(world, state);
    expect(result.novice.penaltyRooms).toStrictEqual({ vipLate: [1307], rushLate: [], unfinished: [] });
    expect(result.novice.score.penalties).toStrictEqual({ vipLate: world.params.penalties.vipLate, rushLate: 0, unfinished: 0 });
    expect(result.you.penaltyRooms).toStrictEqual(NO_ROOMS);
    expect(penaltyRows(result)).toEqual(['vipLate']);
  });

  it('leadGame：日志和终态的日志逐条相同（你的是复制的数组，条目和 State 共用）；自己收工，不是强制下班', () => {
    const { world, state } = leadGame();
    const result = scoredSettle(world, state);
    expect(result.you.log).toStrictEqual(state.log);
    expect(result.you.log).not.toBe(state.log);
    expect(result.you.log.every((entry, index) => entry === state.log[index])).toBe(true);
    expect(result.novice.log).toStrictEqual(runShift(world, NOVICE_GHOST).final.log);
    expect(result.you.forced).toBe(false);
    expect(result.novice.forced).toBe(false);
  });

  it('evenGame：照新手做，lead 为 0，结论是一样；两边的成绩单完全相同', () => {
    const { world, state } = evenGame();
    const result = scoredSettle(world, state);
    expect(result.lead).toBe(0);
    expect(verdictOf(result.lead)).toStrictEqual({ code: 'even', minutes: 0 });
    expect(result.you).toStrictEqual(result.novice);
  });

  it('behindGame：照新手做、收工前多等 5 分钟，晚 5 分钟', () => {
    const { world, state } = behindGame();
    const result = scoredSettle(world, state);
    expect(result.lead).toBe(-5);
    expect(verdictOf(result.lead)).toStrictEqual({ code: 'behind', minutes: 5 });
    expect(result.you.score.finishMinute).toBe(result.novice.score.finishMinute + 5);
  });
});

describe('各类罚时落在哪几间房', () => {
  it('forcedGame（ODD_PARAMS）：强制下班；贵宾超时 301，没做完 301、302（按 world.rooms 的顺序），每间罚时从参数读', () => {
    const { world, state } = forcedGame();
    const result = scoredSettle(world, state);
    expect(result.you.forced).toBe(true);
    expect(result.novice.forced).toBe(false);
    expect(result.you.penaltyRooms).toStrictEqual({ vipLate: [301], rushLate: [], unfinished: [301, 302] });
    expect(result.you.score.penalties).toStrictEqual({ vipLate: 35, rushLate: 0, unfinished: 100 });
    expect(result.you.score.penalties).toStrictEqual({
      vipLate: ODD_PARAMS.penalties.vipLate,
      rushLate: 0,
      unfinished: 2 * ODD_PARAMS.penalties.unfinished,
    });
    expect(result.you.score).toMatchObject({ finishMinute: 487, walkedMinutes: 0 });
    expect(result.novice.penaltyRooms).toStrictEqual(NO_ROOMS);
    expect(penaltyRows(result)).toEqual(['vipLate', 'unfinished']);
  });

  it('催房：leadGame 结束时 1201 带 30 的催房时限（64 才做完），你催房超时 1201、罚 20；新手从开工重跑，状态里没有催房', () => {
    const { world, state } = leadGame();
    const result = scoredSettle(world, withRush(state, { 1201: 30 }));
    expect(result.you.penaltyRooms).toStrictEqual({ vipLate: [], rushLate: [1201], unfinished: [] });
    expect(result.you.score.penalties.rushLate).toBe(world.params.penalties.rushLate);
    expect(result.you.score.penalties.rushLate).toBe(20);
    expect(result.novice.penaltyRooms.rushLate).toEqual([]);
    expect(penaltyRows(result)).toEqual(['vipLate', 'rushLate']);
  });

  it('dndGame：收工时已经摘牌、你却不知道的 1207 算没做完，罚 45，等效下班时间 250；新手得知摘牌做完了它', () => {
    const { world, state } = dndGame();
    const result = scoredSettle(world, state);
    expect(result.you.penaltyRooms).toStrictEqual({ vipLate: [], rushLate: [], unfinished: [1207] });
    expect(result.you.score.penalties.unfinished).toBe(45);
    expect(result.you.score.equivalentFinish).toBe(250);
    expect(result.novice.penaltyRooms.unfinished).toEqual([]);
    const novice = runShift(world, NOVICE_GHOST).final;
    expect(novice.rooms.find((room) => room.id === 1207)?.doneAt).not.toBeNull();
    expect(penaltyRows(result)).toEqual(['unfinished']);
  });

  it('cutGame：做到 17:00 停下的 1201 也算没做完，和没开过门的 1203 一起，按 world.rooms 的顺序', () => {
    const { world, state } = cutGame();
    const result = scoredSettle(world, state);
    expect(result.you.penaltyRooms.unfinished).toEqual([1201, 1203]);
    expect(result.you.score.penalties.unfinished).toBe(2 * world.params.penalties.unfinished);
    expect(result.you.forced).toBe(true);
  });

  it('cleanGame：两边都没有罚时，成绩表不列罚时的类（空数组）', () => {
    const { world, state } = cleanGame();
    const result = scoredSettle(world, state);
    expect(result.you.penaltyRooms).toStrictEqual(NO_ROOMS);
    expect(result.novice.penaltyRooms).toStrictEqual(NO_ROOMS);
    expect(penaltyRows(result)).toEqual([]);
  });

  it('refusedGame：敲门被拒以后再来做完，不罚', () => {
    const { world, state } = refusedGame();
    expect(scoredSettle(world, state).you.penaltyRooms).toStrictEqual(NO_ROOMS);
  });

  it('每类的间数乘每间罚时等于 score 的这一类（五个局面、四边都查）', () => {
    for (const { world, state } of [leadGame(), forcedGame(), cutGame(), dndGame(), cleanGame()]) {
      const result = scoredSettle(world, state);
      for (const card of [result.you, result.veteran, result.novice, result.oracle]) {
        for (const kind of PENALTY_KINDS) {
          expect(card.penaltyRooms[kind].length * world.params.penalties[kind], kind).toBe(card.score.penalties[kind]);
        }
      }
    }
  });
});

/** 受控世界里整班不摘牌的请勿打扰房（没写到的房间都是），按 world.rooms 的顺序。 */
function neverLifted(world: World): RoomId[] {
  return world.rooms.filter((room) => room.kind === 'dnd' && room.dndLiftsAt === null).map((room) => room.id);
}

describe('收工时还挂着请勿打扰、不算没做完的房间（hungAtQuit）', () => {
  it('leadGame：两边都正好是整班不摘牌的请勿打扰房，按 world.rooms 的顺序；做完的 1201、1307 不在里面', () => {
    const { world, state } = leadGame();
    const result = scoredSettle(world, state);
    expect(result.you.hungAtQuit).toEqual([1202, 1203, 1204, 1205, 1206, 1207, 1208, 1301, 1302, 1303, 1304, 1305, 1306]);
    expect(result.you.hungAtQuit).toEqual(neverLifted(world));
    expect(result.novice.hungAtQuit).toEqual(neverLifted(world));
  });

  it('dndGame：200 摘牌、收工时刻 200 的 1207 算没做完，不在里面；新手做完了 1207，也不在里面', () => {
    const { world, state } = dndGame();
    const result = scoredSettle(world, state);
    expect(result.you.penaltyRooms.unfinished).toEqual([1207]);
    expect(result.you.hungAtQuit).not.toContain(1207);
    expect(result.you.hungAtQuit).toEqual(neverLifted(world));
    expect(result.novice.hungAtQuit).toEqual(neverLifted(world));
  });

  it('边界：dndGame 的走法，1207 晚 1 分钟（201）摘牌，收工时还挂着：在里面，不算没做完，没有罚时', () => {
    const world = controlledWorld({ 1201: stayover(), 1207: dnd({ dndLiftsAt: 201 }) });
    let state = play(world, initial(world), act.service(1201));
    state = play(world, waitUntil(world, state, 119), act.break());
    state = play(world, waitUntil(world, state, 200), act.finish());
    expect(last(state)).toMatchObject({ start: 200, end: 205 });
    const result = scoredSettle(world, state);
    expect(result.you.penaltyRooms).toStrictEqual(NO_ROOMS);
    expect(result.you.hungAtQuit).toContain(1207);
    expect(result.you.hungAtQuit).toEqual(world.rooms.filter((room) => room.kind === 'dnd').map((room) => room.id));
  });

  it('强制下班（ODD_PARAMS）：收工时刻是 17:00（480）；480 摘牌的 303 算没做完，481 摘牌的 304 还挂着；没做的退房房、续住房一律算没做完', () => {
    const world = controlledWorld(
      { 301: departure({ vipDeadline: 250 }), 302: stayover(), 303: dnd({ dndLiftsAt: 480 }), 304: dnd({ dndLiftsAt: 481 }) },
      { params: ODD_PARAMS },
    );
    let state = play(world, waitUntil(world, initial(world), 100), act.break());
    state = play(world, waitUntil(world, state, 480), act.finish());
    expect(state.ended).toBe('hardStop');
    const result = scoredSettle(world, state);
    expect(result.you.forced).toBe(true);
    expect(result.you.penaltyRooms.unfinished).toEqual([301, 302, 303]);
    expect(result.you.hungAtQuit).toEqual([304, ...neverLifted(world)]);
    expect(result.you.hungAtQuit).not.toContain(303);
  });
});

describe('结论和成绩表的行', () => {
  it('verdictOf 的边界：1 是早 1 分钟，0 是一样，-1 是晚 1 分钟', () => {
    expect(verdictOf(1)).toStrictEqual({ code: 'ahead', minutes: 1 });
    expect(verdictOf(0)).toStrictEqual({ code: 'even', minutes: 0 });
    expect(verdictOf(-1)).toStrictEqual({ code: 'behind', minutes: 1 });
    expect(verdictOf(-37)).toStrictEqual({ code: 'behind', minutes: 37 });
  });

  it('penaltyRows：四边任一边罚过的类，按贵宾、催房、没做完的顺序；只有一边罚过的也列', () => {
    const card = (rooms: Partial<ScoreCard['penaltyRooms']> = {}): ScoreCard => ({
      score: score(leadGame().world, leadGame().state),
      penaltyRooms: { ...NO_ROOMS, ...rooms },
      hungAtQuit: [],
      forced: false,
      log: [],
    });
    const settlement = (cards: Partial<Record<'you' | 'veteran' | 'novice' | 'oracle', ScoreCard>>): Settlement => ({
      kind: 'scored',
      you: card(),
      veteran: card(),
      novice: card(),
      oracle: card(),
      ...cards,
      lead: 0,
      veteranLead: 0,
      regret: 0,
      priceOfNotKnowing: 0,
      stars: { stars: 3, next: null },
      mess: { rooms: 0, actual: 0, expected: 0 },
      violations: [],
      vips: [],
    });
    expect(penaltyRows(settlement({}))).toEqual([]);
    expect(penaltyRows(settlement({ you: card({ unfinished: [1201] }), novice: card({ vipLate: [1307] }) }))).toEqual(['vipLate', 'unfinished']);
    for (const side of ['you', 'veteran', 'novice', 'oracle'] as const) {
      expect(penaltyRows(settlement({ [side]: card({ rushLate: [1201] }) })), side).toEqual(['rushLate']);
    }
  });

  it('贵宾房和时限的名单照任务单，按 world.rooms 的顺序；没有贵宾房是空的', () => {
    const { world, state } = leadGame();
    expect(scoredSettle(world, state).vips).toStrictEqual([{ room: 1307, deadline: 40 }]);
    // 写的先后倒过来，时限也倒过来。
    const two = controlledWorld({ 1307: departure({ vipDeadline: 270 }), 1201: departure({ vipDeadline: 330 }) });
    expect(scoredSettle(two, idleGame(two).state).vips).toStrictEqual([
      { room: 1201, deadline: 330 },
      { room: 1307, deadline: 270 },
    ]);
    const clean = cleanGame();
    expect(scoredSettle(clean.world, clean.state).vips).toEqual([]);
  });
});

describe('纯函数', () => {
  it('深度冻结的 world 和 state 照样算，结果和没冻结时完全相同；同样的输入两次结果相同', () => {
    const { world, state } = dndGame();
    const plain = scoredSettle(world, state);
    expect(scoredSettle(world, state)).toStrictEqual(plain);
    const frozen = dndGame();
    expect(scoredSettle(deepFreeze(frozen.world), deepFreeze(frozen.state))).toStrictEqual(plain);
  });

  it('不修改传入的 world 和 state：算之前和之后的 JSON 相同', () => {
    for (const { world, state } of [leadGame(), forcedGame(), cutGame()]) {
      const before = JSON.stringify({ world, state });
      scoredSettle(world, state);
      expect(JSON.stringify({ world, state })).toBe(before);
    }
  });

  it('结算数据里没有种子', () => {
    const world = controlledWorld({ 1201: stayover() }, { seed: 'ui-settlement-seed-5c1d' });
    const state = play(world, waitUntil(world, play(world, initial(world), act.service(1201)), 119), act.break(), act.finish());
    expect(JSON.stringify(scoredSettle(world, state))).not.toContain('ui-settlement-seed-5c1d');
  });
});

describe('房间对不上', () => {
  it('ODD_PARAMS 的世界做完一班的终态（房号从 301 起），交给标准档的世界：抛 score 的报错', () => {
    const odd = forcedGame();
    const { world } = leadGame();
    const mismatched: State = odd.state;
    expect(errorOf(() => settle(world, mismatched))).toBe('score: state 和 world 的房间对不上');
  });
});

/** 第 6 条用的局面：标准档和 ODD_PARAMS，你比全知早、晚、一样的都有。 */
function oracleGames(): readonly (readonly [string, Game])[] {
  return [
    ['leadGame', leadGame()],
    ['dndGame', dndGame()],
    ['cutGame', cutGame()],
    ['forcedGame（ODD_PARAMS）', forcedGame()],
    ['refusedGame', refusedGame()],
    ['beatOracleGame', beatOracleGame()],
    ['loseThenGainGame', loseThenGainGame()],
  ];
}

describe('全知的成绩单：从开工照 oraclePlan 的计划用 apply 做一班，老手更早时用老手的', () => {
  it('七个局面：全知的成绩单和你照这份计划做时你的那一份完全相同（成绩、罚在哪几间、还挂着的、强制下班、日志）', () => {
    for (const [name, { world, state }] of oracleGames()) {
      const followed = followPlanGame(world).state;
      expect(scoredSettle(world, state).oracle, name).toStrictEqual(scoredSettle(world, followed).you);
    }
  });

  it('全知的等效下班时间就是计划给出的；日志里的动作就是计划的动作，一个不差', () => {
    for (const [name, { world, state }] of oracleGames()) {
      const plan = oraclePlan(world, initial(world));
      const { oracle } = scoredSettle(world, state);
      expect(oracle.score.equivalentFinish, name).toBe(plan.equivalentFinish);
      expect(oracle.log.map((entry) => entry.action), name).toStrictEqual([...plan.actions]);
    }
  });

  it('beatOracleGame：你 239，全知 243，遗憾值是 -4（全知是近似的，不敲会被拒的门）；新手比全知晚', () => {
    const { world, state } = beatOracleGame();
    const result = scoredSettle(world, state);
    expect(result.you.score.equivalentFinish).toBe(239);
    expect(result.oracle.score.equivalentFinish).toBe(243);
    expect(result.regret).toBe(-4);
    expect(result.oracle.penaltyRooms).toStrictEqual(NO_ROOMS);
    expect(result.novice.score.equivalentFinish).toBeGreaterThan(243);
    expect(result.veteran.score.equivalentFinish).toBeGreaterThan(243);
  });

  it('遗憾值是你的等效下班时间减全知的：照计划做是 0，refusedGame 2，dndGame 95，loseThenGainGame 26，forcedGame（ODD_PARAMS）495', () => {
    const cases: readonly (readonly [Game, number])[] = [
      [followPlanGame(leadGame().world), 0],
      [refusedGame(), 2],
      [dndGame(), 95],
      [loseThenGainGame(), 26],
      [forcedGame(), 495],
    ];
    for (const [{ world, state }, regret] of cases) {
      const result = scoredSettle(world, state);
      expect(result.regret).toBe(regret);
      expect(result.regret).toBe(result.you.score.equivalentFinish - result.oracle.score.equivalentFinish);
    }
  });

  it('老手的走法比全知自己搜的计划早：全知的成绩单就是老手的，日志也是；不知情的代价是 0，遗憾值和老手比', () => {
    const { world, state: veteran } = veteranFirstGame();
    const plan = oraclePlan(world, initial(world));
    const { state } = followPlanGame(world);
    const result = scoredSettle(world, state);
    expect(result.veteran.score.equivalentFinish).toBeLessThan(plan.equivalentFinish);
    expect(result.oracle).toStrictEqual(result.veteran);
    expect(result.oracle.log.map(({ action }) => action)).toStrictEqual(veteran.log.map(({ action }) => action));
    expect(result.priceOfNotKnowing).toBe(0);
    expect(result.regret).toBe(plan.equivalentFinish - result.veteran.score.equivalentFinish);
    expect(result.regret).toBeGreaterThan(0);
  });

  it('老手和全知的计划一样早、走法不一样：还是用自己的计划', () => {
    const tied = [...oracleGames().map(([, game]) => game), cleanGame()].filter(({ world, state }) => {
      const { veteran, priceOfNotKnowing } = scoredSettle(world, state);
      const plan = oraclePlan(world, initial(world));
      return priceOfNotKnowing === 0 && JSON.stringify(veteran.log.map(({ action }) => action)) !== JSON.stringify(plan.actions);
    });
    expect(tied.length).toBeGreaterThan(0);
    for (const { world, state } of tied) {
      expect(scoredSettle(world, state).oracle.log.map(({ action }) => action)).toStrictEqual([...oraclePlan(world, initial(world)).actions]);
    }
  });

  it('全知不晚于新手，也不晚于老手（十三个局面，标准档和 ODD_PARAMS）', () => {
    const games = [
      ...oracleGames().map(([, game]) => game),
      evenGame(),
      behindGame(),
      cleanGame(),
      busyGame(),
      idleBetweenRoomsGame(),
      gainThenLoseGame(),
      veteranFirstGame(),
    ];
    for (const { world, state } of games) {
      const { oracle, novice, veteran, priceOfNotKnowing } = scoredSettle(world, state);
      expect(oracle.score.equivalentFinish).toBeLessThanOrEqual(novice.score.equivalentFinish);
      expect(oracle.score.equivalentFinish).toBeLessThanOrEqual(veteran.score.equivalentFinish);
      expect(priceOfNotKnowing).toBe(veteran.score.equivalentFinish - oracle.score.equivalentFinish);
    }
  });

  it('三个幽灵都不取决于你怎么玩：同一个世界上 leadGame、evenGame、behindGame、照计划做的，三份成绩单 JSON 相同', () => {
    const { world } = leadGame();
    const ghosts = new Set(
      [leadGame(), evenGame(), behindGame(), followPlanGame(world)].map(({ world: w, state }) => {
        const { veteran, novice, oracle, priceOfNotKnowing } = scoredSettle(w, state);
        return JSON.stringify({ veteran, novice, oracle, priceOfNotKnowing });
      }),
    );
    expect(ghosts.size).toBe(1);
  });

  it('先查结束：束宽改成 0、一搜计划就抛错的世界上，进行中抛的仍是结算的那一句（不搜计划）；结束以后才抛全知的报错', () => {
    const { world, state } = cleanGame();
    const broken: World = { ...world, params: { ...world.params, oracle: { beamWidth: 0 } } };
    expect(errorOf(() => oraclePlan(broken, initial(broken)))).toContain('束宽');
    expect(errorOf(() => settle(broken, initial(broken)))).toBe('结算：班次还没结束，收工还车以后才有结算');
    expect(errorOf(() => settle(broken, state))).toContain('束宽');
  });

  it('深度冻结的 world 和 state 照样算，全知、遗憾值和房里多乱都和没冻结时相同（ODD_PARAMS 和 beatOracleGame）', () => {
    for (const make of [forcedGame, beatOracleGame]) {
      const plain = make();
      const expected = scoredSettle(plain.world, plain.state);
      const frozen = make();
      const result = scoredSettle(deepFreeze(frozen.world), deepFreeze(frozen.state));
      expect(result.oracle).toStrictEqual(expected.oracle);
      expect(result.regret).toBe(expected.regret);
      expect(result.mess).toStrictEqual(expected.mess);
      expect(scoredSettle(plain.world, plain.state)).toStrictEqual(expected);
    }
  });
});

describe('星级', () => {
  const STANDARD = PARAMS.standard;
  /** 三星的线：离全知不超过这么多分钟（标准档 10）。 */
  const REGRET = STANDARD.stars.threeStarRegret;
  const stars = (finish: number, finishes: Parameters<typeof starsOf>[1], params = STANDARD): string => {
    const { stars: now, next } = starsOf(finish, finishes, params);
    return next === null ? `${now}` : `${now}，再早 ${next.minutes} 分钟 ${next.stars}`;
  };

  it('三条线，各查两侧一分钟：离全知不超过 10 分钟三星，早于老手二星，早于新手一星', () => {
    expect(REGRET).toBe(10);
    const finishes = { oracle: 440, veteran: 470, novice: 500 };
    // 三星最晚 450，二星最晚 469，一星最晚 499。
    expect(stars(400, finishes)).toBe('3');
    expect(stars(440, finishes)).toBe('3');
    expect(stars(450, finishes)).toBe('3');
    expect(stars(451, finishes)).toBe('2，再早 1 分钟 3');
    expect(stars(469, finishes)).toBe('2，再早 19 分钟 3');
    expect(stars(470, finishes)).toBe('1，再早 1 分钟 2');
    expect(stars(499, finishes)).toBe('1，再早 30 分钟 2');
    expect(stars(500, finishes)).toBe('0，再早 1 分钟 1');
    expect(stars(600, finishes)).toBe('0，再早 101 分钟 1');
  });

  it('老手离全知只差几分钟：下一颗直接是三星，不先说二星', () => {
    // 三星最晚 470，二星最晚 464，一星最晚 499。
    const finishes = { oracle: 460, veteran: 465, novice: 500 };
    expect(stars(470, finishes)).toBe('3');
    expect(stars(471, finishes)).toBe('1，再早 1 分钟 3');
    // 两条线落在同一分钟（470）时也说三星。
    expect(stars(471, { oracle: 460, veteran: 471, novice: 500 })).toBe('1，再早 1 分钟 3');
    // 三条都挤在 470：下一颗还是三星。
    expect(stars(471, { oracle: 460, veteran: 471, novice: 471 })).toBe('0，再早 1 分钟 3');
  });

  it('老手比新手还晚的一局：早于老手就是二星，不用先早于新手；都不到时，下一颗是最容易够着的那一颗', () => {
    // 三星最晚 390，二星最晚 459，一星最晚 451。
    const finishes = { oracle: 380, veteran: 460, novice: 452 };
    expect(stars(451, finishes)).toBe('2，再早 61 分钟 3');
    expect(stars(459, finishes)).toBe('2，再早 69 分钟 3');
    expect(stars(460, finishes)).toBe('0，再早 1 分钟 2');
  });

  it('三星的线从参数读', () => {
    const strict: Params = { ...STANDARD, stars: { threeStarRegret: 3 } };
    const finishes = { oracle: 440, veteran: 470, novice: 500 };
    expect(stars(443, finishes, strict)).toBe('3');
    expect(stars(444, finishes, strict)).toBe('2，再早 1 分钟 3');
  });

  it('结算里的星级和三个幽灵各自的成绩对得上：照新手做零星，再早 1 分钟就有一颗；照全知做三星', () => {
    const even = evenGame();
    const worse = behindGame();
    // 新手 316，全知和老手 155：最容易的那一颗是早于新手，315。
    expect(scoredSettle(even.world, even.state).stars).toStrictEqual({ stars: 0, next: { stars: 1, minutes: 1 } });
    expect(scoredSettle(worse.world, worse.state).stars).toStrictEqual({ stars: 0, next: { stars: 1, minutes: 6 } });
    const best = followPlanGame(even.world);
    expect(scoredSettle(best.world, best.state).stars).toStrictEqual({ stars: 3, next: null });
    // refusedGame 的遗憾值是 2，也在三星以内。idleBetweenRoomsGame 198：离全知 35 分钟，再早 25 分钟就到三星那条线，
    // 老手离全知只差几分钟，它那条线更早。
    const refused = refusedGame();
    expect(scoredSettle(refused.world, refused.state).stars).toStrictEqual({ stars: 3, next: null });
    const idle = idleBetweenRoomsGame();
    const result = scoredSettle(idle.world, idle.state);
    expect(result.priceOfNotKnowing).toBeLessThanOrEqual(REGRET);
    expect(result.stars).toStrictEqual({ stars: 1, next: { stars: 3, minutes: 35 - REGRET } });
  });
});

/** 照 actions 做，收工前多等 minutes 分钟：等着什么也看不到，只差还车晚了几分钟（同 behindGame）。 */
function laterBy(world: World, actions: readonly Action[], minutes: number): State {
  expect(actions.at(-1)).toEqual(act.finish());
  const wait = minutes === 0 ? [] : [act.wait(minutes)];
  return play(world, initial(world), ...actions.slice(0, -1), ...wait, act.finish());
}

describe('两本账：不知情的代价，和老手比的早晚', () => {
  it('比老手早 1 分钟、一样、晚 1 分钟：不知情的代价不变，遗憾值跟着差 1', () => {
    // refusedGame 的世界：老手比全知晚几分钟（在 5 分钟以内，一次等得完），早 1 分钟的那一局是照全知做、收工前多等到差 1 分钟。
    const { world } = refusedGame();
    const { actions } = runShift(world, VETERAN_GHOST);
    const plan = oraclePlan(world, initial(world));
    const same = scoredSettle(world, laterBy(world, actions, 0));
    const price = same.veteran.score.equivalentFinish - plan.equivalentFinish;
    expect(price).toBeGreaterThan(1);
    const early = scoredSettle(world, laterBy(world, plan.actions, price - 1));
    const late = scoredSettle(world, laterBy(world, actions, 1));
    expect([early, same, late].map(({ veteranLead }) => verdictOf(veteranLead))).toStrictEqual([
      { code: 'ahead', minutes: 1 },
      { code: 'even', minutes: 0 },
      { code: 'behind', minutes: 1 },
    ]);
    expect([early, same, late].map(({ priceOfNotKnowing }) => priceOfNotKnowing)).toEqual([price, price, price]);
    expect([early, same, late].map(({ regret }) => regret)).toEqual([price - 1, price, price + 1]);
  });

  it('遗憾值就是两本账之和：不知情的代价，加上比老手晚的分钟数（早了是减）', () => {
    for (const [name, { world, state }] of [...oracleGames(), ['veteranFirstGame', veteranFirstGame()] as const]) {
      const { regret, priceOfNotKnowing, veteranLead } = scoredSettle(world, state);
      expect(priceOfNotKnowing, name).toBeGreaterThanOrEqual(0);
      expect(regret, name).toBe(priceOfNotKnowing - veteranLead);
    }
  });
});

/** 浮点误差以内相等（期望是几个小数相加）。 */
function expectMess(settlement: ScoredSettlement, rooms: number, actual: number, expected: number): void {
  expect(settlement.mess.rooms).toBe(rooms);
  expect(settlement.mess.actual).toBe(actual);
  expect(settlement.mess.expected).toBeCloseTo(expected, 9);
}

/** 标准档换了两种线索的脏乱权重、加起来不是 1：商务续住 2:1:1（和 4），住一晚退房 0.1:0.1:0.2（和 0.4）。 */
const SKEWED: Params = {
  ...HAND_PARAMS.standard,
  stayClues: {
    ...HAND_PARAMS.standard.stayClues,
    business: { ...HAND_PARAMS.standard.stayClues.business, mess: { tidy: 2, normal: 1, disaster: 1 } },
  },
  departureClues: {
    ...HAND_PARAMS.standard.departureClues,
    oneNight: { ...HAND_PARAMS.standard.departureClues.oneNight, mess: { tidy: 0.1, normal: 0.1, disaster: 0.2 } },
  },
};

describe('房里多乱', () => {
  it('只算能做的房间：整班不摘牌的请勿打扰房不算，会摘牌的按续住房算（你一间没做也算）；实际按真相的档位，期望按线索的分布', () => {
    // 标准档：退房房 24、30、48 分钟，续住房和请勿打扰房 12、15、24 分钟（整洁、普通、灾难）。
    // 1201 聚会或家庭的退房房，灾难：实际 48，期望 0.05 × 24 + 0.35 × 30 + 0.6 × 48 = 40.5。
    // 1202 家庭的续住房，整洁：实际 12，期望 0.1 × 12 + 0.4 × 15 + 0.5 × 24 = 19.2。
    // 1203 游客的请勿打扰房，200 摘牌，普通：实际 15，期望 0.25 × 12 + 0.5 × 15 + 0.25 × 24 = 16.5。
    // 1204 长住的请勿打扰房，整班不摘牌，灾难：不算；没写到的 11 间也是整班不摘牌的请勿打扰房，不算。
    const world = controlledWorld({
      1201: departure({ clue: 'partyOrFamily', mess: 'disaster' }),
      1202: stayover({ clue: 'family', mess: 'tidy' }),
      1203: dnd({ clue: 'tourist', dndLiftsAt: 200 }),
      1204: dnd({ clue: 'longStay', mess: 'disaster' }),
    });
    const { state } = idleGame(world);
    expectMess(scoredSettle(world, state), 3, 75, 76.2);
  });

  it('leadGame：1201 商务的续住房、1307 住一晚的退房房，都是普通：2 间，实际 15 + 30，期望 14.4 + 29.4', () => {
    const { world, state } = leadGame();
    expectMess(scoredSettle(world, state), 2, 45, 43.8);
  });

  it('dndGame：200 摘牌的 1207（商务，普通）按续住房算：2 间，实际 15 + 15，期望 14.4 + 14.4', () => {
    const { world, state } = dndGame();
    expectMess(scoredSettle(world, state), 2, 30, 28.8);
  });

  it('权重加起来不是 1 时按和归一：商务续住（普通）期望 (2 × 12 + 15 + 24) / 4，住一晚退房（灾难）期望 (0.1 × 24 + 0.1 × 30 + 0.2 × 48) / 0.4', () => {
    const world = controlledWorld({ 1201: stayover(), 1307: departure({ mess: 'disaster' }) }, { params: SKEWED });
    const { state } = idleGame(world);
    expectMess(scoredSettle(world, state), 2, 15 + 48, 15.75 + 37.5);
  });

  it('ODD_PARAMS（forcedGame）：打扫分钟从参数读，退房房 30、50、60，续住房 15、25、30：2 间，实际 50 + 25，期望 43 + 20.5', () => {
    const { world, state } = forcedGame();
    expectMess(scoredSettle(world, state), 2, 75, 63.5);
  });

  it('只由世界定，和你怎么做无关：同一个世界上 leadGame、evenGame、behindGame、什么也不做的一班，房里多乱相同', () => {
    const { world } = leadGame();
    const all = [leadGame(), evenGame(), behindGame(), idleGame(world)].map(({ world: w, state }) => scoredSettle(w, state).mess);
    for (const mess of all) expect(mess).toStrictEqual(at(all, 0));
  });
});
