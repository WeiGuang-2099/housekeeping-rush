/**
 * 事后看（src/ui/settlement.ts 的 hindsight、hindsightSegments、segmentStarts、sameAction，src/ui/shift.ts 的 hindsightProps）
 * 的单元测试。性质测试见 tests/ui-hindsight.property.test.ts，结算里全知的成绩单、遗憾值和房里多乱见 tests/ui-settlement.test.ts。
 *
 * 1. 切段：一个动作一段，连着的几次等待合成一段（segmentStarts）；段的 at、until、action、outcome（日志的结果，整个对象）
 *    取自日志，没有事件的班次里 prompt 都是 null。回应事件、到了门口没进去、客人回来的几段在 tests/ui-settlement-events.test.tsx。
 * 2. 照全知的计划一步不差地做完：每段亏 0，没有 moments、没有 refusals；每段的 advice 就是你接着做的那一步。
 * 3. 敲门被拒单列：每一次都进 refusals（原因 knockRefused，亏 0 分钟的也列），不进 moments。
 * 4. advice：全知那份计划开头的等待跳过，at 加上这几次等待的分钟数（标准档一次最多等 5 分钟，ODD_PARAMS 4 分钟）；next 是计划里
 *    第一个打扫去的房间，计划里没有打扫（只剩收工还车）为 null。
 * 5. 值怎么算：倒着取最小（先亏后赚，前面那一段只算净亏的分钟数）；和全知的成绩取大（你比全知早时每段都是 0；先赚后亏，
 *    只算比全知晚的分钟数）。
 * 6. 挑出来的几段：亏得多的优先，一样多时早的优先，至多 HINDSIGHT_MOMENTS 段，结果按时刻排。
 * 7. 开工那一段用的计划是结算页全知照做的那一份：老手的走法更早时就是老手的走法（钉住：在固定的种子里找一班），照老手做每段都
 *    不亏，照全知自己搜的计划做，亏的加起来正好是比老手晚的分钟数。
 * 8. 接着用上一段的计划（钉住）：全知逐步重搜照做的一班里，它在某一步从头搜出的计划和开工那份不一样。从头搜的更晚时，
 *    事后看接着用开工那份（advice 是那份计划接下来的打算），从头搜的一样早或者更早时用从头搜的。局面在一批固定的种子里找，
 *    找不到就失败：说明全知或者生成器变了，要换一批种子。
 * 9. 报错：班次还没结束（先查结束，不搜计划）；state 不是从这个 world 的开工照日志走出来的；score 的报错原样抛出。
 * 10. sameAction 的各种类型；hindsightProps；纯函数。
 *
 * 局面在 tests/helpers/settlement.ts。全知的计划和成绩从 oraclePlan 算，不写死；你的数照局面的说明写。
 */

