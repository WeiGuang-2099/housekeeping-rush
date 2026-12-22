/**
 * 全知（src/policies/oracle.ts）的单元测试。性质测试（契约、计划和规则一致、不差于新手、数值从 params 读）见
 * oracle.property.test.ts。
 *
 * 每个用例用受控世界写明几间房，起始状态由 initial 加一串合法动作推出来（催房时限的两例和待回应事件的一例除外，用例里有说明）。
 * 没写到的房间是整班不摘牌的请勿打扰房（见 tests/helpers/world.ts）：永远不能做，也不算未完成，全知的计划里没有它们。
 * 交给全知的是深度冻结的 world 和 state，和共用驱动函数 runShift（src/engine/drive.ts）约定的一样。
 *
 * 开工后休息要等到 10:30，房间少的时候整班的下班时刻全由休息决定，早几分钟晚几分钟都一样。为了让每一分钟都算数，
 * 不少用例先原地等到 10:30、在服务间休息到 11:00（150），再从这个局面交给全知：它不用再休息，成绩直接取决于后面每一步。
 *
 * 标准档的几何：12 楼 1201 到 1208 在门位 1 到 4（每两间一个门位），13 楼 1301 到 1307 在门位 1 到 4；
 * 服务间是 12 楼门位 0。同层每个门位 1 分钟，跨层先走到门位 0，乘电梯 4 分钟。打扫分钟：退房房 30，续住房和请勿打扰房 15
 * （普通脏乱，灾难档乘 1.6）；退房房要 2 份布草，续住房 1 份。打电话 2 分钟（HAND_PARAMS），补货和收工还车是走回服务间再加 5 分钟，
 * 休息是走回服务间再加 30 分钟，每次最多等 5 分钟。时刻从 08:30 起算：120 是 10:30，150 是 11:00，360 是 14:30，510 是 17:00。
 *
 * "全知：事件"一组的受控世界还写明掷好的事件（controlledWorld 的 events），全知事先都知道（src/policies/oracle.ts 开头第 8 条）。
 * 事件的分钟数（标准档）：淋浴声 1 分钟、20 分钟以后才能再来；客人说请稍后再来，30 分钟以后才能再来；前台催房的时限是催的时刻
 * 加 75 分钟（几个催房的用例换成 45 分钟，见 RUSH45）；加送毛巾停 2 分钟、给 1 份布草；报修 2 分钟；失物登记 3 分钟，贵重的 5 分钟（HAND_PARAMS）；拒绝冒充者 1 分钟。
 * 每个用例都用 apply 照做计划，成绩必须和计划给出的相同；还要确认计划来自束搜索：模型推演错了、算出来的成绩偏大时，
 * 新手的走法会顶替它（oracle.ts 开头第 5 条），错就被盖住了。
 */

import { describe, expect, it } from 'vitest';
import { generate } from '../src/engine/generate';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { apply, initial, properResponse } from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, EventRecord, LogEntry, RoomId, Score, State, World } from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { oracle, oraclePlan, type OraclePlan } from '../src/policies/oracle';
import { act, errorOf, last, play, progress, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover } from './helpers/world';

/** 中文字符，用来确认报错消息是中文。 */
const CHINESE = /[一-鿿]/;

/** 交给全知的和驱动函数约定的一样：world 和 state，都深度冻结。 */
function decide(world: World, state: State): Action {
  return oracle(deepFreeze(world), deepFreeze(state));
}

function planOf(world: World, state: State): OraclePlan {
  return oraclePlan(deepFreeze(world), deepFreeze(state));
}

/** 照计划的全部动作执行（apply 会校验每个动作合法），返回结束时的状态和计划里新增的日志。 */
function replay(world: World, state: State, plan: OraclePlan): { final: State; entries: LogEntry[] } {
  const final = play(world, state, ...plan.actions);
  return { final, entries: final.log.slice(state.log.length) };
}

/** 新手从 state 起做到收工的成绩：每一步交给它深度冻结的 View 和 world.params。 */
function noviceScore(world: World, state: State): Score {
  let current = state;
  while (current.ended === null) current = apply(world, current, novice(deepFreeze(observe(world, current)), world.params));
  return score(world, current);
}

/** 开工后原地等到 10:30，在服务间休息到 11:00（150）。 */
function afterBreak(world: World): State {
  return play(world, waitUntil(world, initial(world), 120), act.break());
}

/** 计划里的动作类型，按顺序。 */
function typesOf(plan: OraclePlan): Action['type'][] {
  return plan.actions.map((action) => action.type);
}

/** 计划开头连续的等待加起来的分钟数。 */
function leadingWait(plan: OraclePlan): number {
  let total = 0;
  for (const action of plan.actions) {
    if (action.type !== 'wait') break;
    total += action.minutes;
  }
  return total;
}

describe('全知：打电话', () => {
  it('掐着退房的时刻打电话：09:28 打、09:30 挂断正好标记已退，赶上贵宾时限；新手的电话晚了几分钟，贵宾超时', () => {
    // 1201 在 60（09:30）退房，贵宾时限 91：挂断不早于 60 才标记，走 1 分钟、打扫 30 分钟，60 挂断正好 91 做完。
    // 早一分钟打（59 挂断）标记不上，晚一分钟打就超时。之后原地等到走回服务间正好 10:30，休息到 150，收工 155。
    const world = controlledWorld({ 1201: departure({ availableFrom: 60, vipDeadline: 91 }) });
    const start = initial(world);
    const plan = planOf(world, start);
    expect(leadingWait(plan)).toBe(58);
    expect(plan.actions.every((action) => action.type !== 'wait' || action.minutes <= 5)).toBe(true);
    const { final, entries } = replay(world, start, plan);
    const call = entries.find((entry) => entry.action.type === 'call');
    expect(call?.start).toBe(58);
    expect(call?.end).toBe(60);
    expect(call?.outcome).toStrictEqual({ type: 'called', newlyDeparted: [1201], newlyLifted: [] });
    expect(progress(final, 1201).doneAt).toBe(91);
    expect(score(world, final)).toMatchObject({ equivalentFinish: 155, penalties: { vipLate: 0, rushLate: 0, unfinished: 0 } });
    expect(plan.equivalentFinish).toBe(155);
    // 第一步：等一档。
    expect(decide(world, start)).toStrictEqual(act.wait(5));
    // 新手没房可做就隔一次等待打一次电话，63 才打出已退，贵宾超时。
    expect(noviceScore(world, start).penalties.vipLate).toBe(30);
  });

  it('ODD_PARAMS：打电话 4 分钟、每次最多等 4 分钟，都从 params 读：57 打、61 挂断', () => {
    // 501 在 5 楼门位 1，从服务间（5 楼门位 0）走 2 分钟；退房房普通脏乱 40 × 1.25 = 50 分钟。
    // 61 挂断，63 到门口，113 做完，正好赶上时限 113。之后走回服务间 115（不早于 100）休息 20 分钟，收工还车 7 分钟。
    const world = controlledWorld({ 501: departure({ availableFrom: 61, vipDeadline: 113 }) }, { params: ODD_PARAMS });
    const start = initial(world);
    const plan = planOf(world, start);
    expect(leadingWait(plan)).toBe(57);
    expect(plan.actions.every((action) => action.type !== 'wait' || action.minutes <= 4)).toBe(true);
    const { final, entries } = replay(world, start, plan);
    const call = entries.find((entry) => entry.action.type === 'call');
    expect([call?.start, call?.end]).toStrictEqual([57, 61]);
    expect(progress(final, 501).doneAt).toBe(113);
    expect(plan.equivalentFinish).toBe(142);
    expect(score(world, final).equivalentFinish).toBe(142);
  });

  it('一通电话只标记挂断以前退房的退房房：1201 在 60、1202 在 100 退房，分两次打，各掐在退房的时刻', () => {
    // 58 打、60 挂断标记 1201，61 到 91 做完；原地等到 98 再打，100 挂断标记 1202，接着做到 130（同一门位）；
    // 走回服务间 131 休息到 161，收工 166。等到 98 打一次电话把两间都标记，要到 197。
    const world = controlledWorld({ 1201: departure({ availableFrom: 60 }), 1202: departure({ availableFrom: 100 }) });
    const start = initial(world);
    const plan = planOf(world, start);
    const { final, entries } = replay(world, start, plan);
    const calls = entries.filter((entry) => entry.action.type === 'call');
    expect(calls.map((entry) => [entry.start, entry.end])).toStrictEqual([
      [58, 60],
      [98, 100],
    ]);
    expect(calls.map((entry) => entry.outcome)).toStrictEqual([
      { type: 'called', newlyDeparted: [1201], newlyLifted: [] },
      { type: 'called', newlyDeparted: [1202], newlyLifted: [] },
    ]);
    expect(plan.equivalentFinish).toBe(166);
    expect(score(world, final).equivalentFinish).toBe(166);
  });

  it('路过、停留时看到了摘牌就不再打电话：做完同一门位的 1203 时看到 1204 已摘牌，接着做 1204', () => {
    // 11:00 从服务间出发。1203 是灾难档的续住房（24 分钟），152 到门口，176 做完；1204 是同一门位的请勿打扰房，170 摘牌，
    // 1203 做完时在门口看一眼就知道了，接着做（191），收工：走 2 分钟加 5 分钟，198。
    // 先打电话问 1204 要等到 168 才问得出来，两间都做完要 211，晚得多。
    const world = controlledWorld({ 1203: stayover({ mess: 'disaster' }), 1204: dnd({ dndLiftsAt: 170 }) });
    const state = afterBreak(world);
    expect(state.minute).toBe(150);
    const plan = planOf(world, state);
    expect(typesOf(plan)).not.toContain('call');
    expect(plan.actions).toStrictEqual([act.service(1203), act.service(1204), act.finish()]);
    const { final, entries } = replay(world, state, plan);
    expect(entries[0]?.noticedLifted).toStrictEqual([1204]);
    expect(plan.equivalentFinish).toBe(198);
    expect(score(world, final).equivalentFinish).toBe(198);
  });

  it('步行途中路过时看到摘牌：从服务间去门位 4 的路上经过门位 2，看到 1203 早已摘牌，回头做它，不用打电话', () => {
    // 11:00 从服务间出发去 1207（门位 4），152 经过门位 2，1203 在 100 就摘了牌，就此得知。1207 在 169 做完，
    // 回到门位 2 做 1203（171 到 186），收工走 2 分钟加 5 分钟，193。先打电话问 1203 再做两间是 195。
    const world = controlledWorld({ 1203: dnd({ dndLiftsAt: 100 }), 1207: stayover() });
    const state = afterBreak(world);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.service(1207), act.service(1203), act.finish()]);
    const { entries } = replay(world, state, plan);
    expect(entries[0]?.noticedLifted).toStrictEqual([1203]);
    expect(plan.equivalentFinish).toBe(193);
  });

  it('站在请勿打扰房的门位上：原地等 1 分钟看到摘牌，比打电话早 1 分钟', () => {
    // 同上，只是 1204 在 177 摘牌：1203 在 176 做完时还挂着牌。原地等到 177，等待结束时看到摘牌，177 开始做 1204，192 做完；
    // 再去门位 4 的 1207（客人 190 出门），194 到，209 做完，收工走 4 分钟加 5 分钟，218。打电话要 176 打、178 挂断，晚 1 分钟。
    // 1207 让全知走不了：只有 1203、1204 两间时，176 做完 1203 就收工最好，那时 1204 还没摘牌，不算未完成。
    const world = controlledWorld({
      1203: stayover({ mess: 'disaster' }),
      1204: dnd({ dndLiftsAt: 177 }),
      1207: stayover({ availableFrom: 190 }),
    });
    const state = afterBreak(world);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([
      act.service(1203),
      act.wait(1),
      act.service(1204),
      act.service(1207),
      act.finish(),
    ]);
    const { entries } = replay(world, state, plan);
    expect(entries[1]?.noticedLifted).toStrictEqual([1204]);
    expect(plan.equivalentFinish).toBe(218);
  });

  it('请勿打扰房摘牌之前就收工，它不算未完成：只剩还挂着牌的请勿打扰房时，全知做完别的就走', () => {
    // 1203 在 176 做完，1204 要 177 才摘牌。176 收工：走 2 分钟加 5 分钟，183，没有罚时。等着做 1204 要 199。
    const world = controlledWorld({ 1203: stayover({ mess: 'disaster' }), 1204: dnd({ dndLiftsAt: 177 }) });
    const state = afterBreak(world);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.service(1203), act.finish()]);
    expect(score(world, replay(world, state, plan).final)).toMatchObject({ equivalentFinish: 183, roomsDone: 1 });
  });
});

