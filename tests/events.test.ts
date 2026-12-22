/**
 * 事件的单元测试：受控世界里写明掷好的事件，逐条查 docs/DESIGN.md "事件"一节的规则（rules.ts 开头第 5 条）。
 * 性质测试见 tests/events.property.test.ts，掷事件（generateEvents）见 tests/generate-events.test.ts。
 *
 * 标准档的几何：12 楼 1201 到 1208 在门位 1 到 4（每两间一个门位），服务间是 12 楼门位 0，同层每个门位 1 分钟。
 * 打扫分钟（普通脏乱）：退房房 30，续住房和请勿打扰房 15。敲门被拒 1 分钟，回来时间按 15 分钟向上取整。
 * 事件的分钟数从 params.events 读：淋浴声 1 分钟、20 分钟以后再来；客人回来说请稍后再来是 30 分钟以后；催房时限 75 分钟；
 * 加送毛巾 2 分钟、1 份；报修 2 分钟；失物登记 3 分钟，贵重的 5 分钟（HAND_PARAMS）；拒绝冒充者 1 分钟。
 * 时刻从 08:30 起算：120 是 10:30，150 是 11:00，510 是 17:00。没写到的房间是整班不摘牌的请勿打扰房（受控世界的约定）。
 */

import { describe, expect, it } from 'vitest';
import { observe } from '../src/engine/observe';
import type { Params } from '../src/engine/params';
import { recall } from '../src/engine/recall';
import {
  apply,
  eventKeyOf,
  eventPrompt,
  illegalReasonForView,
  initial,
  legalActions,
  legalActionsForView,
  properResponse,
} from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, EventPrompt, ScheduledEvent, State, World } from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { rulebook } from '../src/policies/rulebook';
import { clairvoyantCandidates } from '../src/sim/clairvoyant';
import { act, errorOf, last, play, progress, waitUntil } from './helpers/drive';
import { deepFreeze } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover, type RoomSetup } from './helpers/world';

const STANDARD = HAND_PARAMS.standard;
const EV = STANDARD.events;
const CAPACITY = STANDARD.cart.capacity;
const SERVICE = STANDARD.layout.servicePoint;

/** 标准档的受控世界，带着写明的事件。 */
function eventWorld(rooms: Record<number, RoomSetup>, events: ScheduledEvent[], params: Params = STANDARD): World {
  return controlledWorld(rooms, { params, events });
}

/** 布草车容量改成 capacity 的标准档参数。 */
function withCart(capacity: number): Params {
  return { ...STANDARD, cart: { ...STANDARD.cart, capacity } };
}

/** 开工后在服务间等到 10:30 休息，11:00（150）休息完，人还在服务间。 */
function rested(world: World): State {
  return play(world, waitUntil(world, initial(world), STANDARD.shift.breakEarliest), act.break());
}

/** 一个动作不合法：不在 legalActions 里，apply 抛错。 */
function expectIllegal(world: World, state: State, action: Action): void {
  expect(legalActions(world, state)).not.toContainEqual(action);
  expect(() => apply(world, state, action)).toThrow();
}

describe('淋浴声', () => {
  it('续住房第一次要开门时听到：不开门，花 1 分钟，听到的时刻加 20 分钟以后才能再来；不扣布草，不揭晓脏乱', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'showerNoise', room: 1201 }]);
    // 走 1 分钟到门口（1），听到淋浴声，2 结束。
    const state = play(world, initial(world), act.service(1201));
    expect(last(state)).toEqual({
      start: 0,
      end: 1 + EV.showerNoise.minutes,
      from: SERVICE,
      to: { floor: 12, door: 1 },
      action: act.service(1201),
      outcome: { type: 'turnedBack', room: 1201, reason: 'showerNoise' },
      walk: 1,
      noticedLifted: [],
      events: [{ type: 'showerNoise', at: 1, room: 1201, comeBackAt: 1 + EV.showerNoise.retryAfter }],
    });
    expect(progress(state, 1201)).toMatchObject({
      knownAvailableFrom: 1 + EV.showerNoise.retryAfter,
      messRevealed: false,
      workDone: 0,
      doneAt: null,
    });
    expect(state.cart).toBe(CAPACITY);
    expect(state.fired).toEqual(['showerNoise:1201']);

    // 回来时间以前不能去；到了再去，开门打扫，只响一次。
    expectIllegal(world, state, act.service(1201));
    const later = play(world, waitUntil(world, state, 1 + EV.showerNoise.retryAfter), act.service(1201));
    expect(last(later).outcome).toEqual({ type: 'cleaned', room: 1201, minutes: 15 });
    expect(last(later).events).toEqual([]);
    expect(later.cart).toBe(CAPACITY - 1);
    expect(later.fired).toEqual(['showerNoise:1201']);
  });

  it('客人还在房里时敲门被拒，不响；客人出门以后第一次开门时才听到', () => {
    const world = eventWorld({ 1201: stayover({ clue: 'tourist', availableFrom: 30 }) }, [{ type: 'showerNoise', room: 1201 }]);
    const refused = play(world, initial(world), act.service(1201));
    expect(last(refused).outcome).toEqual({ type: 'knockRefused', room: 1201, comeBackAt: 30 });
    expect(refused.fired).toEqual([]);
    // 人在门口，等到回来时间 30，客人已出门，第一次要开门时听到。
    const heard = play(world, waitUntil(world, refused, 30), act.service(1201));
    expect(last(heard).outcome).toEqual({ type: 'turnedBack', room: 1201, reason: 'showerNoise' });
    expect(last(heard).events).toEqual([{ type: 'showerNoise', at: 30, room: 1201, comeBackAt: 30 + EV.showerNoise.retryAfter }]);
  });

  it('请勿打扰房摘牌以后按续住房处理，也会听到', () => {
    const world = eventWorld({ 1203: dnd({ dndLiftsAt: 0 }) }, [{ type: 'showerNoise', room: 1203 }]);
    // 0 到 2 打电话得知摘牌；走 2 分钟，4 到门口听到。
    const state = play(world, initial(world), act.call(), act.service(1203));
    expect(last(state).outcome).toEqual({ type: 'turnedBack', room: 1203, reason: 'showerNoise' });
    expect(progress(state, 1203).knownAvailableFrom).toBe(4 + EV.showerNoise.retryAfter);
  });
});

