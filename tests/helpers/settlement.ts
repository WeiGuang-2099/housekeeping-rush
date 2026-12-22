/**
 * 结算的测试用的受控局面：每个函数返回 { world, state }，state 是你结束时的状态，由 initial 加一串合法动作推出来
 * （催房时限阶段 0 走不到，由用到的测试用 withRush 直接写进状态）。tests/ui-settlement.test.ts、
 * tests/ui-settlement-render.test.tsx 和 tests/ui-language.test.tsx 共用。
 *
 * 标准档的数值：门位间步行 1 分钟，电梯 4 分钟，退房房 30 分钟（灾难 48），续住房和请勿打扰房 15 分钟，打电话 2 分钟（HAND_PARAMS），
 * 敲门被拒 1 分钟，休息 30 分钟，还车 5 分钟，等一次最多 5 分钟，回来时间按 15 分钟向上取整；10:30 是 120，17:00 是 510。
 * 服务间是 12 楼门位 0。受控世界里没写到的房间都是整班不摘牌的请勿打扰房（tests/helpers/world.ts）：不能打扫、不挡收工，
 * 也不算没做完。每个局面在途中用 expect 核对关键的时刻，规则或数值变了在这里先失败，免得后面的断言照着错的局面算。
 * 新手和老手的走法不在这里写死，测试从 runShift 算（NOVICE_GHOST、VETERAN_GHOST）。
 * 每个局面都是生成规则造得出来的：老手和今天那班车要按已知的事抽样（src/policies/sampling.ts），线索和几点出门对不上的世界抽不到，
 * 会抛错。所以客人几点出门的房间，线索照公开的时段给（1203 在 100 出门，写成家庭；1208 在 210 出门，写成长住）。
 * endingMessages 是经 reducer（src/ui/shift.ts）的消息做完一班的写法，reducer 和 App 的测试用。
 * scoredSettle、asScored 把结算收窄到有成绩的那一种（事件进界面以后 Settlement 分有成绩和判负两种，这里的局面都没有事件，
 * 都有成绩），判负的抛错。
 */

import { expect } from 'vitest';
import {
  generate,
  initial,
  PARAMS,
  runShift,
  score,
  type Action,
  type Ghost,
  type Params,
  type State,
  type World,
} from '../../src/engine';
import { novice } from '../../src/policies/novice';
import { oracle, oraclePlan } from '../../src/policies/oracle';
import { veteran } from '../../src/policies/veteran';
import { settle, type ScoredSettlement, type Settlement } from '../../src/ui/settlement';
import type { ShiftMessage } from '../../src/ui/shift';
import { act, last, play, progress, waitUntil } from './drive';
import { ODD_PARAMS } from './params';
import { controlledWorld, departure, dnd, stayover } from './world';

/** 一个局面：世界和你结束时的状态。 */
export interface Game {
  readonly world: World;
  readonly state: State;
}

/** 新手幽灵，和 src/ui/settlement.ts 里的一样经 runShift 驱动。 */
export const NOVICE_GHOST: Ghost = { kind: 'view', policy: novice };
/** 老手幽灵，同上。每走一步要抽样推演，一班几十毫秒。 */
export const VETERAN_GHOST: Ghost = { kind: 'view', policy: veteran };

/**
 * 你比新手早：1201 续住房，1307 退房房带 40（09:10）的贵宾时限。
 * 你先打电话（2 分挂断，标记 1307），去 1307（走 8 分钟，10 分到，40 分做完，恰好赶上时限），再去 1201（走 9 分钟，
 * 49 分到，64 分做完）；在 {12, 1} 等到 119（55 分钟），走 1 分钟回服务间，120 到 150 休息，收工，155 还完车，
 * 一共走了 18 分钟。新手照它的规则先做近的 1201（1 分到，16 分做完），再打电话、去 1307（27 分到，57 分做完），贵宾超时。
 */
export function leadGame(): Game {
  const world = controlledWorld({ 1201: stayover(), 1307: departure({ vipDeadline: 40 }) });
  let state = play(world, initial(world), act.call(), act.service(1307));
  expect(last(state)).toMatchObject({ start: 2, end: 40, walk: 8 });
  expect(progress(state, 1307).doneAt).toBe(40);
  state = play(world, state, act.service(1201));
  expect(last(state)).toMatchObject({ start: 40, end: 64, walk: 9 });
  state = play(world, waitUntil(world, state, 119), act.break(), act.finish());
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(155);
  return { world, state };
}