import { describe, expect, it } from 'vitest';
import {
  generate,
  initial,
  PARAMS,
  runShift,
  score,
  type Action,
  type LogEntry,
  type Minute,
  type State,
  type World,
} from '../src/engine';
import { oraclePlan, type OraclePlan } from '../src/policies/oracle';
import {
  hindsight,
  hindsightSegments,
  HINDSIGHT_MOMENTS,
  sameAction,
  segmentStarts,
  type Advice,
  type Segment,
} from '../src/ui/settlement';
import { hindsightProps, type ShiftModel } from '../src/ui/shift';
import { act, errorOf, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { at, deepFreeze } from './helpers/play';
import {
  beatOracleGame,
  busyGame,
  cleanGame,
  cutGame,
  dndGame,
  followPlanGame,
  forcedGame,
  gainThenLoseGame,
  idleBetweenRoomsGame,
  leadGame,
  loseThenGainGame,
  NOVICE_GHOST,
  ORACLE_GHOST,
  refusedGame,
  refusedThenWaitGame,
  scoredSettle,
  statesAlong,
  veteranFirstGame,
} from './helpers/settlement';
import { controlledWorld, departure, HAND_PARAMS, stayover } from './helpers/world';

/** 中文字符，用来确认报错消息是中文。 */
const CHINESE = /[一-鿿]/;

/** 一条只为切段用的日志：只有动作要紧，别的字段随便填。 */
function entry(action: Action, start: Minute): LogEntry {
  const place = { floor: 12, door: 0 };
  return {
    start,
    end: start + 1,
    from: place,
    to: place,
    action,
    outcome: { type: 'finished' },
    walk: 0,
    noticedLifted: [],
    events: [],
  };
}

/** 一串动作排成日志。 */
function logOf(...actions: Action[]): LogEntry[] {
  return actions.map((action, index) => entry(action, index));
}

/** 动作的写法，和被测的 sameAction 无关：类型加上它带的房号、分钟数或选项。 */
function actionKey(action: Action): string {
  switch (action.type) {
    case 'service':
      return `service:${action.room}`;
    case 'wait':
      return `wait:${action.minutes}`;
    case 'respond':
      return `respond:${action.option}`;
    default:
      return action.type;
  }
}

/**
 * 一份计划从 minute 开始时的打算：第一个不是等待的动作，at 加上它前面那几次等待的分钟数，next 是计划里第一个打扫去的
 * 房间（没有打扫为 null）。
 */
function adviceAlong(actions: readonly Action[], minute: Minute): Advice {
  const service = actions.find((action) => action.type === 'service');
  const next = service?.type === 'service' ? service.room : null;
  let when = minute;
  for (const action of actions) {
    if (action.type !== 'wait') return { action, at: when, next };
    when += action.minutes;
  }
  throw new Error('adviceAlong：计划里没有不是等待的动作');
}

/** 每段亏的分钟数。 */
function lossesOf(segments: readonly Segment[]): Minute[] {
  return segments.map((segment) => segment.loss);
}

/** 每段亏的分钟数之和。 */
function totalLoss(segments: readonly Segment[]): Minute {
  return segments.reduce((sum, segment) => sum + segment.loss, 0);
}

/** 一个结束的班次交给 hindsightProps 的 model：结算页上的样子。 */
function modelOf(world: World, state: State): ShiftModel {
  return { world, state, before: null, selected: null, page: 'settlement', picking: false };
}

describe('切段', () => {
  it('segmentStarts：一个动作一段，连着的等待合成一段；只有等待才合并，连着的同一种别的动作各算一段', () => {
    const log = logOf(
      act.wait(5),
      act.wait(5),
      act.call(),
      act.wait(3),
      act.service(1201),
      act.wait(5),
      act.wait(5),
      act.wait(2),
      act.call(),
      act.call(),
      act.restock(),
      act.break(),
      act.finish(),
    );
    expect(segmentStarts(log)).toEqual([0, 2, 3, 4, 5, 8, 9, 10, 11, 12]);
  });

  it('segmentStarts：空日志没有段；只有一次等待是一段；等待夹在两个动作中间各自是一段', () => {
    expect(segmentStarts([])).toEqual([]);
    expect(segmentStarts(logOf(act.wait(5)))).toEqual([0]);
    expect(segmentStarts(logOf(act.finish(), act.wait(1), act.finish()))).toEqual([0, 1, 2]);
    expect(segmentStarts(logOf(act.service(1201), act.service(1201)))).toEqual([0, 1]);
  });

  it('cleanGame：做完 1201 以后连着的 21 次等待合成一段，at 是第一次的开始，until 是最后一次的结束，action 是第一次等待', () => {
    const { world, state } = cleanGame();
    expect(segmentStarts(state.log)).toEqual([0, 1, 22, 23]);
    const segments = hindsightSegments(world, state);
    expect(segments.map(({ at, until, action, outcome }) => ({ at, until, action, outcome: outcome.type }))).toStrictEqual([
      { at: 0, until: 16, action: act.service(1201), outcome: 'cleaned' },
      { at: 16, until: 119, action: act.wait(5), outcome: 'waited' },
      { at: 119, until: 150, action: act.break(), outcome: 'breakTaken' },
      { at: 150, until: 155, action: act.finish(), outcome: 'finished' },
    ]);
    // outcome 是这一段第一条日志的结果（整个对象，回应、到了门口没进去、客人回来都要看里面的字段）；没有事件，prompt 是 null。
    const starts = segmentStarts(state.log);
    segments.forEach((segment, index) => {
      expect(segment.outcome).toStrictEqual(state.log[at(starts, index)]?.outcome);
      expect(segment.prompt).toBeNull();
    });
  });

  it('cutGame：段接着段，最后一段到日志的末尾；做到 17:00 停下的那一段 outcome 是 interrupted', () => {
    const { world, state } = cutGame();
    const segments = hindsightSegments(world, state);
    expect(segments.map(({ at, until, outcome }) => [at, until, outcome.type])).toEqual([
      [0, 2, 'called'],
      [2, 120, 'waited'],
      [120, 150, 'breakTaken'],
      [150, 500, 'waited'],
      [500, 510, 'interrupted'],
      [510, 516, 'finished'],
    ]);
    expect(at(segments, 4).action).toStrictEqual(act.service(1201));
  });
});

describe('照全知的计划一步不差地做完', () => {
  const worlds: readonly (readonly [string, () => World])[] = [
    ['leadGame 的世界（打电话、赶贵宾时限）', () => leadGame().world],
    ['掐着 60 退房打电话（等到 58 再打）', () => controlledWorld({ 1201: departure({ availableFrom: 60, vipDeadline: 91 }) })],
    ['refusedGame 的世界（等客人 100 出门）', () => refusedGame().world],
    ['beatOracleGame 的世界', () => beatOracleGame().world],
    ['busyGame 的世界（8 间一间接一间）', () => busyGame().world],
    ['forcedGame 的世界（ODD_PARAMS）', () => forcedGame().world],
  ];

  it.each(worlds)('%s：每段亏 0，没有 moments、没有 refusals，遗憾值是 0', (_name, worldOf) => {
    const { world, state } = followPlanGame(worldOf());
    const segments = hindsightSegments(world, state);
    expect(segments.length).toBeGreaterThan(1);
    expect(lossesOf(segments).every((loss) => loss === 0)).toBe(true);
    expect(hindsight(world, state)).toStrictEqual({ moments: [], refusals: [] });
    expect(scoredSettle(world, state).regret).toBe(0);
  });

  it.each(worlds)('%s：每段的 advice 就是你接着做的那一步（等待的一段，是等完以后的那个动作和等完的时刻），next 是你接着去做的第一间', (_name, worldOf) => {
    const { world, state } = followPlanGame(worldOf());
    const segments = hindsightSegments(world, state);
    // 照着计划走，计划剩下的部分就是你接下来的这几段：第一个打扫的段就是计划里第一个打扫。
    const nextRoom = (from: number): number | null => {
      for (const later of segments.slice(from)) if (later.action.type === 'service') return later.action.room;
      return null;
    };
    segments.forEach((segment, index) => {
      const expected =
        segment.action.type === 'wait'
          ? { action: at(segments, index + 1).action, at: segment.until, next: nextRoom(index + 1) }
          : { action: segment.action, at: segment.at, next: nextRoom(index) };
      expect(segment.advice, `第 ${index} 段`).toStrictEqual(expected);
    });
  });
});

describe('敲门被拒单列', () => {
  it('refusedGame：开工就去敲 1203 被拒，亏 2 分钟，进 refusals，不进 moments；别的段都不亏', () => {
    const { world, state } = refusedGame();
    const segments = hindsightSegments(world, state);
    expect(at(segments, 0)).toMatchObject({
      at: 0,
      until: 3,
      action: act.service(1203),
      outcome: { type: 'knockRefused', room: 1203 },
      loss: 2,
    });
    expect(lossesOf(segments)).toEqual([2, 0, 0, 0, 0]);
    expect(scoredSettle(world, state).regret).toBe(2);
    expect(hindsight(world, state)).toStrictEqual({ moments: [], refusals: [{ at: 0, room: 1203, cause: 'knockRefused', loss: 2 }] });
  });

  it('beatOracleGame：敲 1208 被拒没亏（全知那时也还在等），亏 0 分钟的敲门被拒也列进 refusals', () => {
    const { world, state } = beatOracleGame();
    expect(hindsight(world, state)).toStrictEqual({ moments: [], refusals: [{ at: 150, room: 1208, cause: 'knockRefused', loss: 0 }] });
  });

  it('refusedThenWaitGame：敲门被拒亏 2 分钟、收工前多等的亏 5 分钟；moments 只有多等的那一段，敲门被拒在 refusals 里', () => {
    const { world, state } = refusedThenWaitGame();
    const segments = hindsightSegments(world, state);
    expect(lossesOf(segments)).toEqual([2, 0, 0, 0, 5, 0]);
    const { moments, refusals } = hindsight(world, state);
    expect(moments).toStrictEqual([at(segments, 4)]);
    expect(at(moments, 0)).toMatchObject({ at: 152, until: 157, action: act.wait(5), loss: 5 });
    expect(refusals).toStrictEqual([{ at: 0, room: 1203, cause: 'knockRefused', loss: 2 }]);
  });
});

describe('advice：全知那时的打算', () => {
  it('掐着 60 退房打电话：开头那一段（0 到 58 的等待）的 advice 是打电话，at 是 0 加上计划开头 11 次 5 分钟和 1 次 3 分钟的等待', () => {
    const world = controlledWorld({ 1201: departure({ availableFrom: 60, vipDeadline: 91 }) });
    const plan = oraclePlan(world, initial(world));
    expect(plan.actions.slice(0, 13)).toStrictEqual([...Array.from({ length: 11 }, () => act.wait(5)), act.wait(3), act.call()]);
    const { state } = followPlanGame(world);
    expect(at(hindsightSegments(world, state), 0).advice).toStrictEqual({ action: act.call(), at: 58, next: 1201 });
  });

  it('ODD_PARAMS：一次最多等 4 分钟、打电话 4 分钟，57 打、61 挂断：advice 是打电话，at 是 0 加上 14 次 4 分钟和 1 次 1 分钟', () => {
    const world = controlledWorld({ 501: departure({ availableFrom: 61, vipDeadline: 113 }) }, { params: ODD_PARAMS });
    const plan = oraclePlan(world, initial(world));
    expect(plan.actions.slice(0, 16)).toStrictEqual([...Array.from({ length: 14 }, () => act.wait(4)), act.wait(1), act.call()]);
    const { state } = followPlanGame(world);
    expect(at(hindsightSegments(world, state), 0).advice).toStrictEqual({ action: act.call(), at: 57, next: 501 });
  });

  it('refusedGame：开工就去敲门的那一段，全知那时的打算是等到 98 再走过去，100 正好客人出门', () => {
    const { world, state } = refusedGame();
    const segments = hindsightSegments(world, state);
    expect(at(segments, 0).advice).toStrictEqual({ action: act.service(1203), at: 98, next: 1203 });
    expect(at(segments, 0).advice).toStrictEqual(adviceAlong(oraclePlan(world, initial(world)).actions, 0));
  });

  it('dndGame：150 休息完原地等到 200，那时全知会马上收工（1207 还没摘牌，计划里没有打扫，next 是 null），亏 75 分钟；200 收工那时全知会先打电话问摘牌，再去做 1207', () => {
    const { world, state } = dndGame();
    const segments = hindsightSegments(world, state);
    expect(segments.map(({ at: start, until, loss, advice }) => ({ start, until, loss, advice }))).toStrictEqual([
      { start: 0, until: 16, loss: 0, advice: { action: act.service(1201), at: 0, next: 1201 } },
      { start: 16, until: 119, loss: 0, advice: { action: act.break(), at: 119, next: null } },
      { start: 119, until: 150, loss: 0, advice: { action: act.break(), at: 119, next: null } },
      { start: 150, until: 200, loss: 75, advice: { action: act.finish(), at: 150, next: null } },
      { start: 200, until: 205, loss: 20, advice: { action: act.call(), at: 200, next: 1207 } },
    ]);
    expect(scoredSettle(world, state).regret).toBe(95);
  });
});

describe('值怎么算：倒着取最小，再和全知的成绩取大', () => {
  it('beatOracleGame：你比全知早 4 分钟，每段都亏 0，moments 是空的', () => {
    const { world, state } = beatOracleGame();
    const result = scoredSettle(world, state);
    expect(result.regret).toBe(-4);
    expect(result.you.score.equivalentFinish).toBe(239);
    expect(result.oracle.score.equivalentFinish).toBe(243);
    const segments = hindsightSegments(world, state);
    expect(lossesOf(segments).every((loss) => loss === 0)).toBe(true);
    expect(hindsight(world, state).moments).toEqual([]);
  });

  it('先赚后亏（gainThenLoseGame）：多等的 20 分钟里只有比全知晚的 16 分钟算亏，加起来是遗憾值 16', () => {
    const { world, state } = gainThenLoseGame();
    expect(scoredSettle(world, state).regret).toBe(16);
    const segments = hindsightSegments(world, state);
    expect(segments.map(({ at: start, until, loss }) => [start, until, loss])).toEqual([
      [0, 120, 0],
      [120, 150, 0],
      [150, 155, 0],
      [155, 200, 0],
      [200, 215, 0],
      [215, 230, 0],
      [230, 250, 16],
      [250, 259, 0],
    ]);
    expect(at(segments, 6).advice).toStrictEqual({ action: act.finish(), at: 230, next: null });
  });

  it('先亏后赚（loseThenGainGame）：开头多等的那一段只算净亏的 26 分钟（贵宾超时 30，后面敲门换位置赚回 4），后面没有一段是负的', () => {
    const { world, state } = loseThenGainGame();
    const result = scoredSettle(world, state);
    expect(result.regret).toBe(26);
    expect(result.you.score.equivalentFinish).toBe(269);
    const segments = hindsightSegments(world, state);
    expect(segments.map(({ at: start, until, loss }) => [start, until, loss])).toEqual([
      [0, 40, 26],
      [40, 42, 0],
      [42, 77, 0],
      [77, 115, 0],
      [115, 150, 0],
      [150, 155, 0],
      [155, 200, 0],
      [200, 215, 0],
      [215, 230, 0],
      [230, 239, 0],
    ]);
    // 前提：敲门以前那一刻从头搜的计划，比敲门以后的晚 4 分钟（照你的路走到敲门以后，再照那时的计划做，更早）。
    const states = statesAlong(world, state);
    const knock = state.log.findIndex((logged) => logged.outcome.type === 'knockRefused');
    const beforeKnock = oraclePlan(world, at(states, knock)).equivalentFinish;
    const afterKnock = oraclePlan(world, at(states, knock + 1)).equivalentFinish;
    expect(beforeKnock - afterKnock).toBe(4);
    expect(afterKnock).toBe(269);
    expect(hindsight(world, state)).toStrictEqual({
      moments: [at(segments, 0)],
      refusals: [{ at: 150, room: 1208, cause: 'knockRefused', loss: 0 }],
    });
  });

  it('每个局面的亏损加起来都是 max(0, 遗憾值)', () => {
    for (const { world, state } of [leadGame(), dndGame(), cutGame(), forcedGame(), refusedGame(), beatOracleGame(), loseThenGainGame()]) {
      expect(totalLoss(hindsightSegments(world, state))).toBe(Math.max(0, scoredSettle(world, state).regret));
    }
  });
});

describe('挑出来的几段', () => {
  it('idleBetweenRoomsGame：原地等的四回各亏 5、10、5、15 分钟，加起来是遗憾值 35', () => {
    const { world, state } = idleBetweenRoomsGame();
    const segments = hindsightSegments(world, state);
    expect(segments.filter((segment) => segment.loss > 0).map(({ at: start, until, loss }) => [start, until, loss])).toEqual([
      [16, 21, 5],
      [52, 62, 10],
      [93, 98, 5],
      [129, 144, 15],
    ]);
    expect(totalLoss(segments)).toBe(35);
    expect(scoredSettle(world, state).regret).toBe(35);
  });

  it('idleBetweenRoomsGame：列出亏得最多的 3 段，一样亏 5 分钟的两段里列早的（16），结果按时刻排', () => {
    expect(HINDSIGHT_MOMENTS).toBe(3);
    const { world, state } = idleBetweenRoomsGame();
    const { moments, refusals } = hindsight(world, state);
    expect(moments.map(({ at: start, loss }) => [start, loss])).toEqual([
      [16, 5],
      [52, 10],
      [129, 15],
    ]);
    expect(refusals).toEqual([]);
    const segments = hindsightSegments(world, state);
    for (const moment of moments) expect(segments).toContainEqual(moment);
    expect(at(moments, 0).advice).toStrictEqual({ action: act.service(1202), at: 16, next: 1202 });
  });

  it('forcedGame（ODD_PARAMS）：亏得多的在后（120 起等到 17:00），按时刻排时早的那段在前', () => {
    const { world, state } = forcedGame();
    const { moments } = hindsight(world, state);
    expect(moments.map(({ at: start, until }) => [start, until])).toEqual([
      [0, 100],
      [120, 480],
    ]);
    const [early, late] = moments;
    expect(late?.loss).toBeGreaterThan(early?.loss ?? Number.POSITIVE_INFINITY);
    expect((early?.loss ?? 0) + (late?.loss ?? 0)).toBe(scoredSettle(world, state).regret);
  });
});

describe('老手的走法比全知自己搜的计划早（钉住：在固定的种子里找）', () => {
  it('照老手做完：每段亏 0，遗憾值是 0；开工那一段全知的打算就是老手的第一步，不是自己搜的那份计划的', () => {
    const { world, state } = veteranFirstGame();
    const segments = hindsightSegments(world, state);
    expect(lossesOf(segments).every((loss) => loss === 0)).toBe(true);
    expect(scoredSettle(world, state).regret).toBe(0);
    const actions = state.log.map(({ action }) => action);
    expect(at(segments, 0).advice).toStrictEqual(adviceAlong(actions, 0));
    expect(at(segments, 0).advice).not.toStrictEqual(adviceAlong(oraclePlan(world, initial(world)).actions, 0));
  });

  it('照全知自己搜的计划做完：亏的加起来是比老手晚的分钟数，不是 0', () => {
    const { world, state: veteran } = veteranFirstGame();
    const { state } = followPlanGame(world);
    const late = score(world, state).equivalentFinish - score(world, veteran).equivalentFinish;
    expect(late).toBeGreaterThan(0);
    expect(totalLoss(hindsightSegments(world, state))).toBe(late);
    expect(scoredSettle(world, state).regret).toBe(late);
  });
});

/** 全知逐步重搜照做的一班，和它开工那份计划第一次分开的地方（第 segment 段的开头，日志的第 index 条）。 */
interface Divergence {
  readonly world: World;
  readonly final: State;
  /** 开工那份计划。 */
  readonly start: OraclePlan;
  readonly segment: number;
  readonly index: number;
  /** 分开那一刻的状态，和从它从头搜的计划（全知这一步做的就是它的第一个动作）。 */
  readonly state: State;
  readonly fresh: OraclePlan;
}

/** 在这么多个固定的种子里找（标准档，HAND_PARAMS：找得到找不到不跟着调参变）。 */
const DIVERGENCE_SEEDS = 60;

/**
 * 在固定的种子里找第一局满足 pick 的分开（文件开头第 8 条）：老手不比开工那份计划早（事后看从那一份算起）；分开的那一步不是等待；分开以前，每段开头从头搜的计划都正好是
 * 开工那份计划剩下的部分（那时用的是哪份计划没有歧义）；分开那一刻从头搜的计划和开工那份剩下的部分给的打算不一样
 * （用哪一份看得出来）。
 */
function findDivergence(pick: (fresh: Minute, start: Minute) => boolean): Divergence {
  for (let n = 0; n < DIVERGENCE_SEEDS; n++) {
    const world = generate(`hindsight-${n}`, HAND_PARAMS.standard);
    const start = oraclePlan(world, initial(world));
    const final = runShift(world, ORACLE_GHOST).final;
    const index = final.log.findIndex((logged, i) => {
      const planned = start.actions[i];
      return planned === undefined || actionKey(planned) !== actionKey(logged.action);
    });
    const starts = segmentStarts(final.log);
    const segment = starts.indexOf(index);
    // 分开的这一步不是等待：这一段就是全知改了主意做的那一个动作。
    if (index <= 0 || segment <= 0 || final.log[index]?.action.type === 'wait') continue;
    const states = statesAlong(world, final);
    const unambiguous = starts.slice(0, segment).every((from) => {
      const plan = oraclePlan(world, at(states, from));
      const rest = start.actions.slice(from);
      return plan.equivalentFinish === start.equivalentFinish && plan.actions.map(actionKey).join() === rest.map(actionKey).join();
    });
    if (!unambiguous) continue;
    const state = at(states, index);
    const fresh = oraclePlan(world, state);
    if (!pick(fresh.equivalentFinish, start.equivalentFinish)) continue;
    const freshAdvice = adviceAlong(fresh.actions, state.minute);
    const restAdvice = adviceAlong(start.actions.slice(index), state.minute);
    if (actionKey(freshAdvice.action) === actionKey(restAdvice.action) && freshAdvice.at === restAdvice.at) continue;
    if (scoredSettle(world, final).veteran.score.equivalentFinish < start.equivalentFinish) continue;
    return { world, final, start, segment, index, state, fresh };
  }
  throw new Error(`hindsight-0 到 hindsight-${DIVERGENCE_SEEDS - 1} 里找不到这样的一班：全知或者生成器变了，要换一批种子`);
}

describe('接着用上一段的计划（钉住：在固定的种子里找）', () => {
  it('全知自己改了主意、从头搜的计划比开工那份晚：事后看接着用开工那份，advice 是它接下来的打算；照着它做的前面几段都不亏', () => {
    const found = findDivergence((fresh, start) => fresh > start);
    // 前提：全知这一步做的是从头搜的计划的第一个动作，和开工那份计划接下来的不一样。
    expect(at(found.final.log, found.index).action).toStrictEqual(at(found.fresh.actions, 0));
    const segments = hindsightSegments(found.world, found.final);
    expect(at(segments, found.segment).advice).toStrictEqual(adviceAlong(found.start.actions.slice(found.index), found.state.minute));
    expect(lossesOf(segments.slice(0, found.segment)).every((loss) => loss === 0)).toBe(true);
    expect(totalLoss(segments)).toBe(Math.max(0, score(found.world, found.final).equivalentFinish - found.start.equivalentFinish));
  });

  it('从头搜的计划和开工那份一样早、打算不一样：用从头搜的（只有更早才接着用），advice 是它的打算', () => {
    const found = findDivergence((fresh, start) => fresh === start);
    const segments = hindsightSegments(found.world, found.final);
    expect(at(segments, found.segment).advice).toStrictEqual(adviceAlong(found.fresh.actions, found.state.minute));
    expect(lossesOf(segments.slice(0, found.segment + 1)).every((loss) => loss === 0)).toBe(true);
  });

  it('从头搜的计划比开工那份早：用从头搜的，advice 是它的打算', () => {
    const found = findDivergence((fresh, start) => fresh < start);
    const segments = hindsightSegments(found.world, found.final);
    expect(at(segments, found.segment).advice).toStrictEqual(adviceAlong(found.fresh.actions, found.state.minute));
    expect(lossesOf(segments.slice(0, found.segment + 1)).every((loss) => loss === 0)).toBe(true);
  });
});

describe('报错', () => {
  it('班次还没结束（开工时、中途、17:00 以后还没还车）：hindsight、hindsightSegments、hindsightProps 都抛事后看自己的报错', () => {
    const { world } = leadGame();
    const start = initial(world);
    const midway = play(world, start, act.call(), act.service(1307));
    const late = waitUntil(world, play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break()), world.params.shift.hardStop);
    for (const state of [start, midway, late]) {
      expect(state.ended).toBeNull();
      const message = '事后看：班次还没结束，收工还车以后才有';
      expect(errorOf(() => hindsight(world, state))).toBe(message);
      expect(errorOf(() => hindsightSegments(world, state))).toBe(message);
      expect(errorOf(() => hindsightProps(modelOf(world, state)))).toBe(message);
    }
  });

  it('先查结束：束宽改成 0、一搜计划就抛错的世界上，进行中抛的仍是事后看的那一句；结束以后才抛全知的报错', () => {
    const { world, state } = cleanGame();
    const broken: World = { ...world, params: { ...world.params, oracle: { beamWidth: 0 } } };
    expect(errorOf(() => oraclePlan(broken, initial(broken)))).toContain('束宽');
    expect(errorOf(() => hindsightSegments(broken, initial(broken)))).toBe('事后看：班次还没结束，收工还车以后才有');
    expect(errorOf(() => hindsightSegments(broken, state))).toContain('束宽');
  });

  it('state 不是从这个 world 走出来的：换一间房的脏乱（1201 灾难级），照日志重放都合法，结局晚了，抛事后看的报错', () => {
    const { state } = cleanGame();
    const other = controlledWorld({ 1201: stayover({ mess: 'disaster' }) });
    expect(errorOf(() => hindsightSegments(other, state))).toBe('事后看：照日志从开工重放，结局和传进来的状态对不上');
    expect(errorOf(() => hindsight(other, state))).toBe('事后看：照日志从开工重放，结局和传进来的状态对不上');
  });

  it('日志被改过：最后一次等待从 3 分钟改成 4 分钟，重放都合法，结局晚 1 分钟，抛事后看的报错', () => {
    const { world, state } = cleanGame();
    const index = state.log.findIndex((logged) => logged.action.type === 'wait' && logged.action.minutes === 3);
    expect(index).toBe(21);
    const tampered: State = {
      ...state,
      log: state.log.map((logged, i) => (i === index ? { ...logged, action: act.wait(4) } : logged)),
    };
    expect(score(world, tampered)).toStrictEqual(score(world, state));
    expect(errorOf(() => hindsightSegments(world, tampered))).toBe('事后看：照日志从开工重放，结局和传进来的状态对不上');
  });

  it('换一个种子生成的世界（同一档）：新手在 hs-a 上做完的一班交给 hs-b 和别的种子，都抛中文的报错', () => {
    const world = generate('hs-a', PARAMS.standard);
    const final = runShift(world, NOVICE_GHOST).final;
    for (const seed of ['hs-b', 'hs-c', 'hs-d']) {
      expect(errorOf(() => hindsight(generate(seed, PARAMS.standard), final))).toMatch(CHINESE);
    }
  });

  it('房间对不上（ODD_PARAMS 的终态交给标准档的世界）：抛 score 的报错', () => {
    const odd = forcedGame();
    const { world } = leadGame();
    expect(errorOf(() => hindsightSegments(world, odd.state))).toBe('score: state 和 world 的房间对不上');
  });
});