describe('客人中途回来', () => {
  it('说请继续：做到第 afterWork 分钟时遇到，不花时间，照常做完', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'continue' }]);
    // 1 到门口，做到第 5 分钟是 6，15 分钟做完是 16。
    const state = play(world, initial(world), act.service(1201));
    expect(last(state).outcome).toEqual({ type: 'cleaned', room: 1201, minutes: 15 });
    expect(last(state).end).toBe(16);
    expect(last(state).events).toEqual([{ type: 'guestReturns', at: 6, room: 1201, outcome: 'continue', comeBackAt: null }]);
    expect(state.fired).toEqual(['guestReturns:1201']);
  });

  it('说请稍后再来：停在那一刻，保留已做的分钟数，那一刻加 30 分钟以后才能再来；回来接着做不扣布草，也不再遇到', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }]);
    const stopped = play(world, initial(world), act.service(1201));
    const comeBackAt = 6 + EV.guestReturns.comeBackAfter;
    expect(last(stopped).outcome).toEqual({ type: 'interrupted', room: 1201, workDone: 5, reason: 'guestReturns' });
    expect(last(stopped).end).toBe(6);
    expect(last(stopped).events).toEqual([{ type: 'guestReturns', at: 6, room: 1201, outcome: 'comeBackLater', comeBackAt }]);
    expect(progress(stopped, 1201)).toMatchObject({ workDone: 5, knownAvailableFrom: comeBackAt, messRevealed: true, doneAt: null });
    expect(stopped.cart).toBe(CAPACITY - 1);

    expectIllegal(world, stopped, act.service(1201));
    // 在门口等到回来时间，接着做剩下的 10 分钟。
    const done = play(world, waitUntil(world, stopped, comeBackAt), act.service(1201));
    expect(last(done).outcome).toEqual({ type: 'cleaned', room: 1201, minutes: 10 });
    expect(last(done).events).toEqual([]);
    expect(progress(done, 1201).doneAt).toBe(comeBackAt + 10);
    expect(done.cart).toBe(CAPACITY - 1);
  });

  it('客人回来的那一刻到了 17:00 就不再遇到，停在 17:00；早一分钟照样遇到', () => {
    for (const [afterWork, fires] of [
      [9, false],
      [8, true],
    ] as const) {
      const world = eventWorld({ 1201: stayover() }, [{ type: 'guestReturns', room: 1201, afterWork, outcome: 'comeBackLater' }]);
      // 500 出发，501 到门口，做到第 9 分钟正好 17:00。
      const state = play(world, waitUntil(world, rested(world), 500), act.service(1201));
      if (fires) {
        expect(last(state).outcome).toEqual({ type: 'interrupted', room: 1201, workDone: 8, reason: 'guestReturns' });
        expect(last(state).end).toBe(509);
      } else {
        expect(last(state).outcome).toEqual({ type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' });
        expect(last(state).events).toEqual([]);
        expect(state.fired).toEqual([]);
      }
    }
  });

  it('说请继续的也一样：回来的那一刻到了 17:00 就不再遇到，日志里不记；早一分钟照样记', () => {
    for (const [afterWork, fires] of [
      [9, false],
      [8, true],
    ] as const) {
      const world = eventWorld({ 1201: stayover() }, [{ type: 'guestReturns', room: 1201, afterWork, outcome: 'continue' }]);
      const state = play(world, waitUntil(world, rested(world), 500), act.service(1201));
      expect(last(state).outcome).toEqual({ type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' });
      expect(state.fired).toEqual(fires ? ['guestReturns:1201'] : []);
    }
  });

  it('回来接着做的房间不再要布草：车里空了也能去，接着做完', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }], withCart(1));
    const stopped = play(world, initial(world), act.service(1201));
    expect(stopped.cart).toBe(0);
    const done = play(world, waitUntil(world, stopped, 6 + EV.guestReturns.comeBackAfter), act.service(1201));
    expect(last(done).outcome).toEqual({ type: 'cleaned', room: 1201, minutes: 10 });
    expect(done.cart).toBe(0);
  });
});