/** 和新手一样：leadGame 的世界，你照新手（runShift 给出的动作）一步一步做。 */
export function evenGame(): Game {
  const { world } = leadGame();
  const { actions } = runShift(world, NOVICE_GHOST);
  return { world, state: play(world, initial(world), ...actions) };
}

/**
 * 比新手晚 5 分钟：照新手做，只在最后的收工前多等 5 分钟。新手最后两步是打电话（问还不知道摘牌的请勿打扰房）和收工，
 * 等待插在两者之间，人在服务间，等待什么也看不到，成绩只差还车晚了 5 分钟。
 */
export function behindGame(): Game {
  const { world } = leadGame();
  const { actions } = runShift(world, NOVICE_GHOST);
  expect(actions.slice(-2)).toEqual([act.call(), act.finish()]);
  return { world, state: play(world, initial(world), ...actions.slice(0, -1), act.wait(5), act.finish()) };
}

/**
 * 强制下班（ODD_PARAMS：10:10 起能休息，休息 20 分钟，17:00 是 480，还车 7 分钟，服务间是 5 楼门位 0）：
 * 301 退房房带 250 的贵宾时限，302 续住房。你在服务间等到 100，休息到 120，再等到 480，收工，487 还完车，一步没走：
 * 301 贵宾超时，301、302 都没做完。新手这一局只有两间要做，17:00 前自己收工，没有罚时。
 */
export function forcedGame(): Game {
  const world = controlledWorld({ 301: departure({ vipDeadline: 250 }), 302: stayover() }, { params: ODD_PARAMS });
  let state = play(world, waitUntil(world, initial(world), 100), act.break());
  expect(last(state)).toMatchObject({ start: 100, end: 120, walk: 0 });
  state = play(world, waitUntil(world, state, 480), act.finish());
  expect(state.ended).toBe('hardStop');
  expect(state.minute).toBe(487);
  return { world, state };
}

/**
 * 做到 17:00 停下（照 tests/score.test.ts 的 twoDeparturesHardStop，不带贵宾时限）：1201 是灾难级退房房（48 分钟），
 * 1203 是退房房。你打电话，等到 120 休息，等到 500 去 1201（501 到），做了 9 分钟，510 截断，走 1 分钟回去，516 还完车。
 */