describe('全知：时限和顺序', () => {
  it('贵宾时限：电话问出两间已退的退房房，先去远的贵宾房，不先去近的普通房；新手先去近的，贵宾超时', () => {
    // 1307（13 楼门位 4）的贵宾时限 40：2 挂断，走 8 分钟，10 到 40 做完。先做 1201 的话 1307 要 72 才做完。
    const world = controlledWorld({ 1201: departure(), 1307: departure({ vipDeadline: 40 }) });
    const start = initial(world);
    const plan = planOf(world, start);
    expect(plan.actions.slice(0, 3)).toStrictEqual([act.call(), act.service(1307), act.service(1201)]);
    expect(decide(world, start)).toStrictEqual(act.call());
    const { final } = replay(world, start, plan);
    expect(progress(final, 1307).doneAt).toBe(40);
    // 做完 1201 在 79，原地等到走回服务间正好 10:30，休息到 150，收工 155。
    expect(plan.equivalentFinish).toBe(155);
    const noviceResult = noviceScore(world, start);
    expect(noviceResult.penalties.vipLate).toBe(30);
    expect(noviceResult.equivalentFinish).toBeGreaterThan(plan.equivalentFinish);
  });

  it('催房时限也算：有时限的 1307 先做，赶上时限；先做近的 1201 会超时', () => {
    // 阶段 0 没有事件，催房时限写不进状态，只能手工写进一个可达状态的进度里（和计分的测试一样）。
    // 11:00 休息完打电话（152），两间退房房都已退。1307 先做：走 8 分钟，160 到 190 做完，正好赶上时限 190；
    // 再做 1201（走 9 分钟，199 到 229），收工走 1 分钟加 5 分钟，235。先做 1201 的话 1307 要 222 才做完，罚 20 分钟。
    const world = controlledWorld({ 1201: departure(), 1307: departure() });
    const reached = play(world, afterBreak(world), act.call());
    const state: State = {
      ...reached,
      rooms: reached.rooms.map((room) => (room.id === 1307 ? { ...room, rushDeadline: 190 } : room)),
    };
    const plan = planOf(world, state);
    expect(plan.actions[0]).toStrictEqual(act.service(1307));
    expect(plan.equivalentFinish).toBe(235);
    expect(score(world, replay(world, state, plan).final).equivalentFinish).toBe(235);
  });

  it('搜索之前已经超时做完的贵宾房也算罚时：计划给出的成绩照样和计分相同', () => {
    // 1201 的贵宾时限 20：打电话（2）、走 1 分钟、33 才做完，已经超时。之后原地等到走回服务间正好 10:30，休息到 150，
    // 收工 155，加贵宾超时的 30，185。
    const world = controlledWorld({ 1201: departure({ vipDeadline: 20 }) });
    const state = play(world, initial(world), act.call(), act.service(1201));
    expect(progress(state, 1201).doneAt).toBe(33);
    const plan = planOf(world, state);
    expect(plan.equivalentFinish).toBe(185);
    expect(score(world, replay(world, state, plan).final)).toMatchObject({
      equivalentFinish: 185,
      penalties: { vipLate: 30, rushLate: 0, unfinished: 0 },
    });
  });

  it('催房时限按真相计分：搜索之前已经超时做完的、到收工也没做完的，都按 params 的每间罚时算', () => {
    // 同样是手工写进可达状态的催房时限。1201 在 166 做完，时限 160，已经超时；1202 到 17:00 也没做，时限 200。
    // 17:00 在门位 1 还车：走 1 分钟加 5 分钟，516；1202 未完成罚 45，两间催房超时各罚 20，共 601。
    const world = controlledWorld({ 1201: stayover(), 1202: stayover() });
    const reached = waitUntil(world, play(world, afterBreak(world), act.service(1201)), 510);
    expect(progress(reached, 1201).doneAt).toBe(166);
    const deadlines = new Map([
      [1201, 160],
      [1202, 200],
    ]);
    const state: State = {
      ...reached,
      rooms: reached.rooms.map((room) => ({ ...room, rushDeadline: deadlines.get(room.id) ?? null })),
    };
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.finish()]);
    expect(plan.equivalentFinish).toBe(601);
    expect(score(world, replay(world, state, plan).final)).toMatchObject({
      equivalentFinish: 601,
      penalties: { vipLate: 0, rushLate: 40, unfinished: 45 },
    });
  });

  it('不敲会被拒的门：客人 170 出门，全知原地等到 166 出发，170 正好到门口；新手先去敲门被拒', () => {
    // 1207 在门位 4，从服务间走 4 分钟。185 做完，收工走 4 分钟加 5 分钟，194。
    const world = controlledWorld({ 1207: stayover({ availableFrom: 170 }) });
    const state = afterBreak(world);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.wait(5), act.wait(5), act.wait(5), act.wait(1), act.service(1207), act.finish()]);
    const { entries } = replay(world, state, plan);
    expect(entries.some((entry) => entry.outcome.type === 'knockRefused')).toBe(false);
    expect(entries[4]).toMatchObject({ start: 166, end: 185, outcome: { type: 'cleaned', room: 1207, minutes: 15 } });
    expect(plan.equivalentFinish).toBe(194);
    // 新手 150 出发，154 敲门被拒，回来时间 180，晚得多。
    expect(noviceScore(world, state).equivalentFinish).toBeGreaterThan(194);
  });

  it('敲门被拒过的房间：遵守客人说的回来时间 105，哪怕全知知道客人 100 就出门了', () => {
    // 开工就去 1201，客人 100 才出门：1 分钟到门口，被拒，回来时间 105。全知在门口等到 105 再进门，120 做完，
    // 走 1 分钟回服务间正好 10:30，休息到 151，收工 156。按真相 100 就进门的计划不合法。
    const world = controlledWorld({ 1201: stayover({ availableFrom: 100 }) });
    const state = play(world, initial(world), act.service(1201));
    expect(last(state).outcome).toStrictEqual({ type: 'knockRefused', room: 1201, comeBackAt: 105 });
    const plan = planOf(world, state);
    const { final, entries } = replay(world, state, plan);
    expect(entries.find((entry) => entry.action.type === 'service')?.start).toBe(105);
    expect(progress(final, 1201).doneAt).toBe(120);
    expect(plan.equivalentFinish).toBe(156);
  });

  it('休息放在空等的时候：客人 150 才出门，10:30 先休息，11:00 正好去做', () => {
    // 1201、1202 都在门位 1。在服务间等到 120 休息，150 出发，151 到门口，两间做完 181，收工 187。
    // 先做房间再休息要 216。
    const world = controlledWorld({ 1201: stayover({ availableFrom: 150 }), 1202: stayover({ availableFrom: 150 }) });
    const start = initial(world);
    const plan = planOf(world, start);
    expect(leadingWait(plan)).toBe(120);
    const { entries } = replay(world, start, plan);
    const rest = entries.find((entry) => entry.action.type === 'break');
    expect([rest?.start, rest?.end]).toStrictEqual([120, 150]);
    expect(plan.equivalentFinish).toBe(187);
  });

  it('17:00 前做不完剩下的房间：先回服务间补一次货，在那里等到 17:00，还车不用再走路', () => {
    // 11:00 休息完，等到 476 去做门位 4 的 1208（480 到，495 做完）。剩下的 1207 是没标记的退房房，
    // 打电话加打扫要到 527，来不及。补货 495 + 4 + 5 = 504，等到 510，还车 515，1207 未完成罚 45，共 560。
    // 原地等到 510 再走回去还车是 519 + 45 = 564；新手打电话问出 1207，做到 17:00 被截断，也是 564。
    const world = controlledWorld({ 1207: departure(), 1208: stayover() });
    const state = play(world, waitUntil(world, afterBreak(world), 476), act.service(1208));
    expect(state.minute).toBe(495);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.restock(), act.wait(5), act.wait(1), act.finish()]);
    expect(plan.source).toBe('search');
    expect(plan.equivalentFinish).toBe(560);
    expect(score(world, replay(world, state, plan).final)).toMatchObject({ finishMinute: 515, equivalentFinish: 560 });
    expect(noviceScore(world, state).equivalentFinish).toBe(564);
  });
});