describe('前台催房', () => {
  it('到点时那间还没做完：加时限（到点加 minutesAllowed 分钟），顺带标成已退；记在到点落进去的那一步里', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 150 }]);
    const before = waitUntil(world, initial(world), 145);
    expect(before.fired).toEqual([]);
    // 145 到 150 的等待含 150（晚于开始、不晚于结束）。
    const state = play(world, before, act.wait(5));
    const deadline = 150 + EV.rushRequest.minutesAllowed;
    expect(last(state).events).toEqual([{ type: 'rushRequest', at: 150, room: 1201, deadline }]);
    expect(progress(state, 1201)).toMatchObject({ rushDeadline: deadline, flaggedDeparted: true });
    expect(state.fired).toEqual(['rushRequest']);
    // 标成已退，不打电话也能去；下一步从 150 开始，不再催。
    const next = play(world, state, act.service(1201));
    expect(last(next).events).toEqual([]);
  });

  it('到点落在一步中间：照样记在这一步里，时刻是到点的那一分钟', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 152 }]);
    const state = play(world, waitUntil(world, initial(world), 150), act.wait(5));
    expect(last(state).events).toEqual([{ type: 'rushRequest', at: 152, room: 1201, deadline: 152 + EV.rushRequest.minutesAllowed }]);
  });

  it('到点时已经做完就不催，也不留痕迹', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 150 }]);
    // 0 到 2 打电话，3 到门口，33 做完。
    const state = waitUntil(world, play(world, initial(world), act.call(), act.service(1201)), 200);
    expect(state.fired).toEqual([]);
    expect(state.log.every((entry) => entry.events.length === 0)).toBe(true);
    expect(progress(state, 1201).rushDeadline).toBeNull();
  });

  it('恰好在到点的那一分钟做完：算做完了，不催', () => {
    // 0 到 2 打电话，3 到门口，33 做完；催房也在 33。
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 33 }]);
    const state = waitUntil(world, play(world, initial(world), act.call(), act.service(1201)), 60);
    expect(state.fired).toEqual([]);
    expect(progress(state, 1201).rushDeadline).toBeNull();
  });

  it('到点时正在做这间：照样催，时限从到点算；同一步的事件按时刻排在报修前面', () => {
    const world = eventWorld({ 1201: departure() }, [
      { type: 'rushRequest', room: 1201, at: 20 },
      { type: 'maintenance', room: 1201 },
    ]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    // 3 到门口，33 做完，报修到 35；催房在 20。
    expect(last(state).events).toEqual([
      { type: 'rushRequest', at: 20, room: 1201, deadline: 20 + EV.rushRequest.minutesAllowed },
      { type: 'maintenance', at: 33, room: 1201, minutes: EV.maintenance.minutes },
    ]);
    expect(state.fired).toEqual(['rushRequest', 'maintenance:1201']);
    expect(progress(state, 1201).doneAt).toBe(33);
  });

  it('打电话的这一步里到点（含挂断那一分钟）：催房先生效，电话不再把这间当新消息报；早于这一步到点的，电话照报', () => {
    for (const at of [150, 151]) {
      const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at }]);
      // 149 打电话，151 挂断。
      const state = play(world, waitUntil(world, initial(world), 149), act.call());
      expect(last(state).outcome, `${at}`).toEqual({ type: 'called', newlyDeparted: [], newlyLifted: [] });
      expect(last(state).events, `${at}`).toEqual([
        { type: 'rushRequest', at, room: 1201, deadline: at + EV.rushRequest.minutesAllowed },
      ]);
      expect(progress(state, 1201).flaggedDeparted).toBe(true);
    }
    // 对照：电话在催房以前挂断，照报已退；到点时还没做完，照样催。
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 152 }]);
    const called = play(world, waitUntil(world, initial(world), 149), act.call());
    expect(last(called).outcome).toEqual({ type: 'called', newlyDeparted: [1201], newlyLifted: [] });
    const rushed = play(world, called, act.wait(5));
    expect(last(rushed).events).toEqual([{ type: 'rushRequest', at: 152, room: 1201, deadline: 152 + EV.rushRequest.minutesAllowed }]);
  });

  it('掷好的时刻在 17:00 以后（含 17:00 整）的不催，在开工那一刻的也催不到（掷事件时不会掷出这两种）', () => {
    for (const at of [STANDARD.shift.hardStop, STANDARD.shift.hardStop + 3, 0]) {
      const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at }]);
      // 休息完等到 17:00 以后还车，跨过所有这些时刻。
      const state = play(world, waitUntil(world, rested(world), STANDARD.shift.hardStop), act.finish());
      expect(state.fired, `${at}`).toEqual([]);
      expect(progress(state, 1201).rushDeadline, `${at}`).toBeNull();
    }
  });

  it('催了没赶上：计分算催房超时', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 150 }]);
    // 150 催（时限 225），在服务间休息到 180，等到 200 再去，231 做完，超时。
    let state = play(world, waitUntil(world, initial(world), 150), act.break());
    state = play(world, waitUntil(world, state, 200), act.service(1201), act.finish());
    expect(progress(state, 1201).doneAt).toBeGreaterThan(150 + EV.rushRequest.minutesAllowed);
    expect(score(world, state).penalties.rushLate).toBe(STANDARD.penalties.rushLate);
  });
});