export function cutGame(): Game {
  const world = controlledWorld({ 1201: departure({ mess: 'disaster' }), 1203: departure() });
  let state = play(world, initial(world), act.call());
  state = play(world, waitUntil(world, state, 120), act.break());
  state = play(world, waitUntil(world, state, 500), act.service(1201));
  expect(last(state).outcome).toEqual({ type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' });
  expect(last(state)).toMatchObject({ start: 500, end: 510, walk: 1 });
  state = play(world, state, act.finish());
  expect(state.ended).toBe('hardStop');
  expect(state.minute).toBe(516);
  return { world, state };
}

/**
 * 做到 17:00 停下（ODD_PARAMS：17:00 是 480，也就是 16:30；灾难级退房房 40 × 1.5 = 60 分钟，打电话 4 分钟，敲门 2 分钟，
 * 等一次最多 4 分钟，还车 7 分钟，5 楼门位 0 到 3 楼门位 1 走 5 分钟）：只有 301 一间灾难级退房房。你打电话，等到 100
 * 休息到 120，等到 470 去 301（475 到），做了 5 分钟，480 截断，走 5 分钟回去，492 还完车。你只有这一个结，而且是截断的。
 */
export function oddCutGame(): Game {
  const world = controlledWorld({ 301: departure({ mess: 'disaster' }) }, { params: ODD_PARAMS });
  let state = play(world, initial(world), act.call());
  state = play(world, waitUntil(world, state, 100), act.break());
  state = play(world, waitUntil(world, state, 470), act.service(301));
  expect(last(state).outcome).toEqual({ type: 'interrupted', room: 301, workDone: 5, reason: 'hardStop' });
  expect(last(state)).toMatchObject({ start: 470, end: 480, walk: 5 });
  state = play(world, state, act.finish());
  expect(state.ended).toBe('hardStop');
  expect(state.minute).toBe(492);
  return { world, state };
}

/**
 * 敲门被拒：1203 续住房（12 楼门位 2，上排），客人 100 才出门。你先去 1203（走 2 分钟，2 分到门口），敲门被拒，客人说
 * 105（10:15）以后再来；在门口等到 105 再做，120 做完；回服务间（走 2 分钟）122 开始休息，152 休息完，收工，157 还完车。
 */
export function refusedGame(): Game {
  const world = controlledWorld({ 1203: stayover({ clue: 'family', availableFrom: 100 }) });
  let state = play(world, initial(world), act.service(1203));
  expect(last(state).outcome).toEqual({ type: 'knockRefused', room: 1203, comeBackAt: 105 });
  expect(last(state)).toMatchObject({ start: 0, end: 3, walk: 2 });
  state = play(world, waitUntil(world, state, 105), act.service(1203));
  expect(progress(state, 1203).doneAt).toBe(120);
  state = play(world, state, act.break(), act.finish());
  expect(state.log[state.log.length - 2]).toMatchObject({ start: 120, end: 152, walk: 2 });
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(157);
  return { world, state };
}

/**
 * 你一次都没等：12 楼的 8 间续住房一间接一间做（1201、1202 在门位 1，往右每个门位两间），124 做完 1208，走 4 分钟回服务间，
 * 128 开始休息，158 休息完，收工，163 还完车。布草正好用完 8 份。
 */
export function busyGame(): Game {
  const rooms = [1201, 1202, 1203, 1204, 1205, 1206, 1207, 1208];
  const world = controlledWorld(Object.fromEntries(rooms.map((room) => [room, stayover()])));
  let state = play(world, initial(world), ...rooms.map((room) => act.service(room)));
  expect(progress(state, 1208).doneAt).toBe(124);
  state = play(world, state, act.break(), act.finish());
  expect(state.log.some((entry) => entry.outcome.type === 'waited')).toBe(false);
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(163);
  return { world, state };
}

/** 两边都没有罚时：1201 续住房。你做 1201（16 做完），在门口等到 119，休息，收工，155 还完车。 */
export function cleanGame(): Game {
  const world = controlledWorld({ 1201: stayover() });
  let state = play(world, initial(world), act.service(1201));
  expect(progress(state, 1201).doneAt).toBe(16);
  state = play(world, waitUntil(world, state, 119), act.break(), act.finish());
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(155);
  return { world, state };
}

/**
 * 请勿打扰房按真相算：1201 续住房，1207 请勿打扰房（12 楼门位 4）在 200 摘牌。你 1201 在 16 做完，在门位 1 等到 119，
 * 120 到 150 休息，在服务间等到 200 收工，205 还完车。你一直没到 1207 的门位 4，也没打电话，不知道它在 200 摘牌；
 * 收工时刻 200 不早于摘牌，算没做完（同 tests/score.test.ts"请勿打扰房按真相算"的第一条）。
 * 新手隔一次等待打一次电话，200 挂断的那一通得知摘牌，去做完了 1207。
 */
export function dndGame(): Game {
  const world = controlledWorld({ 1201: stayover(), 1207: dnd({ dndLiftsAt: 200 }) });
  let state = play(world, initial(world), act.service(1201));
  state = play(world, waitUntil(world, state, 119), act.break());
  state = play(world, waitUntil(world, state, 200), act.finish());
  expect(progress(state, 1207)).toMatchObject({ doneAt: null, dndLiftKnown: false });
  expect(last(state)).toMatchObject({ start: 200, end: 205 });
  expect(state.ended).toBe('returned');
  return { world, state };
}

/**
 * 经 reducer 的消息从开工做完一班：在服务间等到 10:30（breakEarliest），休息，等到 17:00（hardStop），收工还车
 * （强制下班）。每个动作是一对消息：select 再 confirm。只适用于刚开的一班（08:30，人在服务间，还没休息）：
 * 在服务间等待什么也看不到，休息不用走路。
 */
export function endingMessages(params: Params): ShiftMessage[] {
  const messages: ShiftMessage[] = [];
  const confirm = (action: Action): void => {
    messages.push({ type: 'select', action }, { type: 'confirm' });
  };
  let minute = 0;
  const waitUntil = (target: number): void => {
    while (minute < target) {
      const minutes = Math.min(params.waitStepMinutes, target - minute);
      confirm(act.wait(minutes));
      minute += minutes;
    }
  };
  waitUntil(params.shift.breakEarliest);
  confirm(act.break());
  minute += params.shift.breakMinutes;
  waitUntil(params.shift.hardStop);
  confirm(act.finish());
  return messages;
}

// ---------------------------------------------------------------------------
// 关口以后的第 2 批（结算加全知和事后看）用的局面和小工具：tests/ui-settlement.test.ts、tests/ui-hindsight.test.ts 和
// tests/ui-hindsight.property.test.ts 共用。全知的计划和成绩不在这里写死，测试从 oraclePlan 算；局面说明里写到的全知
// 的走法，是写这些局面时核对过的样子，用来解释为什么你比全知早或晚。
// ---------------------------------------------------------------------------

/**
 * 全知幽灵：每一步从这一刻从头搜一份计划，做它的第一个动作，经 runShift 驱动（同 tests/ui-settlement.property.test.tsx）。
 * 结算页的全知是开工搜的那一份计划照做，新手或者老手的走法更早时用那一份（src/ui/settlement.ts 开头），不是这一个。
 */
export const ORACLE_GHOST: Ghost = { kind: 'oracle', policy: oracle };

/** 从开工照全知那一份计划（oraclePlan(world, initial(world))）一步不差地做完。 */
export function followPlanGame(world: World): Game {
  const state = play(world, initial(world), ...oraclePlan(world, initial(world)).actions);
  expect(state.ended).not.toBeNull();
  return { world, state };
}

/** 老手的走法比全知自己搜的计划早的一班：世界，和老手做完的状态。 */
let earlierVeteran: Game | null = null;

/** 在这么多个固定的种子里找（标准档）。 */
const VETERAN_SEEDS = 60;

/**
 * 全知是近似的，偶尔不如老手：老手的走法比它从开工搜的计划还早的一班，而且第一步做的就不一样（看得出用的是哪一份）。在固定的种子
 * settle-0、settle-1……里找头一个，找不到就抛错：说明老手、全知或者生成器变了，要换一批种子。找一次要一两秒，记下来给后面用。
 */
export function veteranFirstGame(): Game {
  if (earlierVeteran !== null) return earlierVeteran;
  for (let n = 0; n < VETERAN_SEEDS; n++) {
    const world = generate(`settle-${n}`, PARAMS.standard);
    const { actions, final } = runShift(world, VETERAN_GHOST);
    const plan = oraclePlan(world, initial(world));
    if (score(world, final).equivalentFinish >= plan.equivalentFinish) continue;
    if (JSON.stringify(actions[0]) === JSON.stringify(plan.actions[0])) continue;
    earlierVeteran = { world, state: final };
    return earlierVeteran;
  }
  throw new Error(`测试：settle-0 到 settle-${VETERAN_SEEDS - 1} 里没有老手比全知的计划早的一班，要换一批种子`);
}

/**
 * 什么也不做：在服务间等到 10:30（breakEarliest）休息，再等到 17:00（hardStop）收工还车（强制下班），一步没走。
 * 在服务间等待什么也看不到，休息也不用走路，任何受控世界都能这样做完一班。
 */
export function idleGame(world: World): Game {
  const { shift } = world.params;
  let state = play(world, waitUntil(world, initial(world), shift.breakEarliest), act.break());
  state = play(world, waitUntil(world, state, shift.hardStop), act.finish());
  expect(state.ended).toBe('hardStop');
  expect(state.minute).toBe(shift.hardStop + shift.returnCartMinutes);
  return { world, state };
}

/** beatOracleGame 的世界：1207 请勿打扰房（12 楼门位 4）在 200 摘牌，1208 续住房（同一门位），客人 210 才出门。 */
function beatOracleWorld(extra: Parameters<typeof controlledWorld>[0] = {}): World {
  return controlledWorld({ 1207: dnd({ dndLiftsAt: 200 }), 1208: stayover({ clue: 'longStay', availableFrom: 210 }), ...extra });
}

/**
 * 你在服务间等到 120 休息完（150）以后的走法：去敲 1208（走 4 分钟，154 到门口），被拒，客人说 210 以后再来；人留在门位 4，
 * 等到 200，等待结束时看到 1207 摘牌，原地做 1207（215 做完），再做 1208（230 做完）。
 */
function knockAndWatch(world: World, rested: State): State {
  let state = play(world, rested, act.service(1208));
  expect(last(state).outcome).toEqual({ type: 'knockRefused', room: 1208, comeBackAt: 210 });
  expect(last(state)).toMatchObject({ start: 150, end: 155, walk: 4 });
  state = waitUntil(world, state, 200);
  expect(progress(state, 1207).dndLiftKnown).toBe(true);
  state = play(world, state, act.service(1207), act.service(1208));
  expect(progress(state, 1207).doneAt).toBe(215);
  expect(progress(state, 1208).doneAt).toBe(230);
  return state;
}

/**
 * 你比全知早 4 分钟（beatOracleWorld）：在服务间等到 120，休息到 150，照 knockAndWatch 做完两间（230），收工，走 4 分钟回去，
 * 239 还完车，没有罚时。全知不敲会被拒的门（src/policies/oracle.ts 文件开头第 6 条的近似），人到不了门位 4 等摘牌，
 * 只能 200 挂断电话再走过去：204 到 219 做 1207，234 做完 1208，243 还完车。老手和新手在这个世界里都比 243 晚
 * （tests/ui-settlement.test.ts 核对），所以结算页的全知就是这一份计划。
 */
export function beatOracleGame(): Game {
  const world = beatOracleWorld();
  const rested = play(world, waitUntil(world, initial(world), 120), act.break());
  const state = play(world, knockAndWatch(world, rested), act.finish());
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(239);
  return { world, state };
}

/** 先赚后亏：beatOracleGame 的走法，只在做完 1208（230）以后原地多等到 250 再收工，259 还完车。 */
export function gainThenLoseGame(): Game {
  const world = beatOracleWorld();
  const rested = play(world, waitUntil(world, initial(world), 120), act.break());
  const state = play(world, waitUntil(world, knockAndWatch(world, rested), 250), act.finish());
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(259);
  return { world, state };
}

/**
 * 先亏后赚：beatOracleWorld 加上 1301 退房房（13 楼门位 1，开工前已退），贵宾时限 60（09:30）。你在服务间等到 40 才打电话
 * （42 挂断），走 5 分钟去 1301，47 到 77 做完，贵宾超时；在 1301 门口等到 115，走回服务间，120 休息到 150；之后照
 * knockAndWatch 做完两间，收工，239 还完车，等效下班时间 239 加贵宾超时的 30 分钟，269。
 * 全知开工就打电话去做 1301（37 做完），之后和 beatOracleGame 里的全知一样，243 还完车。
 */
export function loseThenGainGame(): Game {
  const world = beatOracleWorld({ 1301: departure({ vipDeadline: 60 }) });
  let state = play(world, waitUntil(world, initial(world), 40), act.call(), act.service(1301));
  expect(last(state)).toMatchObject({ start: 42, end: 77, walk: 5 });
  state = play(world, waitUntil(world, state, 115), act.break());
  expect(last(state)).toMatchObject({ start: 115, end: 150, walk: 5 });
  state = play(world, knockAndWatch(world, state), act.finish());
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(239);
  return { world, state };
}

/**
 * 中间原地等了四回：busyGame 的 8 间续住房照原来的顺序一间接一间做，做完 1201 等 5 分钟，做完 1203 等 10 分钟（两次），
 * 做完 1205 等 5 分钟，做完 1207 等 15 分钟（三次）。房间都在，等的每一分钟都把后面的事往后推，一共晚 35 分钟：
 * 159 做完 1208，走 4 分钟回服务间休息到 193，收工，198 还完车（busyGame 是 163）。
 */
export function idleBetweenRoomsGame(): Game {
  const world = busyGame().world;
  const state = play(
    world,
    initial(world),
    act.service(1201),
    act.wait(5),
    act.service(1202),
    act.service(1203),
    act.wait(5),
    act.wait(5),
    act.service(1204),
    act.service(1205),
    act.wait(5),
    act.service(1206),
    act.service(1207),
    act.wait(5),
    act.wait(5),
    act.wait(5),
    act.service(1208),
    act.break(),
    act.finish(),
  );
  expect(progress(state, 1208).doneAt).toBe(159);
  expect(state.ended).toBe('returned');
  expect(state.minute).toBe(198);
  return { world, state };
}

/** 敲门被拒以后还多等了：refusedGame 的走法，休息完（152）在服务间多等 5 分钟再收工，162 还完车。 */
export function refusedThenWaitGame(): Game {
  const { world, state: refused } = refusedGame();
  const state = play(world, initial(world), ...refused.log.slice(0, -1).map((entry) => entry.action), act.wait(5), act.finish());
  expect(last(state)).toMatchObject({ start: 157, end: 162 });
  expect(state.ended).toBe('returned');
  return { world, state };
}

/** 从开工照 state 的日志重放：第 k 项是第 k 个动作之前的状态，最后一项是做完的状态（apply 校验每个动作合法）。 */
export function statesAlong(world: World, state: State): State[] {
  const states = [initial(world)];
  for (const entry of state.log) {
    const before = states[states.length - 1];
    if (before === undefined) throw new Error('statesAlong：没有起始状态');
    states.push(play(world, before, entry.action));
  }
  return states;
}

/** 结算收窄到有成绩的那一种（文件开头）；判负的抛错。 */
export function asScored(settlement: Settlement): ScoredSettlement {
  if (settlement.kind !== 'scored') throw new Error('测试：这一班判负了，没有成绩');
  return settlement;
}

/** settle 的结果收窄到有成绩的那一种（文件开头）：班次还没结束时照样是 settle 的报错，判负的抛错。 */
export function scoredSettle(world: World, state: State): ScoredSettlement {
  return asScored(settle(world, state));
}