describe('全知：布草', () => {
  it('补货补到 params 的容量：紧档 6 份，七间退房房要 14 份，开工满车之外要补两次货', () => {
    const world = controlledWorld(
      {
        1201: departure(),
        1202: departure(),
        1203: departure(),
        1204: departure(),
        1205: departure(),
        1206: departure(),
        1207: departure(),
      },
      { tier: 'tight' },
    );
    const start = initial(world);
    expect(start.cart).toBe(6);
    const plan = planOf(world, start);
    expect(typesOf(plan).filter((type) => type === 'restock')).toHaveLength(2);
    const { final } = replay(world, start, plan);
    expect(final.rooms.filter((room) => room.doneAt !== null)).toHaveLength(7);
    expect(score(world, final).equivalentFinish).toBe(plan.equivalentFinish);
  });
});

describe('全知：14:30、17:00 和班次结束', () => {
  it('14:30 起还没休息：只能休息，全知就去休息', () => {
    const world = controlledWorld({ 1201: stayover() });
    const state = waitUntil(world, initial(world), 360);
    expect(decide(world, state)).toStrictEqual(act.break());
    const plan = planOf(world, state);
    expect(score(world, replay(world, state, plan).final).equivalentFinish).toBe(plan.equivalentFinish);
  });

  it('14:30 以前就得先休息：客人 14:30 才出门，原地等到那时已经只能休息，全知 358 就去休息，回来再做', () => {
    // 做完门位 4 的 1208（19）以后原地等到 358，还没休息。1207（门位 4）的客人 360 才出门，等到 360 就只能休息了。
    // 358 去休息：走 4 分钟，362 到 392；回来 396 到 411 做完 1207；收工走 4 分钟加 5 分钟，420。
    const world = controlledWorld({ 1207: stayover({ availableFrom: 360 }), 1208: stayover() });
    const state = waitUntil(world, play(world, initial(world), act.service(1208)), 358);
    expect(state.breakTaken).toBe(false);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.break(), act.service(1207), act.finish()]);
    expect(plan.equivalentFinish).toBe(420);
  });

  it('14:30 起还没休息、车里没有布草：先休息，再补货，再去做剩下的房间', () => {
    // 打电话标记四间退房房，做完 1201 到 1204 用光 8 份布草（124，门位 2），原地等到 360。
    // 休息：走 2 分钟，362 到 392；补货 397；1205（门位 3）走 3 分钟，400 到 415；收工走 3 分钟加 5 分钟，423。
    // 补货排在休息前面不合法（14:30 起下一个动作只能是休息）；不补货就做不了 1205。
    const world = controlledWorld({
      1201: departure(),
      1202: departure(),
      1203: departure(),
      1204: departure(),
      1205: stayover(),
    });
    const done = play(world, initial(world), act.call(), act.service(1201), act.service(1202), act.service(1203), act.service(1204));
    expect([done.minute, done.cart]).toStrictEqual([124, 0]);
    const state = waitUntil(world, done, 360);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.break(), act.restock(), act.service(1205), act.finish()]);
    expect(plan.equivalentFinish).toBe(423);
  });

  it('17:00 起只能还车：计划就是收工还车，没做完的房间按未完成计分', () => {
    const world = controlledWorld({ 1201: stayover() });
    const state = waitUntil(world, play(world, waitUntil(world, initial(world), 360), act.break()), 510);
    const plan = planOf(world, state);
    expect(plan.actions).toStrictEqual([act.finish()]);
    expect(decide(world, state)).toStrictEqual(act.finish());
    // 510 在服务间还车，515；1201 没做完，罚 45。
    expect(plan.equivalentFinish).toBe(560);
    expect(last(replay(world, state, plan).final).outcome).toStrictEqual({ type: 'finished' });
  });

  it('班次结束以后调用，抛出中文报错', () => {
    const world = controlledWorld({});
    const ended = play(world, waitUntil(world, play(world, waitUntil(world, initial(world), 360), act.break()), 510), act.finish());
    expect(ended.ended).toBe('hardStop');
    expect(errorOf(() => decide(world, ended))).toMatch('班次已经结束');
    expect(errorOf(() => decide(world, ended))).toMatch(CHINESE);
  });

  it('有待回应的事件时先按规矩回应（选第一个既不违规也不判负的），计划从回应接着做到收工，照做的成绩和计划的相同', () => {
    // 1201 是开工前已退的退房房，掷好了贵重的失物，做完时弹出：登记（打主管电话，共 5 分钟）或者不处理（违规）。
    const world = controlledWorld({ 1201: departure() }, { events: [{ type: 'lostProperty', room: 1201, valuable: true }] });
    const prompted = play(world, initial(world), act.call(), act.service(1201));
    expect(prompted.prompts.map((prompt) => prompt.type)).toEqual(['lostProperty']);
    expect(decide(world, prompted)).toEqual(act.respond('register'));
    const plan = planOf(world, prompted);
    expect(plan.actions[0]).toEqual(act.respond('register'));
    // 失物已经发生，剩下的一班没有事件，模型照规则推演，照做的成绩和计划给出的相同。
    const { final } = replay(world, prompted, plan);
    expect(final.violation).toBe(false);
    expect(score(world, final).equivalentFinish).toBe(plan.equivalentFinish);
  });

  it('state 和 world 的房间对不上时抛出中文报错', () => {
    const standard = generate('mismatch', PARAMS.standard);
    const odd = generate('mismatch', ODD_PARAMS);
    // 对照：配上各自的状态不抛错。
    expect(() => decide(standard, initial(standard))).not.toThrow();
    expect(errorOf(() => decide(standard, initial(odd)))).toMatch(CHINESE);
  });
});