describe('加送毛巾', () => {
  it('掷好的时刻以后，步行第一次到有房间的门位：花 2 分钟，车里给 1 份，这以后的门位到达时刻往后挪', () => {
    // 1205 在门位 3，4 摘牌：不加送时 3 到门位 3 看不到，加送以后 5 到，看得到。
    const world = eventWorld({ 1207: stayover(), 1205: dnd({ dndLiftsAt: 4 }) }, [{ type: 'extraTowels', at: 0 }]);
    const state = play(world, initial(world), act.service(1207));
    // 门位 0 没有房间；门位 1 在 1 到达，叫住到 3；门位 2、3、4 在 4、5、6 到达；打扫 15 分钟到 21。
    expect(last(state)).toMatchObject({
      start: 0,
      end: 21,
      walk: 4,
      noticedLifted: [1205],
      events: [{ type: 'extraTowels', at: 1, place: { floor: 12, door: 1 }, minutes: EV.extraTowels.minutes, linen: 1 }],
    });
    expect(state.cart).toBe(CAPACITY - EV.extraTowels.linen - 1);
    expect(state.fired).toEqual(['extraTowels']);
  });

  it('recall 照同样的挪法还原门位观察：确认仍挂牌的时刻是挪过以后的', () => {
    const world = eventWorld({ 1207: stayover() }, [{ type: 'extraTowels', at: 0 }]);
    const state = play(world, initial(world), act.service(1207));
    const hung = recall(observe(world, state), world.params).stillHung;
    // 叫住的门位 1（1201、1202）是到达的那一分钟 1；1205、1206 在门位 3：加送以后 5 到达（不挪是 3）。
    // 1207 的对门 1208 在门位 4：结束时 21 在门口。
    expect(hung.find((room) => room.room === 1201)?.confirmedAt).toBe(1);
    expect(hung.find((room) => room.room === 1205)?.confirmedAt).toBe(5);
    expect(hung.find((room) => room.room === 1208)?.confirmedAt).toBe(21);
  });

  it('叫住的门位只在到达的那一分钟观察一次，停下的那几分钟里摘的牌这一步看不到；recall 也只认到达的那一分钟', () => {
    // 1201 在门位 1，2 摘牌：1 到门位 1 时还挂着，停到 3 再走。
    const world = eventWorld({ 1207: stayover(), 1201: dnd({ dndLiftsAt: 2 }) }, [{ type: 'extraTowels', at: 0 }]);
    const state = play(world, initial(world), act.service(1207));
    expect(last(state).noticedLifted).toEqual([]);
    expect(progress(state, 1201).dndLiftKnown).toBe(false);
    expect(recall(observe(world, state), world.params).stillHung.find((room) => room.room === 1201)?.confirmedAt).toBe(1);
  });

  it('到达早于掷好的时刻不叫住，电梯厅不叫住，只叫住一次', () => {
    const world = eventWorld({ 1201: stayover(), 1207: stayover() }, [{ type: 'extraTowels', at: 3 }]);
    // 在服务间补货：只到门位 0，不叫住。
    const restocked = play(world, initial(world), act.restock());
    expect(restocked.fired).toEqual([]);
    // 5 出发：门位 1、2 在 6、7 到达，已经不早于 3，在门位 1 叫住。
    const first = play(world, restocked, act.service(1207));
    expect(last(first).events).toEqual([
      { type: 'extraTowels', at: 6, place: { floor: 12, door: 1 }, minutes: EV.extraTowels.minutes, linen: 1 },
    ]);
    const second = play(world, first, act.service(1201));
    expect(last(second).events).toEqual([]);
  });

  it('车里没布草：照样花 2 分钟，给 0 份', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'extraTowels', at: 16 }], withCart(1));
    // 1 到门口，16 做完，车空了；回服务间补货，起点门位 1 在 16 到达，叫住。
    const state = play(world, initial(world), act.service(1201), act.restock());
    expect(last(state).events).toEqual([
      { type: 'extraTowels', at: 16, place: { floor: 12, door: 1 }, minutes: EV.extraTowels.minutes, linen: 0 },
    ]);
    expect(last(state).end).toBe(16 + EV.extraTowels.minutes + 1 + STANDARD.cart.restockMinutes);
    expect(state.cart).toBe(1);
  });

  it('加送以后到门口布草不够第一次开门：不敲门、不进门，这一步在门口结束', () => {
    const world = eventWorld({ 1207: departure() }, [{ type: 'extraTowels', at: 0 }], withCart(2));
    // 0 到 2 打电话；门位 1 在 3 叫住，车里剩 1 份；8 到 1207 门口，退房房要 2 份。
    const state = play(world, initial(world), act.call(), act.service(1207));
    expect(last(state).outcome).toEqual({ type: 'turnedBack', room: 1207, reason: 'linenShort' });
    expect(last(state).end).toBe(8);
    expect(progress(state, 1207)).toMatchObject({ messRevealed: false, workDone: 0 });
    expectIllegal(world, state, act.service(1207));
  });

  it('加送耽误以后到门口已经来不及在 17:00 前敲一次门：不进门', () => {
    const world = eventWorld({ 1207: stayover() }, [{ type: 'extraTowels', at: 504 }]);
    // 504 出发按 508 到门口算是合法的；门位 1 在 505 叫住，到 1207 门口是 510。
    const state = play(world, waitUntil(world, rested(world), 504), act.service(1207));
    expect(last(state).outcome).toEqual({ type: 'turnedBack', room: 1207, reason: 'hardStop' });
    expect(last(state).end).toBe(510);
    expect(legalActions(world, state)).toEqual([act.finish()]);
  });

  it('17:00 以后不叫住', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'extraTowels', at: 0 }]);
    // 一直在服务间，17:00 以后走到门位 1 再还车也不叫住：还车从服务间出发，不经过门位 1。挪到门位 1 等到 17:00 以后再还车。
    let state = play(world, waitUntil(world, rested(world), 400), act.service(1201));
    expect(state.fired).toEqual(['extraTowels']);
    const fresh = eventWorld({ 1201: stayover() }, [{ type: 'extraTowels', at: 510 }]);
    state = play(fresh, waitUntil(fresh, rested(fresh), 494), act.service(1201));
    // 495 到门口，510 做完，人在门位 1；还车时起点门位 1 在 510 到达，不早于 17:00，不叫住。
    state = play(fresh, state, act.finish());
    expect(state.fired).toEqual([]);
  });
});