describe('sameAction', () => {
  it('打扫：房号相同才相同', () => {
    expect(sameAction(act.service(1201), act.service(1201))).toBe(true);
    expect(sameAction(act.service(1201), act.service(1202))).toBe(false);
  });

  it('等待：分钟数相同才相同', () => {
    expect(sameAction(act.wait(5), act.wait(5))).toBe(true);
    expect(sameAction(act.wait(5), act.wait(3))).toBe(false);
  });

  it('回应：选项相同才相同', () => {
    expect(sameAction(act.respond('a'), act.respond('a'))).toBe(true);
    expect(sameAction(act.respond('a'), act.respond('b'))).toBe(false);
  });

  it('补货、打电话、休息、收工：类型相同就相同', () => {
    for (const make of [act.restock, act.call, act.break, act.finish]) expect(sameAction(make(), make())).toBe(true);
  });

  it('类型不同一律不同，两个方向都查', () => {
    const all = [act.service(1201), act.wait(5), act.respond('a'), act.restock(), act.call(), act.break(), act.finish()];
    all.forEach((a, i) => {
      all.forEach((b, j) => {
        expect(sameAction(a, b), `${actionKey(a)} 和 ${actionKey(b)}`).toBe(i === j);
      });
    });
  });
});

describe('hindsightProps', () => {
  it('班次结束以后就是 hindsight(world, state) 的结果', () => {
    for (const { world, state } of [refusedThenWaitGame(), idleBetweenRoomsGame()]) {
      expect(hindsightProps(modelOf(world, state))).toStrictEqual(hindsight(world, state));
    }
  });
});