describe('全知：新手的走法也是候选，束宽从 params 读', () => {
  /** 前 200 个种子里，开工时的计划满足 holds 的那些。 */
  function seedsWhere(params: Params, holds: (world: World, plan: OraclePlan) => boolean): string[] {
    const found: string[] = [];
    for (let i = 0; i < 200 && found.length < 3; i++) {
      const world = generate(`oracle-${i}`, params);
      if (holds(world, planOf(world, initial(world)))) found.push(world.seed);
    }
    return found;
  }

  const NARROW: Params = { ...PARAMS.standard, oracle: { beamWidth: 1 } };

  it('束宽为 1 时，有的班次开工时新手的走法更好：计划就是新手的走法，第一个动作就是新手的第一个动作', () => {
    const seeds = seedsWhere(NARROW, (_world, plan) => plan.source === 'novice');
    expect(seeds.length).toBeGreaterThan(0);
    for (const seed of seeds) {
      const world = generate(seed, NARROW);
      const start = initial(world);
      const plan = planOf(world, start);
      // 新手自己做一遍：动作序列和成绩都和计划相同。
      const actions: Action[] = [];
      let current = start;
      while (current.ended === null) {
        const action = novice(deepFreeze(observe(world, current)), world.params);
        actions.push(action);
        current = apply(world, current, action);
      }
      expect(plan.actions, seed).toStrictEqual(actions);
      expect(plan.equivalentFinish, seed).toBe(score(world, current).equivalentFinish);
      expect(decide(world, start), seed).toStrictEqual(actions[0]);
    }
  });

  it('束宽从 params.oracle.beamWidth 读：有的班次束宽 1 的计划严格比束宽 24 的差；束宽不是正整数时抛错', () => {
    const seeds = seedsWhere(NARROW, (world, plan) => {
      const wide = generate(world.seed, PARAMS.standard);
      return plan.equivalentFinish > planOf(wide, initial(wide)).equivalentFinish;
    });
    expect(seeds.length).toBeGreaterThan(0);
    for (const beamWidth of [0, -1, 2.5, Number.NaN]) {
      const world = generate('width', { ...PARAMS.standard, oracle: { beamWidth } });
      expect(errorOf(() => decide(world, initial(world)))).toMatch('束宽');
    }
  });
});

/**
 * 前台催房的几个用例照 45 分钟的时限排好了局面：时限正好卡在两种先后的做完时刻之间，或者正好落在做完的那一刻。时限是
 * 参数（标准档原来是 45 分钟，2026-12-20 改成 75），模型不看它是多少，所以这几个用例用时限换回 45 的标准档；标准档
 * 现在的时限由带事件的性质测试（tests/oracle.property.test.ts）跑到。
 */
const RUSH45: Params = {
  ...HAND_PARAMS.standard,
  events: { ...HAND_PARAMS.standard.events, rushRequest: { ...HAND_PARAMS.standard.events.rushRequest, minutesAllowed: 45 } },
};