describe('发现维修问题', () => {
  it('做完这间房以后报修，花 2 分钟；做完的时刻是打扫做完的那一刻，贵宾时限按它算', () => {
    const world = eventWorld({ 1201: departure({ vipDeadline: 33 }) }, [{ type: 'maintenance', room: 1201 }]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    expect(progress(state, 1201).doneAt).toBe(33);
    expect(last(state).end).toBe(33 + EV.maintenance.minutes);
    expect(last(state).events).toEqual([{ type: 'maintenance', at: 33, room: 1201, minutes: EV.maintenance.minutes }]);
    const finished = play(world, waitUntil(world, state, 119), act.break(), act.finish());
    expect(score(world, finished).penalties.vipLate).toBe(0);
  });

  it('停在 17:00 的房间没做完，不报修；恰好 17:00 做完的照常报修，报修不被 17:00 截断', () => {
    const cut = eventWorld({ 1201: departure() }, [{ type: 'maintenance', room: 1201 }]);
    const stopped = play(cut, waitUntil(cut, play(cut, rested(cut), act.call()), 490), act.service(1201));
    expect(last(stopped).outcome).toMatchObject({ type: 'interrupted', reason: 'hardStop' });
    expect(stopped.fired).toEqual([]);

    const exact = eventWorld({ 1201: stayover() }, [{ type: 'maintenance', room: 1201 }]);
    // 494 出发，495 到门口，510 做完，报修到 512，然后只能还车。
    const done = play(exact, waitUntil(exact, rested(exact), 494), act.service(1201));
    expect(progress(done, 1201).doneAt).toBe(510);
    expect(last(done).end).toBe(510 + EV.maintenance.minutes);
    expect(legalActions(exact, done)).toEqual([act.finish()]);
    expect(play(exact, done, act.finish()).ended).toBe('hardStop');
  });
});

describe('捡到失物', () => {
  /** 1201 掷了失物，打电话标记、去做，33 做完弹出。 */
  function lost(valuable: boolean): { world: World; state: State } {
    const world = eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable }]);
    return { world, state: play(world, initial(world), act.call(), act.service(1201)) };
  }

  it('做完掷了失物的退房房时弹出，只能回应：登记 3 分钟，不处理 0 分钟、记违规', () => {
    const { world, state } = lost(false);
    const prompt: EventPrompt = {
      key: 'lostProperty:1201',
      type: 'lostProperty',
      at: 33,
      room: 1201,
      valuable: false,
      options: [
        { id: 'register', minutes: EV.lostProperty.minutes, violation: false, endsShift: false },
        { id: 'ignore', minutes: 0, violation: true, endsShift: false },
      ],
    };
    expect(state.prompts).toEqual([prompt]);
    expect(last(state).events).toEqual([{ type: 'lostProperty', at: 33, room: 1201, valuable: false }]);
    expect(legalActions(world, state)).toEqual([act.respond('register'), act.respond('ignore')]);
    for (const action of [act.wait(1), act.call(), act.restock(), act.finish(), act.respond('nope')]) {
      expectIllegal(world, state, action);
    }

    const registered = play(world, state, act.respond('register'));
    expect(last(registered)).toEqual({
      start: 33,
      end: 33 + EV.lostProperty.minutes,
      from: { floor: 12, door: 1 },
      to: { floor: 12, door: 1 },
      action: act.respond('register'),
      outcome: { type: 'responded', event: 'lostProperty:1201', option: 'register' },
      walk: 0,
      noticedLifted: [],
      events: [],
    });
    // 日志里的回应按类型重建：只有 type 和 option，按这个顺序。
    expect(Object.keys(last(registered).action)).toEqual(['type', 'option']);
    expect(registered.prompts).toEqual([]);
    expect(registered.violation).toBe(false);

    const ignored = play(world, state, act.respond('ignore'));
    expect(ignored.minute).toBe(33);
    expect(ignored.violation).toBe(true);
    expect(ignored.prompts).toEqual([]);
  });

  it('贵重物品：登记要多打一通主管电话，共 5 分钟；这通电话不刷新房态', () => {
    const { world, state } = lost(true);
    expect(state.prompts[0]?.options[0]).toEqual({ id: 'register', minutes: EV.lostProperty.valuableMinutes, violation: false, endsShift: false });
    const registered = play(world, state, act.respond('register'));
    expect(registered.minute).toBe(33 + EV.lostProperty.valuableMinutes);
    expect(last(registered).outcome).toEqual({ type: 'responded', event: 'lostProperty:1201', option: 'register' });
    expect(registered.log.filter((entry) => entry.outcome.type === 'called')).toHaveLength(1);
  });

  it('违规的班次照常计分，Score.violation 为 true', () => {
    const { world, state } = lost(false);
    const finished = play(world, waitUntil(world, play(world, state, act.respond('ignore')), 119), act.break(), act.finish());
    const result = score(world, finished);
    expect(result.violation).toBe(true);
    expect(result.failed).toBe(false);
    expect(result.equivalentFinish).toBe(finished.minute);
  });
});