describe('纯函数', () => {
  it('深度冻结的 world 和 state 照样算，结果和没冻结时相同；同样的输入两次结果相同', () => {
    const plain = loseThenGainGame();
    const expected = hindsightSegments(plain.world, plain.state);
    expect(hindsightSegments(plain.world, plain.state)).toStrictEqual(expected);
    const frozen = loseThenGainGame();
    expect(hindsightSegments(deepFreeze(frozen.world), deepFreeze(frozen.state))).toStrictEqual(expected);
    expect(hindsight(frozen.world, frozen.state)).toStrictEqual(hindsight(plain.world, plain.state));
  });

  it('不修改传入的 world 和 state：算之前和之后的 JSON 相同', () => {
    for (const { world, state } of [refusedThenWaitGame(), dndGame(), forcedGame()]) {
      const before = JSON.stringify({ world, state });
      hindsight(world, state);
      expect(JSON.stringify({ world, state })).toBe(before);
    }
  });

  it('事后看里没有种子', () => {
    const world = controlledWorld({ 1201: stayover() }, { seed: 'ui-hindsight-seed-7f3a' });
    const state = play(world, waitUntil(world, play(world, initial(world), act.service(1201)), 150), act.break(), act.finish());
    const result = { segments: hindsightSegments(world, state), hindsight: hindsight(world, state) };
    expect(result.hindsight.moments.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain('ui-hindsight-seed-7f3a');
  });
});