describe('全知：事件', () => {
  /**
   * 搜出计划，确认它来自束搜索，再用 apply 照做（apply 会校验每个动作合法），成绩必须和计划给出的相同（见文件开头）。
   * 返回计划、结束时的状态和计划里新增的日志。
   */
  function searched(world: World, state: State): { plan: OraclePlan; final: State; entries: LogEntry[] } {
    const plan = planOf(world, state);
    expect(plan.source).toBe('search');
    const { final, entries } = replay(world, state, plan);
    expect(score(world, final).equivalentFinish).toBe(plan.equivalentFinish);
    return { plan, final, entries };
  }

  /** 日志里打扫 room 的那几条，按先后。 */
  function visitsOf(entries: readonly LogEntry[], room: RoomId): LogEntry[] {
    return entries.filter((entry) => entry.action.type === 'service' && entry.action.room === room);
  }

  /** 日志里的全部事件记录，按先后。 */
  function recordsOf(entries: readonly LogEntry[]): EventRecord[] {
    return entries.flatMap((entry) => entry.events);
  }

  /** 列表里正好一项时返回它，不然让测试失败。 */
  function only<T>(list: readonly T[]): T {
    const [first, ...rest] = list;
    if (first === undefined || rest.length > 0) throw new Error(`应当正好一项，实际 ${list.length} 项`);
    return first;
  }

  it('淋浴声：先去 1203 门口听一声就走，20 分钟里做完 1201，回来再做 1203', () => {
    // 11:00 从服务间出发，152 到 1203 门口听到淋浴声：不开门、不扣布草，153 离开，172 以后才能再来。
    // 走 1 分钟到 1201，154 到 169 做完；原地等 2 分钟，172 正好回到 1203，做到 187；收工走 2 分钟加 5 分钟，194。
    // 先做 1201 再去听一声，或者听完在门口等着，都要 209。
    const world = controlledWorld({ 1201: stayover(), 1203: stayover() }, { events: [{ type: 'showerNoise', room: 1203 }] });
    const { plan, final, entries } = searched(world, afterBreak(world));
    expect(plan.actions).toStrictEqual([
      act.service(1203),
      act.service(1201),
      act.wait(2),
      act.service(1203),
      act.finish(),
    ]);
    expect(plan.equivalentFinish).toBe(194);
    expect(entries[0]).toMatchObject({
      start: 150,
      end: 153,
      outcome: { type: 'turnedBack', room: 1203, reason: 'showerNoise' },
    });
    expect(entries[0]?.events).toStrictEqual([{ type: 'showerNoise', at: 152, room: 1203, comeBackAt: 172 }]);
    expect(entries[3]).toMatchObject({ start: 171, end: 187, outcome: { type: 'cleaned', room: 1203, minutes: 15 } });
    // 听淋浴声那一趟不扣布草，两间各扣 1 份。
    expect(final.cart).toBe(6);

    // 车里只剩 2 份时也一样：听一声不扣，两间正好够，不用补货（上面的 6 份只是照做的结果，这里才看得出全知的模型不扣）。
    // 开工打电话，先做完门位 3、4 的三间退房房（96，车里剩 2 份），原地等到 116 走回服务间休息到 150，局面和上面一样。
    const tight = controlledWorld(
      { 1201: stayover(), 1203: stayover(), 1206: departure(), 1207: departure(), 1208: departure() },
      { events: [{ type: 'showerNoise', room: 1203 }] },
    );
    const done = play(tight, initial(tight), act.call(), act.service(1206), act.service(1207), act.service(1208));
    const rested = play(tight, waitUntil(tight, done, 116), act.break());
    expect([rested.minute, rested.cart]).toStrictEqual([150, 2]);
    const short = searched(tight, rested);
    expect(short.plan.actions).toStrictEqual(plan.actions);
    expect(short.plan.equivalentFinish).toBe(194);
    expect(short.final.cart).toBe(0);
  });

  it('客人中途回来说请稍后再来：1203 做到第 5 分钟停下，30 分钟以后回来做完，第二趟不扣布草', () => {
    // 152 到 1203 门口，开门扣 1 份布草，做到 157 客人回来，187 以后才能再来。走 1 分钟到 1201，158 到 173 做完；
    // 原地等 13 分钟（5、5、3），187 回到 1203 做剩下的 10 分钟，197；收工走 2 分钟加 5 分钟，204。
    // 先做 1201 的话，1203 要到 202 才能再来，219。
    const world = controlledWorld(
      { 1201: stayover(), 1203: stayover() },
      { events: [{ type: 'guestReturns', room: 1203, afterWork: 5, outcome: 'comeBackLater' }] },
    );
    const { plan, final, entries } = searched(world, afterBreak(world));
    expect(plan.actions).toStrictEqual([
      act.service(1203),
      act.service(1201),
      act.wait(5),
      act.wait(5),
      act.wait(3),
      act.service(1203),
      act.finish(),
    ]);
    expect(plan.equivalentFinish).toBe(204);
    expect(entries[0]).toMatchObject({
      start: 150,
      end: 157,
      outcome: { type: 'interrupted', room: 1203, workDone: 5, reason: 'guestReturns' },
    });
    expect(entries[0]?.events).toStrictEqual([
      { type: 'guestReturns', at: 157, room: 1203, outcome: 'comeBackLater', comeBackAt: 187 },
    ]);
    expect(entries[5]).toMatchObject({ start: 186, end: 197, outcome: { type: 'cleaned', room: 1203, minutes: 10 } });
    // 车里 8 份：1203 第一次开门扣 1 份，1201 扣 1 份，1203 第二趟不扣。
    expect(final.cart).toBe(6);

    // 车里只剩 2 份时也一样：第二趟不扣，两间正好够，不用补货（上面的 6 份只是照做的结果，这里才看得出全知的模型不扣）。
    // 开工打电话，先做完门位 3、4 的三间退房房（96，车里剩 2 份），原地等到 116 走回服务间休息到 150，局面和上面一样。
    const tight = controlledWorld(
      { 1201: stayover(), 1203: stayover(), 1206: departure(), 1207: departure(), 1208: departure() },
      { events: [{ type: 'guestReturns', room: 1203, afterWork: 5, outcome: 'comeBackLater' }] },
    );
    const done = play(tight, initial(tight), act.call(), act.service(1206), act.service(1207), act.service(1208));
    const rested = play(tight, waitUntil(tight, done, 116), act.break());
    expect([rested.minute, rested.cart]).toStrictEqual([150, 2]);
    const short = searched(tight, rested);
    expect(short.plan.actions).toStrictEqual(plan.actions);
    expect(short.plan.equivalentFinish).toBe(204);
    expect(short.final.cart).toBe(0);
  });

  it('客人中途回来说请继续：不多跑一趟，计划和成绩和没有这个事件时完全相同', () => {
    // 两间续住房各 15 分钟，先做哪间都是 189（打扫 30 分钟，走 4 分钟，还车 5 分钟）。说请继续的不花时间。
    const rooms = { 1201: stayover(), 1203: stayover() };
    const world = controlledWorld(rooms, {
      events: [{ type: 'guestReturns', room: 1203, afterWork: 5, outcome: 'continue' }],
    });
    const plain = controlledWorld(rooms);
    const { plan, entries } = searched(world, afterBreak(world));
    const { plan: plainPlan } = searched(plain, afterBreak(plain));
    expect(plan.actions).toStrictEqual(plainPlan.actions);
    expect([plan.equivalentFinish, plainPlan.equivalentFinish]).toStrictEqual([189, 189]);
    expect(entries.some((entry) => entry.outcome.type === 'interrupted')).toBe(false);
    // 1203 一趟做完，客人在打扫到第 5 分钟时回来（做完前 10 分钟），说请继续。
    const cleaned = only(visitsOf(entries, 1203));
    expect(cleaned.outcome).toStrictEqual({ type: 'cleaned', room: 1203, minutes: 15 });
    expect(recordsOf(entries)).toStrictEqual([
      { type: 'guestReturns', at: cleaned.end - 10, room: 1203, outcome: 'continue', comeBackAt: null },
    ]);
  });

  it('淋浴声加上客人说请稍后再来：1203 要去三趟，听一声、做一半、做完', () => {
    // 152 到 1203 听到淋浴声（172 以后再来）；154 到 169 做完 1201；原地等 2 分钟，172 回到 1203 开门做到第 5 分钟，
    // 177 客人回来（207 以后再来）；原地等到 207 做剩下的 10 分钟，217；收工走 2 分钟加 5 分钟，224。
    // 三趟之间要隔开的 20 分钟、30 分钟都躲不掉，1203 最早 217 做完，224 是最早的。
    const world = controlledWorld(
      { 1201: stayover(), 1203: stayover() },
      {
        events: [
          { type: 'showerNoise', room: 1203 },
          { type: 'guestReturns', room: 1203, afterWork: 5, outcome: 'comeBackLater' },
        ],
      },
    );
    const { plan, final, entries } = searched(world, afterBreak(world));
    expect(plan.equivalentFinish).toBe(224);
    expect(visitsOf(entries, 1203).map((entry) => entry.outcome)).toStrictEqual([
      { type: 'turnedBack', room: 1203, reason: 'showerNoise' },
      { type: 'interrupted', room: 1203, workDone: 5, reason: 'guestReturns' },
      { type: 'cleaned', room: 1203, minutes: 10 },
    ]);
    expect(visitsOf(entries, 1201).map((entry) => entry.outcome)).toStrictEqual([
      { type: 'cleaned', room: 1201, minutes: 15 },
    ]);
    expect(recordsOf(entries)).toStrictEqual([
      { type: 'showerNoise', at: 152, room: 1203, comeBackAt: 172 },
      { type: 'guestReturns', at: 177, room: 1203, outcome: 'comeBackLater', comeBackAt: 207 },
    ]);
    expect(progress(final, 1203).doneAt).toBe(217);
  });

  it('维修：贵宾时限按打扫做完的那一刻算，184 正好做完不罚，报修的 2 分钟过了时限也不算超时', () => {
    // 11:00 休息完打电话（152），1203 已退。走 2 分钟，154 到 184 做完，正好是贵宾时限；报修 2 分钟到 186。
    // 收工走 2 分钟加 5 分钟，193，没有罚时。
    const world = controlledWorld(
      { 1203: departure({ vipDeadline: 184 }) },
      { events: [{ type: 'maintenance', room: 1203 }] },
    );
    const state = play(world, afterBreak(world), act.call());
    expect(state.minute).toBe(152);
    const { plan, final, entries } = searched(world, state);
    expect(plan.actions).toStrictEqual([act.service(1203), act.finish()]);
    expect(plan.equivalentFinish).toBe(193);
    expect(entries[0]).toMatchObject({ start: 152, end: 186, outcome: { type: 'cleaned', room: 1203, minutes: 30 } });
    expect(entries[0]?.events).toStrictEqual([{ type: 'maintenance', at: 184, room: 1203, minutes: 2 }]);
    expect(progress(final, 1203).doneAt).toBe(184);
    expect(score(world, final).penalties).toStrictEqual({ vipLate: 0, rushLate: 0, unfinished: 0 });
  });

  it('失物：做完紧跟着按规矩回应（properResponse 选的登记），贵重的 5 分钟，不贵重的 3 分钟', () => {
    // 152 打完电话，154 到 184 做完 1203，弹出失物；登记完收工走 2 分钟加 5 分钟：贵重的 189 登记完、196，不贵重的 187、194。
    const cases = [
      { valuable: true, registered: 189, total: 196 },
      { valuable: false, registered: 187, total: 194 },
    ];
    for (const { valuable, registered, total } of cases) {
      const label = valuable ? '贵重' : '不贵重';
      const world = controlledWorld({ 1203: departure() }, { events: [{ type: 'lostProperty', room: 1203, valuable }] });
      const state = play(world, afterBreak(world), act.call());
      const { plan, entries } = searched(world, state);
      expect(plan.actions, label).toStrictEqual([act.service(1203), act.respond('register'), act.finish()]);
      // 回应就是 properResponse 对弹出的事件选的：第一个既不违规也不判负的选项。
      const prompted = play(world, state, act.service(1203));
      expect(prompted.prompts.map((prompt) => prompt.type), label).toStrictEqual(['lostProperty']);
      expect(plan.actions[1], label).toStrictEqual(properResponse(prompted.prompts));
      expect(entries[1], label).toMatchObject({ start: 184, end: registered });
      expect(plan.equivalentFinish, label).toBe(total);
    }
  });

  it('失物和冒充者一起来：先回应失物，再回应冒充者，然后收工', () => {
    // 冒充者掷在 100，这以后第一次做完的是 1203（184）。做完时先弹出失物、再弹出冒充者：登记 3 分钟（187），
    // 拒绝 1 分钟（188），收工走 2 分钟加 5 分钟，195。
    const world = controlledWorld(
      { 1203: departure() },
      {
        events: [
          { type: 'lostProperty', room: 1203, valuable: false },
          { type: 'impostor', at: 100 },
        ],
      },
    );
    const { plan, final, entries } = searched(world, play(world, afterBreak(world), act.call()));
    expect(plan.actions).toStrictEqual([act.service(1203), act.respond('register'), act.respond('refuse'), act.finish()]);
    expect(plan.equivalentFinish).toBe(195);
    expect(entries[0]?.events).toStrictEqual([
      { type: 'lostProperty', at: 184, room: 1203, valuable: false },
      { type: 'impostor', at: 184, room: 1203 },
    ]);
    expect(entries.slice(1, 3).map((entry) => entry.outcome)).toStrictEqual([
      { type: 'responded', event: 'lostProperty:1203', option: 'register' },
      { type: 'responded', event: 'impostor', option: 'refuse' },
    ]);
    expect(final.violation).toBe(false);
  });

  it('冒充者在掷好的时刻以后第一次做完一间房时来：掷在 169，168 做完的那间碰不上', () => {
    // 152 打完电话。先做 1201（153 到 168，早于 169，碰不上），再做 1203（169 到 199，碰上，拒绝到 200），
    // 收工走 2 分钟加 5 分钟，207；先做 1203（154 到 184，碰上，拒绝到 185），再做 1201（186 到 201），
    // 收工走 1 分钟加 5 分钟，也是 207。不管先做哪间，冒充者都只来一次，记在打扫做完的时刻不早于 169 的第一次打扫里
    // （这里没有维修，打扫做完就是这一步结束）。
    const world = controlledWorld({ 1201: stayover(), 1203: departure() }, { events: [{ type: 'impostor', at: 169 }] });
    const { plan, entries } = searched(world, play(world, afterBreak(world), act.call()));
    expect(plan.equivalentFinish).toBe(207);
    expect(plan.actions.filter((action) => action.type === 'respond')).toStrictEqual([act.respond('refuse')]);
    const met = entries.find((entry) => entry.outcome.type === 'cleaned' && entry.end >= 169);
    if (met === undefined || met.outcome.type !== 'cleaned') throw new Error('计划里没有 169 以后做完的房间');
    expect(met.events).toStrictEqual([{ type: 'impostor', at: met.end, room: met.outcome.room }]);
    // 别的日志都没有事件：先做 1201 的话，168 做完时碰不上。
    expect(recordsOf(entries.filter((entry) => entry !== met))).toStrictEqual([]);
  });

  it('冒充者：打扫正好在掷好的时刻做完也算碰上', () => {
    // 冒充者掷在 168。1201 是贵宾房、时限 168，所以先做它：153 到 168 做完，正好碰上，拒绝到 169；
    // 再做 1203（170 到 200），收工走 2 分钟加 5 分钟，207。先做 1203 的话 1201 要 201 才做完，贵宾超时。
    const world = controlledWorld(
      { 1201: stayover({ vipDeadline: 168 }), 1203: departure() },
      { events: [{ type: 'impostor', at: 168 }] },
    );
    const { plan, entries } = searched(world, play(world, afterBreak(world), act.call()));
    expect(plan.actions).toStrictEqual([act.service(1201), act.respond('refuse'), act.service(1203), act.finish()]);
    expect(plan.equivalentFinish).toBe(207);
    expect(entries[0]?.events).toStrictEqual([{ type: 'impostor', at: 168, room: 1201 }]);
  });

  it('冒充者也按打扫做完的那一刻算：报修的 2 分钟里到了掷好的时刻不算，下一间做完时才来', () => {
    // 1203 是贵宾房、时限 184，先做它：154 到 184 做完，报修到 186。冒充者掷在 185，晚于打扫做完的 184，这时不来；
    // 接着做同一门位的 1204（186 到 201），做完时才来，拒绝到 202；收工走 2 分钟加 5 分钟，209。
    const world = controlledWorld(
      { 1203: departure({ vipDeadline: 184 }), 1204: stayover() },
      {
        events: [
          { type: 'maintenance', room: 1203 },
          { type: 'impostor', at: 185 },
        ],
      },
    );
    const { plan, entries } = searched(world, play(world, afterBreak(world), act.call()));
    expect(plan.actions).toStrictEqual([act.service(1203), act.service(1204), act.respond('refuse'), act.finish()]);
    expect(plan.equivalentFinish).toBe(209);
    expect(entries.slice(0, 2).map((entry) => entry.events)).toStrictEqual([
      [{ type: 'maintenance', at: 184, room: 1203, minutes: 2 }],
      [{ type: 'impostor', at: 201, room: 1204 }],
    ]);
  });

  it('前台催房：1205 在 160 被催，先做它，185 做完赶上 205 的时限；先做 1203 的话 1205 要 215 才做完，超时', () => {
    // 152 打完电话，两间退房房都已退。先做 1205：走 3 分钟，155 到 185，这一步里 160 被催（那时还没做完），时限 205；
    // 再做 1203（186 到 216），收工走 2 分钟加 5 分钟，223，没有罚时。先做 1203（154 到 184），1205 要 185 到 215，罚 20 分钟。
    const world = controlledWorld(
      { 1203: departure(), 1205: departure() },
      { params: RUSH45, events: [{ type: 'rushRequest', room: 1205, at: 160 }] },
    );
    const state = play(world, afterBreak(world), act.call());
    const { plan, final, entries } = searched(world, state);
    expect(plan.actions[0]).toStrictEqual(act.service(1205));
    expect(decide(world, state)).toStrictEqual(act.service(1205));
    expect(plan.equivalentFinish).toBe(223);
    expect(entries[0]?.events).toStrictEqual([{ type: 'rushRequest', at: 160, room: 1205, deadline: 205 }]);
    expect(progress(final, 1205)).toMatchObject({ doneAt: 185, rushDeadline: 205 });
    expect(score(world, final).penalties.rushLate).toBe(0);
  });

  it('束宽 1 时每层只留估值最小的一个：估值算上被催的那间会超时、做完时回应失物的分钟数，才挑得对先后', () => {
    const narrow: Params = { ...RUSH45, oracle: { beamWidth: 1 } };
    // 催房：同上一个用例。先做近的 1203 的话 1205 超时，243（新手也这样走）；估值算上超时，才先做 1205，223。
    const rushed = controlledWorld(
      { 1203: departure(), 1205: departure() },
      { params: narrow, events: [{ type: 'rushRequest', room: 1205, at: 160 }] },
    );
    const rushPlan = searched(rushed, play(rushed, afterBreak(rushed), act.call())).plan;
    expect([rushPlan.actions[0], rushPlan.equivalentFinish]).toStrictEqual([act.service(1205), 223]);
    // 失物：做完 1203（169）人在门位 2。先做门位 4 的 1208（171 到 201，登记贵重的失物到 206），再做门位 1 的 1201
    // （209 到 239），收工 245；先做近的 1201 的话 247（新手也这样走）。估值不算登记的 5 分钟，先做 1201 就显得更早。
    const lost = controlledWorld(
      { 1201: departure(), 1203: stayover(), 1208: departure() },
      { params: narrow, events: [{ type: 'lostProperty', room: 1208, valuable: true }] },
    );
    const lostPlan = searched(lost, play(lost, afterBreak(lost), act.call(), act.service(1203))).plan;
    expect([lostPlan.actions[0], lostPlan.equivalentFinish]).toStrictEqual([act.service(1208), 245]);
  });

  it('前台催房顺带把那间退房房标成已退：不打电话，先做 1201，160 催过以后直接去做 1205', () => {
    // 11:00 在服务间，1205 开工前就退了房，还没打过电话。先做 1201（151 到 166），这一步里 160 前台催 1205：
    // 标成已退，时限 205。走 2 分钟到 1205，168 到 198 做完，收工走 3 分钟加 5 分钟，206。先打电话的话是 208。
    const world = controlledWorld(
      { 1201: stayover(), 1205: departure() },
      { params: RUSH45, events: [{ type: 'rushRequest', room: 1205, at: 160 }] },
    );
    const { plan, entries } = searched(world, afterBreak(world));
    expect(plan.actions).toStrictEqual([act.service(1201), act.service(1205), act.finish()]);
    expect(typesOf(plan)).not.toContain('call');
    expect(plan.equivalentFinish).toBe(206);
    expect(entries[0]?.events).toStrictEqual([{ type: 'rushRequest', at: 160, room: 1205, deadline: 205 }]);

    // 催的时刻正好是做完 1201 的 166：落在这一步的结束那一刻也算催了，同样不用打电话，时限 211，206。
    const atEnd = controlledWorld(
      { 1201: stayover(), 1205: departure() },
      { params: RUSH45, events: [{ type: 'rushRequest', room: 1205, at: 166 }] },
    );
    const edge = searched(atEnd, afterBreak(atEnd));
    expect(edge.plan.actions).toStrictEqual([act.service(1201), act.service(1205), act.finish()]);
    expect(edge.plan.equivalentFinish).toBe(206);
    expect(edge.entries[0]?.events).toStrictEqual([{ type: 'rushRequest', at: 166, room: 1205, deadline: 211 }]);
  });

  it('前台催房跨在打扫里：1203 在 155 被催、202 才做完，时限从催的时刻算到 200，超时照罚；正好在时限做完不罚', () => {
    // 1203 灾难档，30 × 1.6 = 48 分钟。152 打完电话，154 到 202 做完；这一步里 155 被催，时限 200，超时。
    // 收工走 2 分钟加 5 分钟，209，再加催房超时的罚时。不做的话未完成和催房超时都要罚，更晚。
    const world = controlledWorld(
      { 1203: departure({ mess: 'disaster' }) },
      { params: RUSH45, events: [{ type: 'rushRequest', room: 1203, at: 155 }] },
    );
    const { plan, final, entries } = searched(world, play(world, afterBreak(world), act.call()));
    const { rushLate } = world.params.penalties;
    expect(plan.actions).toStrictEqual([act.service(1203), act.finish()]);
    expect(entries[0]?.events).toStrictEqual([{ type: 'rushRequest', at: 155, room: 1203, deadline: 200 }]);
    expect(score(world, final)).toMatchObject({ finishMinute: 209, penalties: { vipLate: 0, rushLate, unfinished: 0 } });
    expect(plan.equivalentFinish).toBe(209 + rushLate);

    // 催的时刻挪到 157：时限 202，202 正好做完，不罚，209。
    const onTime = controlledWorld(
      { 1203: departure({ mess: 'disaster' }) },
      { params: RUSH45, events: [{ type: 'rushRequest', room: 1203, at: 157 }] },
    );
    const exact = searched(onTime, play(onTime, afterBreak(onTime), act.call()));
    expect(recordsOf(exact.entries)).toStrictEqual([{ type: 'rushRequest', at: 157, room: 1203, deadline: 202 }]);
    expect(exact.plan.equivalentFinish).toBe(209);
  });

  it('前台催房：到收工也没做完的那间一定被催过，催房超时和未完成都罚', () => {
    // 152 打完电话以后原地等到 479，1203（30 分钟）已经来不及在 17:00 前做完，不去。等待里 490 前台催 1203（时限 565），
    // 17:00 在服务间还车，515，加未完成和催房超时的罚时。
    const world = controlledWorld({ 1203: departure() }, { events: [{ type: 'rushRequest', room: 1203, at: 490 }] });
    const { plan, final, entries } = searched(world, waitUntil(world, play(world, afterBreak(world), act.call()), 479));
    const { rushLate, unfinished } = world.params.penalties;
    expect(typesOf(plan)).not.toContain('service');
    const deadline = 490 + world.params.events.rushRequest.minutesAllowed;
    expect(recordsOf(entries)).toStrictEqual([{ type: 'rushRequest', at: 490, room: 1203, deadline }]);
    expect(score(world, final)).toMatchObject({ finishMinute: 515, penalties: { vipLate: 0, rushLate, unfinished } });
    expect(plan.equivalentFinish).toBe(515 + rushLate + unfinished);
  });

  it('前台催房掷在 17:00 两侧：509 照催，收工时没做完罚催房超时；恰好 17:00 不再催，只罚未完成', () => {
    // 同上，等到 490，来不及做 1203，原地等到 17:00 在服务间还车，515。最后一次等待是 505 到 510：掷在 509 的照催
    // （时限 584），掷在 510 的不催（17:00 起不再发生事件）。全知的模型也要算对，不然新手的走法（去做 1203、17:00
    // 被截断、走回去还车，517）会顶替它，searched 查得出来。
    for (const [at, fired] of [
      [509, ['rushRequest']],
      [510, []],
    ] as const) {
      const world = controlledWorld({ 1203: departure() }, { events: [{ type: 'rushRequest', room: 1203, at }] });
      const { rushLate, unfinished } = world.params.penalties;
      const penalty = fired.length > 0 ? rushLate : 0;
      const { plan, final } = searched(world, waitUntil(world, play(world, afterBreak(world), act.call()), 490));
      expect(final.fired, `${at}`).toStrictEqual(fired);
      expect(score(world, final).penalties, `${at}`).toStrictEqual({ vipLate: 0, rushLate: penalty, unfinished });
      expect(plan.equivalentFinish, `${at}`).toBe(515 + penalty + unfinished);
    }
  });

  it('加送毛巾：去 1205 的路上 151 在门位 1 被叫住，停 2 分钟、给 1 份布草，后面的到达时刻都往后挪', () => {
    // 11:00 从服务间出发（门位 0 不算），151 到门位 1，不早于掷好的 150，被叫住到 153；154 到门位 2，155 到门位 3，
    // 155 到 170 做完 1205；收工走 3 分钟加 5 分钟，178。
    const world = controlledWorld({ 1205: stayover() }, { events: [{ type: 'extraTowels', at: 150 }] });
    const { plan, final, entries } = searched(world, afterBreak(world));
    expect(plan.actions).toStrictEqual([act.service(1205), act.finish()]);
    expect(plan.equivalentFinish).toBe(178);
    expect(entries[0]).toMatchObject({ start: 150, end: 170, walk: 3, outcome: { type: 'cleaned', room: 1205, minutes: 15 } });
    expect(entries[0]?.events).toStrictEqual([
      { type: 'extraTowels', at: 151, place: { floor: 12, door: 1 }, minutes: 2, linen: 1 },
    ]);
    // 1 份给了客人，1 份用在 1205。
    expect(final.cart).toBe(6);
  });

  it('加送毛巾：到门位的时刻正好是掷好的时刻也算', () => {
    // 152 打完电话，153 到 183 做完 1201，人在门位 1。加送毛巾掷在 183：收工一出发，起点门位 1 的到达时刻正好是 183，
    // 被叫住到 185，186 回到服务间，还车到 191。下一个门位就是服务间（门位 0），错过起点这一处，这一路就碰不上了。
    const world = controlledWorld({ 1201: departure() }, { events: [{ type: 'extraTowels', at: 183 }] });
    const state = play(world, afterBreak(world), act.call(), act.service(1201));
    expect([state.minute, state.fired]).toStrictEqual([183, []]);
    const { plan, entries } = searched(world, state);
    expect(plan.actions).toStrictEqual([act.finish()]);
    expect(plan.equivalentFinish).toBe(191);
    expect(entries[0]?.events).toStrictEqual([
      { type: 'extraTowels', at: 183, place: { floor: 12, door: 1 }, minutes: 2, linen: 1 },
    ]);
  });

  it('加送毛巾以后照样逐个门位看摘牌，到达时刻往后挪：晚到门位 2 的 2 分钟里 1203 摘了牌，看到了就不用打电话', () => {
    // 11:00 从服务间出发去门位 4 的 1207：151 在门位 1 被叫住到 153，154 才到门位 2（不耽误的话是 152），
    // 1203 在 153 摘牌，这时看到了。1207 在 156 到 171 做完，回到门位 2 做 1203（173 到 188），收工走 2 分钟加 5 分钟，195。
    // 没看到的话要打电话问 1203，197。
    const world = controlledWorld(
      { 1203: dnd({ dndLiftsAt: 153 }), 1207: stayover() },
      { events: [{ type: 'extraTowels', at: 150 }] },
    );
    const { plan, entries } = searched(world, afterBreak(world));
    expect(plan.actions).toStrictEqual([act.service(1207), act.service(1203), act.finish()]);
    expect(plan.equivalentFinish).toBe(195);
    expect(entries[0]?.noticedLifted).toStrictEqual([1203]);
    expect(entries[0]?.events).toStrictEqual([
      { type: 'extraTowels', at: 151, place: { floor: 12, door: 1 }, minutes: 2, linen: 1 },
    ]);
  });

  it('加送毛巾要 1 份布草：四间退房房正好用完满车的 8 份，有加送毛巾就要补一次货，没有就不用补', () => {
    // 152 打完电话。没有加送毛巾：按门位顺序做四间，276 做完，收工走 4 分钟加 5 分钟，285。
    // 加送毛巾掷在 160：做完第一间（最早 183）以后的第一段路一出发就被叫住，车里只剩 5 份，后面三间要 6 份，得补一次货。
    // 做完 1201 就回服务间补货最省：被叫住 2 分钟、补货 5 分钟、多走 2 分钟，294。
    const rooms = { 1201: departure(), 1203: departure(), 1205: departure(), 1207: departure() };
    const world = controlledWorld(rooms, { events: [{ type: 'extraTowels', at: 160 }] });
    const plain = controlledWorld(rooms);
    const { plan, entries } = searched(world, play(world, afterBreak(world), act.call()));
    const { plan: plainPlan } = searched(plain, play(plain, afterBreak(plain), act.call()));
    expect(typesOf(plainPlan).filter((type) => type === 'restock')).toHaveLength(0);
    expect(plainPlan.equivalentFinish).toBe(285);
    expect(typesOf(plan).filter((type) => type === 'restock')).toHaveLength(1);
    expect(plan.equivalentFinish).toBe(294);
    expect(recordsOf(entries)).toStrictEqual([
      { type: 'extraTowels', at: 183, place: { floor: 12, door: 1 }, minutes: 2, linen: 1 },
    ]);
  });

  it('加送毛巾以后布草不够的那一步不打算：车里只剩 1 份、一出发就会被叫住，先回服务间补货再去 1205', () => {
    // 开工打电话，做完 1201、1202、1203 三间退房房和 1204（109，门位 2），车里剩 1 份；加送毛巾掷在 100，一路上还没碰上。
    // 直接去 1205 的话，一出发在门位 2 被叫住、给掉最后 1 份，到了门口布草不够，进不去。所以先补货：一出发被叫住（109 到 111），
    // 113 到服务间，补到 118；去 1205（121 到 136）；走回服务间 139 休息到 169，收工还车 174。
    const world = controlledWorld(
      { 1201: departure(), 1202: departure(), 1203: departure(), 1204: stayover(), 1205: stayover() },
      { events: [{ type: 'extraTowels', at: 100 }] },
    );
    const state = play(
      world,
      initial(world),
      act.call(),
      act.service(1201),
      act.service(1202),
      act.service(1203),
      act.service(1204),
    );
    expect([state.minute, state.cart, state.fired]).toStrictEqual([109, 1, []]);
    const { plan, entries } = searched(world, state);
    expect(plan.actions).toStrictEqual([act.restock(), act.service(1205), act.break(), act.finish()]);
    expect(plan.equivalentFinish).toBe(174);
    expect(entries[0]?.events).toStrictEqual([
      { type: 'extraTowels', at: 109, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);
    expect(entries.some((entry) => entry.outcome.type === 'turnedBack')).toBe(false);
  });

  it('加送毛巾在起点：做完 1203（184）人在门位 2，去同一门位的 1204 一出发就被叫住，186 才开门', () => {
    // 152 打完电话，154 到 184 做完 1203（去的路上 153、154 到的门位早于掷好的 180，碰不上）。去 1204 不用走路，
    // 起点门位 2 在 184 被叫住，186 开门做到 201，收工走 2 分钟加 5 分钟，208。
    const world = controlledWorld(
      { 1203: departure(), 1204: stayover() },
      { events: [{ type: 'extraTowels', at: 180 }] },
    );
    const state = play(world, afterBreak(world), act.call(), act.service(1203));
    expect([state.minute, last(state).events]).toStrictEqual([184, []]);
    const { plan, entries } = searched(world, state);
    expect(plan.actions).toStrictEqual([act.service(1204), act.finish()]);
    expect(plan.equivalentFinish).toBe(208);
    expect(entries[0]).toMatchObject({ start: 184, end: 201, walk: 0, outcome: { type: 'cleaned', room: 1204, minutes: 15 } });
    expect(entries[0]?.events).toStrictEqual([
      { type: 'extraTowels', at: 184, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);
  });

  it('加送毛巾在起点：在 1204 门口原地等到摘牌，去做它一出发就被叫住', () => {
    // 1203 是灾难档的续住房（24 分钟），152 到 176 做完（去的路上 151、152 到的门位早于掷好的 170）。1204 是同一门位的
    // 请勿打扰房，177 摘牌：原地等 1 分钟看到，去做它一出发在门位 2 被叫住，179 开门做到 194；1207 的客人 190 出门，
    // 196 到，211 做完；收工走 4 分钟加 5 分钟，220。打电话要 176 打、178 挂断，晚 1 分钟。
    const world = controlledWorld(
      { 1203: stayover({ mess: 'disaster' }), 1204: dnd({ dndLiftsAt: 177 }), 1207: stayover({ availableFrom: 190 }) },
      { events: [{ type: 'extraTowels', at: 170 }] },
    );
    const { plan, entries } = searched(world, afterBreak(world));
    expect(plan.actions).toStrictEqual([
      act.service(1203),
      act.wait(1),
      act.service(1204),
      act.service(1207),
      act.finish(),
    ]);
    expect(plan.equivalentFinish).toBe(220);
    expect(entries[1]?.noticedLifted).toStrictEqual([1204]);
    expect(entries[2]).toMatchObject({ start: 177, end: 194, outcome: { type: 'cleaned', room: 1204, minutes: 15 } });
    expect(recordsOf(entries)).toStrictEqual([
      { type: 'extraTowels', at: 177, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);
  });

  it('加送毛巾在收工的路上：17:00 以前一出发在起点被叫住；17:00 以后到的门位不算', () => {
    // 只有 1203。152 打完电话，184 做完，人在门位 2。收工一出发在门位 2 被叫住（不早于掷好的 180），186 接着走，
    // 188 回到服务间，还车到 193。
    const early = controlledWorld({ 1203: departure() }, { events: [{ type: 'extraTowels', at: 180 }] });
    const before = searched(early, play(early, afterBreak(early), act.call(), act.service(1203)));
    expect(before.plan.actions).toStrictEqual([act.finish()]);
    expect(before.plan.equivalentFinish).toBe(193);
    expect(before.entries[0]?.events).toStrictEqual([
      { type: 'extraTowels', at: 184, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);

    // 加送毛巾掷在 500：1203 在 167 做完，原地等到 17:00，等待不走路，碰不上。17:00 收工，起点门位 2 的到达时刻是 510，
    // 已经不算，512 回到服务间，还车到 517。
    const late = controlledWorld({ 1203: stayover() }, { events: [{ type: 'extraTowels', at: 500 }] });
    const after = searched(late, waitUntil(late, play(late, afterBreak(late), act.service(1203)), 510));
    expect(after.plan.actions).toStrictEqual([act.finish()]);
    expect(after.plan.equivalentFinish).toBe(517);
    expect(recordsOf(after.entries)).toStrictEqual([]);
    expect(after.final.fired).toStrictEqual([]);
  });

  it('加送毛巾只在门位不是 0 的门位上：休息完在服务间收工，一路不经过有房间的门位，碰不上', () => {
    // 开工打电话，3 到 33 做完 1201，人在门位 1。原地等到 119 走回服务间休息：119 在起点门位 1 时还早于掷好的 140，
    // 120 到的服务间是门位 0；休息到 150。在服务间收工不用走路，起点也是门位 0，碰不上，还车到 155。
    const world = controlledWorld({ 1201: departure() }, { events: [{ type: 'extraTowels', at: 140 }] });
    const { plan, final } = searched(world, play(world, initial(world), act.call(), act.service(1201)));
    expect(typesOf(plan).filter((type) => type !== 'wait')).toStrictEqual(['break', 'finish']);
    expect(plan.equivalentFinish).toBe(155);
    expect(final.fired).toStrictEqual([]);
  });

  it('加送毛巾在休息的路上：原地等到走过去正好 10:30，一出发在起点被叫住，休息晚 2 分钟结束', () => {
    // 开工原地等到 100，做 1203（102 到 117，去的路上 101、102 到的门位早于掷好的 110），人在门位 2，还没休息。
    // 走回服务间 2 分钟，到达不早于 120 才能休息：原地等 1 分钟，118 出发，一出发在门位 2 被叫住，122 到服务间，
    // 休息到 152，收工还车 157。没有加送毛巾时是 120 到 150，155。这时离 10:30 只剩 3 分钟，没有空等的工夫先把毛巾送掉：
    // 先补货是 161，先打电话是 158。
    const world = controlledWorld({ 1203: stayover() }, { events: [{ type: 'extraTowels', at: 110 }] });
    const plain = controlledWorld({ 1203: stayover() });
    const state = play(world, waitUntil(world, initial(world), 100), act.service(1203));
    expect([state.minute, state.fired]).toStrictEqual([117, []]);
    const { plan, entries } = searched(world, state);
    const { plan: plainPlan } = searched(plain, play(plain, waitUntil(plain, initial(plain), 100), act.service(1203)));
    expect(plan.actions).toStrictEqual([act.wait(1), act.break(), act.finish()]);
    expect(plainPlan.actions).toStrictEqual(plan.actions);
    expect(entries[1]).toMatchObject({ start: 118, end: 152, outcome: { type: 'breakTaken' } });
    expect(entries[1]?.events).toStrictEqual([
      { type: 'extraTowels', at: 118, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);
    expect([plan.equivalentFinish, plainPlan.equivalentFinish]).toStrictEqual([157, 155]);
  });

  it('近似：不为了在空等的时候把加送毛巾送掉而专门补货（oracle.ts 开头第 6 条），等到 118 去休息、起点被叫住，157', () => {
    // 开工就做 1203（2 到 17，去的路上 1、2 到的门位早于掷好的 10），人在门位 2，还没休息，车里 7 份。
    // 全知的计划：原地等到 118 走去休息，起点被叫住（118 到 120），122 才到服务间，休息到 152，收工还车 157。
    // 更好的走法是现在就补货：一出发在门位 2 被叫住（17 到 19），21 到服务间，补到 26；原地等到 120 休息到 150，
    // 收工还车 155，和没有加送毛巾时一样。布草够用时全知不补货，所以找不到它：这是写明的近似，改了搜索这里会变。
    const world = controlledWorld({ 1203: stayover() }, { events: [{ type: 'extraTowels', at: 10 }] });
    const state = play(world, initial(world), act.service(1203));
    expect([state.minute, state.fired, state.cart]).toStrictEqual([17, [], 7]);
    // 对照：先补货的那串动作照规则做出来是 155。
    const restocked = play(world, state, act.restock());
    expect(last(restocked).events).toStrictEqual([
      { type: 'extraTowels', at: 17, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);
    expect(score(world, play(world, waitUntil(world, restocked, 120), act.break(), act.finish())).equivalentFinish).toBe(155);
    const { plan, entries } = searched(world, state);
    expect(plan.equivalentFinish).toBe(157);
    expect(plan.actions).not.toContainEqual(act.restock());
    expect(entries.find((entry) => entry.action.type === 'break')?.events).toStrictEqual([
      { type: 'extraTowels', at: 118, place: { floor: 12, door: 2 }, minutes: 2, linen: 1 },
    ]);
  });

  it('冒充者掷在恰好 17:00：17:00 整做完的房间照样碰上，计划里有回应；掷得再晚就碰不上', () => {
    // 152 打完电话以后原地等到 478，走 2 分钟，480 到 510 做完 1203（正好 17:00），冒充者掷在 510，做完时弹出，
    // 拒绝 1 分钟到 511；收工走 2 分钟加 5 分钟，518。掷在 511 的不会发生，做完直接收工，517。
    for (const [at, actions, finish] of [
      [510, [act.service(1203), act.respond('refuse'), act.finish()], 518],
      [511, [act.service(1203), act.finish()], 517],
    ] as const) {
      const world = controlledWorld({ 1203: departure() }, { events: [{ type: 'impostor', at }] });
      const { plan, final } = searched(world, waitUntil(world, play(world, afterBreak(world), act.call()), 478));
      expect(plan.actions, `${at}`).toStrictEqual(actions);
      expect(plan.equivalentFinish, `${at}`).toBe(finish);
      expect(final.fired, `${at}`).toStrictEqual(at === 510 ? ['impostor'] : []);
    }
  });

  it('恰好 17:00 做完一间有维修和失物的房间：照常报修、回应，花的时间不被 17:00 截断，然后还车', () => {
    // 152 打完电话以后原地等到 478。走 2 分钟，480 到 510 做完 1203（正好 17:00，算做完），报修到 512，弹出贵重的失物，
    // 登记到 517；17:00 以后只能还车，走 2 分钟加 5 分钟，524。不做的话等到 17:00 在服务间还车，515 加未完成的 45。
    const world = controlledWorld(
      { 1203: departure() },
      {
        events: [
          { type: 'maintenance', room: 1203 },
          { type: 'lostProperty', room: 1203, valuable: true },
        ],
      },
    );
    const state = waitUntil(world, play(world, afterBreak(world), act.call()), 478);
    const { plan, final, entries } = searched(world, state);
    expect(plan.actions).toStrictEqual([act.service(1203), act.respond('register'), act.finish()]);
    expect(plan.equivalentFinish).toBe(524);
    expect(entries[0]).toMatchObject({ start: 478, end: 512, outcome: { type: 'cleaned', room: 1203, minutes: 30 } });
    expect(entries[0]?.events).toStrictEqual([
      { type: 'maintenance', at: 510, room: 1203, minutes: 2 },
      { type: 'lostProperty', at: 512, room: 1203, valuable: true },
    ]);
    expect(entries[1]).toMatchObject({ start: 512, end: 517 });
    expect(final.ended).toBe('hardStop');
    expect(score(world, final)).toMatchObject({ finishMinute: 524, penalties: { vipLate: 0, rushLate: 0, unfinished: 0 } });
  });
});