describe('自称客人的人请你开门', () => {
  it('掷好的时刻以后第一次做完一间房时弹出；以前做完的不弹出', () => {
    const world = eventWorld({ 1201: stayover(), 1203: stayover() }, [{ type: 'impostor', at: 20 }]);
    // 1201：1 到门口，16 做完，早于 20，不弹出。1203：17 到门口，32 做完，弹出。
    const early = play(world, initial(world), act.service(1201));
    expect(early.prompts).toEqual([]);
    const state = play(world, early, act.service(1203));
    expect(state.prompts).toEqual([
      {
        key: 'impostor',
        type: 'impostor',
        at: 32,
        room: 1203,
        options: [
          { id: 'refuse', minutes: EV.impostor.minutes, violation: false, endsShift: false },
          { id: 'open', minutes: 0, violation: true, endsShift: true },
        ],
      },
    ]);
    const refused = play(world, state, act.respond('refuse'));
    expect(refused.minute).toBe(32 + EV.impostor.minutes);
    expect(refused.prompts).toEqual([]);
    expect(refused.ended).toBeNull();
  });

  it('掷好的时刻正好是做完的那一分钟：照样弹出', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'impostor', at: 16 }]);
    const state = play(world, initial(world), act.service(1201));
    expect(progress(state, 1201).doneAt).toBe(16);
    expect(state.prompts.map((prompt) => prompt.key)).toEqual(['impostor']);
  });

  it('帮忙开门：班次立即结束，判负，记违规；之后没有合法动作，没有成绩', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'impostor', at: 0 }]);
    const state = play(world, initial(world), act.service(1201), act.respond('open'));
    expect(state.ended).toBe('failed');
    expect(state.violation).toBe(true);
    expect(state.minute).toBe(16);
    expect(last(state).outcome).toEqual({ type: 'responded', event: 'impostor', option: 'open' });
    expect(legalActions(world, state)).toEqual([]);
    expect(errorOf(() => score(world, state))).toMatch(/判负/);
  });
});

describe('做完时几个事件一起来', () => {
  it('先报修，再弹失物，再弹冒充者；排队，一次回应一个，日志和已发生的标识按时刻排', () => {
    const world = eventWorld({ 1201: departure() }, [
      { type: 'impostor', at: 0 },
      { type: 'lostProperty', room: 1201, valuable: false },
      { type: 'maintenance', room: 1201 },
    ]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    // 33 做完，报修到 35，失物和冒充者都在 35 弹出。
    expect(last(state).events).toEqual([
      { type: 'maintenance', at: 33, room: 1201, minutes: EV.maintenance.minutes },
      { type: 'lostProperty', at: 35, room: 1201, valuable: false },
      { type: 'impostor', at: 35, room: 1201 },
    ]);
    expect(state.fired).toEqual(['maintenance:1201', 'lostProperty:1201', 'impostor']);
    expect(state.prompts.map((prompt) => prompt.key)).toEqual(['lostProperty:1201', 'impostor']);
    expect(legalActions(world, state)).toEqual([act.respond('register'), act.respond('ignore')]);
    const next = play(world, state, act.respond('register'));
    expect(next.prompts.map((prompt) => prompt.key)).toEqual(['impostor']);
    expect(legalActions(world, next)).toEqual([act.respond('refuse'), act.respond('open')]);
    const clear = play(world, next, act.respond('refuse'));
    expect(clear.prompts).toEqual([]);
    expect(clear.minute).toBe(35 + EV.lostProperty.minutes + EV.impostor.minutes);
  });

  it('一步里的记录先按时刻排：早的加送毛巾排在晚的淋浴声前面（表里淋浴声在前，只管同一分钟）', () => {
    const world = eventWorld({ 1207: stayover() }, [
      { type: 'extraTowels', at: 0 },
      { type: 'showerNoise', room: 1207 },
    ]);
    // 门位 1 在 1 叫住，停到 3；门位 4 在 6 到达，听到淋浴声。
    const state = play(world, initial(world), act.service(1207));
    expect(last(state).events.map((event) => [event.type, event.at])).toEqual([
      ['extraTowels', 1],
      ['showerNoise', 6],
    ]);
    expect(state.fired).toEqual(['extraTowels', 'showerNoise:1207']);
  });

  it('已发生事件的标识一步一步往后接：先发生的在前', () => {
    const world = eventWorld({ 1201: stayover(), 1203: stayover() }, [
      { type: 'maintenance', room: 1203 },
      { type: 'showerNoise', room: 1201 },
    ]);
    const first = play(world, initial(world), act.service(1201));
    expect(first.fired).toEqual(['showerNoise:1201']);
    const second = play(world, first, act.service(1203));
    expect(second.fired).toEqual(['showerNoise:1201', 'maintenance:1203']);
  });

  it('按 View 判定也一样：有待回应的事件时只能回应，回应以外的动作是 mustRespond，没有的选项是 noSuchOption', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable: false }]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    const view = deepFreeze(observe(world, state));
    expect(legalActionsForView(view, world.params)).toStrictEqual(legalActions(world, state));
    expect(illegalReasonForView(view, world.params, act.respond('register'))).toBeNull();
    expect(illegalReasonForView(view, world.params, act.wait(1))).toEqual({ code: 'mustRespond' });
    expect(illegalReasonForView(view, world.params, act.respond('nope'))).toEqual({ code: 'noSuchOption', option: 'nope' });
  });

  it('17:00 以后还有待回应的事件：先回应，再还车', () => {
    const world = eventWorld({ 1201: stayover() }, [{ type: 'impostor', at: 0 }]);
    const done = play(world, waitUntil(world, rested(world), 494), act.service(1201));
    expect(done.minute).toBe(510);
    expect(legalActions(world, done)).toEqual([act.respond('refuse'), act.respond('open')]);
    expectIllegal(world, done, act.finish());
    const finished = play(world, done, act.respond('refuse'), act.finish());
    expect(finished.ended).toBe('hardStop');
  });
});

describe('按规矩回应：properResponse 和幽灵', () => {
  const options = [
    { id: 'quick', minutes: 0, violation: true, endsShift: false },
    { id: 'end', minutes: 0, violation: false, endsShift: true },
    { id: 'right', minutes: 3, violation: false, endsShift: false },
    { id: 'also', minutes: 1, violation: false, endsShift: false },
  ];
  const prompt: EventPrompt = { key: 'impostor', type: 'impostor', at: 0, room: 1201, options };

  it('选第一个既不违规也不判负的选项；没有待回应的事件或者没有这样的选项时抛错', () => {
    expect(properResponse([prompt])).toEqual(act.respond('right'));
    expect(() => properResponse([])).toThrow();
    expect(() => properResponse([{ ...prompt, options: options.slice(0, 2) }])).toThrow();
  });

  it('新手和手写规则有待回应的事件时按规矩回应', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable: false }]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    const view = deepFreeze(observe(world, state));
    expect(novice(view, world.params)).toEqual(act.respond('register'));
    expect(rulebook(view, world.params)).toEqual(act.respond('register'));
  });

  it('千里眼老手的候选里没有违规和判负的选项', () => {
    const world = eventWorld({ 1201: departure() }, [
      { type: 'lostProperty', room: 1201, valuable: false },
      { type: 'impostor', at: 0 },
    ]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    expect(clairvoyantCandidates(world, state, novice).map((candidate) => candidate.action)).toEqual([act.respond('register')]);
    const next = play(world, state, act.respond('register'));
    expect(clairvoyantCandidates(world, next, rulebook).map((candidate) => candidate.action)).toEqual([act.respond('refuse')]);
  });
});

describe('eventPrompt', () => {
  it('弹出的样子：失物按贵不贵重给登记的分钟数，冒充者在做完的那间房弹出；每次新建对象', () => {
    const params = HAND_PARAMS.standard;
    const lost = { type: 'lostProperty', room: 1204, valuable: true } as const;
    expect(eventPrompt(lost, 35, 1204, params)).toStrictEqual({
      key: 'lostProperty:1204',
      type: 'lostProperty',
      at: 35,
      room: 1204,
      valuable: true,
      options: [
        { id: 'register', minutes: params.events.lostProperty.valuableMinutes, violation: false, endsShift: false },
        { id: 'ignore', minutes: 0, violation: true, endsShift: false },
      ],
    });
    expect(eventPrompt({ ...lost, valuable: false }, 35, 1204, params).options[0]?.minutes).toBe(
      params.events.lostProperty.minutes,
    );
    expect(eventPrompt({ type: 'impostor', at: 30 }, 35, 1201, params)).toStrictEqual({
      key: 'impostor',
      type: 'impostor',
      at: 35,
      room: 1201,
      options: [
        { id: 'refuse', minutes: params.events.impostor.minutes, violation: false, endsShift: false },
        { id: 'open', minutes: 0, violation: true, endsShift: true },
      ],
    });
    expect(eventPrompt(lost, 35, 1204, params)).not.toBe(eventPrompt(lost, 35, 1204, params));
  });

  it('失物的房号和做完的房间对不上时抛错，不悄悄弹出标识对不上的失物', () => {
    expect(errorOf(() => eventPrompt({ type: 'lostProperty', room: 1204, valuable: false }, 35, 1203, HAND_PARAMS.standard))).toMatch(
      '失物掷在 1204，不是做完的 1203',
    );
  });
});

describe('eventKeyOf', () => {
  it('绑定房间的四种是类型加房号，每班至多一个的三种只写类型；掷好的事件和日志里的记录一样', () => {
    expect(eventKeyOf({ type: 'showerNoise', room: 1201 })).toBe('showerNoise:1201');
    expect(eventKeyOf({ type: 'guestReturns', room: 1302, afterWork: 3, outcome: 'continue' })).toBe('guestReturns:1302');
    expect(eventKeyOf({ type: 'maintenance', room: 1207 })).toBe('maintenance:1207');
    expect(eventKeyOf({ type: 'lostProperty', room: 1204, valuable: true })).toBe('lostProperty:1204');
    expect(eventKeyOf({ type: 'rushRequest', room: 1205, at: 160 })).toBe('rushRequest');
    expect(eventKeyOf({ type: 'extraTowels', at: 40 })).toBe('extraTowels');
    expect(eventKeyOf({ type: 'impostor', at: 40 })).toBe('impostor');
    expect(eventKeyOf({ type: 'rushRequest', at: 160, room: 1205, deadline: 205 })).toBe('rushRequest');
    expect(eventKeyOf({ type: 'impostor', at: 40, room: 1201 })).toBe('impostor');
  });
});
