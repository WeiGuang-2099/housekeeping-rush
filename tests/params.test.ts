import { describe, expect, it } from 'vitest';
import { SHIFT_START_OF_DAY, toClock } from '../src/engine/clock';
import { allRooms, placeOf, walkMinutes } from '../src/engine/layout';
import { PARAMS, tierForWeekday, type MessDistribution, type Params, type Tier } from '../src/engine/params';
import { cleanMinutes } from '../src/engine/rules';
import type { MessLevel, Minute, RoomKind } from '../src/engine/types';
import { BUS_PARAMS, ODD_PARAMS } from './helpers/params';
import { objectsIn } from './helpers/play';

const TIERS: Tier[] = ['standard', 'tight', 'weekend'];
const KINDS: RoomKind[] = ['departure', 'stayover', 'dnd'];
const MESS_LEVELS: MessLevel[] = ['tidy', 'normal', 'disaster'];

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const messTotal = (mess: MessDistribution): number => mess.tidy + mess.normal + mess.disaster;

describe.each(TIERS)('params：%s 档', (tier) => {
  const params = PARAMS[tier];

  it('档位名和键一致', () => {
    expect(params.tier).toBe(tier);
  });

  it('三种房型的数量加起来等于房间总数', () => {
    const { departures, stayovers, dnd } = params.mix;
    expect(departures + stayovers + dnd).toBe(allRooms(params).length);
    expect(allRooms(params).length).toBe(15);
  });

  it('房号不重复', () => {
    const rooms = allRooms(params);
    expect(new Set(rooms).size).toBe(rooms.length);
  });

  it('退房时间分布的比例之和为 1', () => {
    const { beforeStart, early, late, lateCheckout } = params.checkout;
    expect(sum([beforeStart.share, early.share, late.share, lateCheckout.share])).toBeCloseTo(1, 10);
  });

  it('线索的出现比例之和为 1', () => {
    expect(sum(Object.values(params.stayClues).map((clue) => clue.share))).toBeCloseTo(1, 10);
    expect(sum(Object.values(params.departureClues).map((clue) => clue.share))).toBeCloseTo(1, 10);
  });

  it('每条线索的脏乱概率之和为 1', () => {
    for (const clue of Object.values(params.stayClues)) expect(messTotal(clue.mess)).toBeCloseTo(1, 10);
    for (const clue of Object.values(params.departureClues)) expect(messTotal(clue.mess)).toBeCloseTo(1, 10);
  });

  it('休息窗口在班次之内，贵宾时限在强制下班之前', () => {
    const { breakEarliest, breakLatest, breakMinutes, targetFinish, hardStop } = params.shift;
    expect(breakEarliest).toBeGreaterThan(0);
    expect(breakLatest).toBeGreaterThan(breakEarliest);
    expect(breakLatest + breakMinutes).toBeLessThan(hardStop);
    expect(targetFinish).toBeLessThan(hardStop);
    for (const deadline of params.vipDeadlines) expect(deadline).toBeLessThan(hardStop);
  });

  it('开工前的时刻是负整数，生成用到的时间窗都是不早于开工的非空整数区间', () => {
    const { shift, checkout, stayClues, guests, dnd } = params;
    expect(Number.isInteger(shift.beforeStart)).toBe(true);
    expect(shift.beforeStart).toBeLessThan(0);
    expect(Number.isInteger(checkout.lateCheckout.at)).toBe(true);
    expect(checkout.lateCheckout.at).toBeGreaterThanOrEqual(0);

    // 时间窗 [from, to) 左闭右开。出门时间窗要算上周末档的整体推迟。
    const windows: [string, number, number][] = [
      ['退房早段', checkout.early.from, checkout.early.to],
      ['退房晚段', checkout.late.from, checkout.late.to],
      ['摘牌', dnd.liftFrom, dnd.liftTo],
      ...Object.entries(stayClues).map(
        ([clue, { leaveFrom, leaveTo }]): [string, number, number] => [
          `${clue} 出门`,
          leaveFrom + guests.leaveDelay,
          leaveTo + guests.leaveDelay,
        ],
      ),
    ];
    for (const [label, from, to] of windows) {
      expect(Number.isInteger(from) && Number.isInteger(to), label).toBe(true);
      expect(from, label).toBeGreaterThanOrEqual(0);
      expect(to, label).toBeGreaterThan(from);
    }
  });

  it('贵宾房不多于退房房，布草车至少装得下一间退房房', () => {
    expect(params.vipDeadlines.length).toBeLessThanOrEqual(params.mix.departures);
    expect(params.cart.capacity).toBeGreaterThanOrEqual(params.rooms.departure.linen);
  });

  it('事件的概率都在 0 到 1 之间；催房、加送毛巾、冒充者的时段是开工以后、17:00 以前的非空整数区间，催房的从 1 分钟起', () => {
    const ev = params.events;
    const chances: [string, number][] = [
      ['showerNoise.chancePerStayover', ev.showerNoise.chancePerStayover],
      ['guestReturns.chancePerStayover', ev.guestReturns.chancePerStayover],
      ['guestReturns.continueChance', ev.guestReturns.continueChance],
      ['rushRequest.chancePerShift', ev.rushRequest.chancePerShift],
      ['extraTowels.chancePerShift', ev.extraTowels.chancePerShift],
      ['maintenance.chancePerRoom', ev.maintenance.chancePerRoom],
      ['lostProperty.chancePerDeparture', ev.lostProperty.chancePerDeparture],
      ['lostProperty.valuableShare', ev.lostProperty.valuableShare],
      ['impostor.chancePerShift', ev.impostor.chancePerShift],
    ];
    for (const [name, chance] of chances) {
      expect(chance, name).toBeGreaterThanOrEqual(0);
      expect(chance, name).toBeLessThanOrEqual(1);
    }
    // 时段 [from, to) 左闭右开，掷出来的是 from 到 to - 1 之间的整数分钟：to 不晚于 17:00，掷出来的时刻就都早于 17:00。
    const windows: [string, number, number][] = [
      ['rushRequest', ev.rushRequest.from, ev.rushRequest.to],
      ['extraTowels', ev.extraTowels.from, ev.extraTowels.to],
      ['impostor', ev.impostor.from, ev.impostor.to],
    ];
    for (const [label, from, to] of windows) {
      expect(Number.isInteger(from) && Number.isInteger(to), label).toBe(true);
      expect(from, label).toBeGreaterThanOrEqual(0);
      expect(to, label).toBeGreaterThan(from);
      expect(to, label).toBeLessThanOrEqual(params.shift.hardStop);
    }
    // 催房发生在开始早于那一刻、结束不早于那一刻的动作里。没有动作在 0 分钟以前开始，0 分钟催的永远不会发生。
    expect(ev.rushRequest.from).toBeGreaterThanOrEqual(1);
  });
});

describe.each(TIERS)('params 的时间：%s 档', (tier) => {
  const params = PARAMS[tier];

  it('各项动作耗时和步行时间都是正整数', () => {
    const durations: [string, number][] = [
      ['callMinutes', params.callMinutes],
      ['knockRefusedMinutes', params.knockRefusedMinutes],
      ['restockMinutes', params.cart.restockMinutes],
      ['returnCartMinutes', params.shift.returnCartMinutes],
      ['waitStepMinutes', params.waitStepMinutes],
      ['breakMinutes', params.shift.breakMinutes],
      ['walkMinutesPerDoor', params.layout.walkMinutesPerDoor],
      ['liftMinutes', params.layout.liftMinutes],
    ];
    for (const [name, minutes] of durations) {
      expect(Number.isInteger(minutes), name).toBe(true);
      expect(minutes, name).toBeGreaterThan(0);
    }
  });

  it('事件的分钟数和份数都是正整数', () => {
    // 淋浴声和加送毛巾一定要至少 1 分钟：已经站在门口时听到淋浴声，或者在出发的门位上就被叫住加送毛巾、接着在门口回头，
    // 这一步只花它们的分钟数。共用驱动函数 runShift 的步数上界靠回应以外的每个动作至少 1 分钟。
    const ev = params.events;
    const amounts: [string, number][] = [
      ['showerNoise.minutes', ev.showerNoise.minutes],
      ['showerNoise.retryAfter', ev.showerNoise.retryAfter],
      ['guestReturns.comeBackAfter', ev.guestReturns.comeBackAfter],
      ['rushRequest.minutesAllowed', ev.rushRequest.minutesAllowed],
      ['extraTowels.minutes', ev.extraTowels.minutes],
      ['extraTowels.linen', ev.extraTowels.linen],
      ['maintenance.minutes', ev.maintenance.minutes],
      ['lostProperty.minutes', ev.lostProperty.minutes],
      ['lostProperty.valuableMinutes', ev.lostProperty.valuableMinutes],
      ['impostor.minutes', ev.impostor.minutes],
    ];
    for (const [name, value] of amounts) {
      expect(Number.isInteger(value), name).toBe(true);
      expect(value, name).toBeGreaterThan(0);
    }
  });

  it('每种房型的基础时间乘最小的脏乱系数不小于 1', () => {
    // 最小的系数是整洁的 0.8：退房房 30 × 0.8 = 24，续住房 15 × 0.8 = 12（请勿打扰房用续住房的）。
    const smallest = Math.min(...MESS_LEVELS.map((mess) => params.messMultiplier[mess]));
    expect(params.rooms.departure.baseMinutes * smallest).toBeGreaterThanOrEqual(1);
    expect(params.rooms.stayover.baseMinutes * smallest).toBeGreaterThanOrEqual(1);
    for (const kind of KINDS) {
      for (const mess of MESS_LEVELS) expect(cleanMinutes(kind, mess, params), `${kind} ${mess}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('每种房型乘每档脏乱系数都得到整数分钟', () => {
    for (const kind of KINDS) {
      for (const mess of MESS_LEVELS) {
        expect(() => cleanMinutes(kind, mess, params), `${kind} ${mess}`).not.toThrow();
        expect(Number.isInteger(cleanMinutes(kind, mess, params)), `${kind} ${mess}`).toBe(true);
      }
    }
  });

  it('固定时刻都是整数分钟，回来时间的取整步长是正整数', () => {
    // 引擎只用整数分钟，这些时刻和步长也都应当是整数。例如 hardStop 为 509.5 时，509 分钟的等待上限变成 0.5，
    // 这时还有房间没做就什么都做不了。generate 不检查它们，三档参数由这里检查。
    const { hardStop, breakEarliest, breakLatest, targetFinish } = params.shift;
    const moments: [string, number][] = [
      ['hardStop', hardStop],
      ['breakEarliest', breakEarliest],
      ['breakLatest', breakLatest],
      ['targetFinish', targetFinish],
      ...params.vipDeadlines.map((deadline, index): [string, number] => [`vipDeadlines[${index}]`, deadline]),
    ];
    for (const [name, minute] of moments) expect(Number.isInteger(minute), name).toBe(true);
    expect(Number.isInteger(params.comeBackRounding), 'comeBackRounding').toBe(true);
    expect(params.comeBackRounding, 'comeBackRounding').toBeGreaterThan(0);
  });

  it('开工时刻能被回来时间的取整步长整除，按开工后的分钟取整和按钟点取整一致', () => {
    // 08:30 是当天第 510 分钟，510 = 34 × 15。
    expect(SHIFT_START_OF_DAY % params.comeBackRounding).toBe(0);
  });

  it('新手 12:30 固定休息：休息时刻是 240，是整数分钟，不早于 10:30、早于 14:30，到了它就一定能休息', () => {
    const { breakAt } = params.novice;
    const { breakEarliest, breakLatest } = params.shift;
    expect(breakAt).toBe(240);
    expect(toClock(breakAt)).toBe('12:30');
    expect(Number.isInteger(breakAt)).toBe(true);
    // 到了 breakAt，到达服务间的时刻不早于它，也就不早于 breakEarliest，休息合法；
    // 早于 breakLatest，所以 14:30 起只能休息的时候，新手早就该休息了，两条规则不会打架。
    expect(breakAt).toBeGreaterThanOrEqual(breakEarliest);
    expect(breakAt).toBeLessThan(breakLatest);
  });

  it('全知的束宽是正整数：24', () => {
    const { beamWidth } = params.oracle;
    expect(beamWidth).toBe(24);
    expect(Number.isInteger(beamWidth)).toBe(true);
    expect(beamWidth).toBeGreaterThanOrEqual(1);
  });

  it('手写规则的两个数：期望问出 1 间新消息就打电话（要大于 0），客人还在的概率高于 0.5 的房间先不去（在 0 到 1 之间）', () => {
    const { callNews, maxRisk } = params.rulebook;
    expect(callNews).toBe(1);
    expect(callNews).toBeGreaterThan(0);
    expect(maxRisk).toBe(0.5);
    expect(maxRisk).toBeGreaterThanOrEqual(0);
    expect(maxRisk).toBeLessThanOrEqual(1);
  });

  it('老手的两个数：每一步抽 60 个世界（整数，至少 2 个才算得出标准误），平均早出 1 个标准误以上才偏离手写规则（不能是负数）', () => {
    const { scenarios, deviateErrors } = params.veteran;
    expect(scenarios).toBe(60);
    expect(Number.isInteger(scenarios)).toBe(true);
    expect(scenarios).toBeGreaterThanOrEqual(2);
    expect(deviateErrors).toBe(1);
    expect(deviateErrors).toBeGreaterThanOrEqual(0);
  });

  it('赶车的几个数：20 分钟一班，抽 600 个世界，松紧四档是五、四、三、两成，3% 以内算定了，差四成算定成败（先拿 120 个看一眼），五班里赶上三班', () => {
    expect(params.bus).toEqual({
      every: 20,
      scenarios: 600,
      share: { loose: 0.5, normal: 0.4, tight: 0.3, hard: 0.2 },
      settled: 0.03,
      decides: 0.4,
      glance: { scenarios: 120, short: 0.15 },
      card: { rounds: 5, need: 3 },
    });
    expectBusFits(params.bus);
  });

  it('打给主管 3 分钟；捡到贵重物品要登记再打一通电话，分钟数正好是两样加起来：电话的价钱改了，它要跟着改', () => {
    const { minutes, valuableMinutes } = params.events.lostProperty;
    expect(params.callMinutes).toBe(3);
    expect(valuableMinutes).toBe(minutes + params.callMinutes);
  });

  it('最晚的强制休息也在 17:00 之前结束：按现有参数是 457（16:07）', () => {
    const { breakLatest, breakMinutes, hardStop } = params.shift;
    const service = params.layout.servicePoint;
    const roomPlaces = allRooms(params).map((room) => placeOf(room, params));
    // 人能停留的位置：服务间和各个房间门位。
    const positions = [service, ...roomPlaces];
    const max = (values: number[]): number => Math.max(...values);
    // 任意位置到任意房间的最远步行：12 楼门位 4 到 13 楼门位 4，(4 + 4) × 1 + 4 = 12。
    const farthestToRoom = max(positions.flatMap((from) => roomPlaces.map((to) => walkMinutes(from, to, params))));
    // 回服务间的最远步行：13 楼门位 4，(4 + 0) × 1 + 4 = 8。
    const farthestToService = max(positions.map((from) => walkMinutes(from, service, params)));
    // 最长的打扫：灾难级退房房 30 × 1.6 = 48。
    const longestClean = max(KINDS.flatMap((kind) => MESS_LEVELS.map((mess) => cleanMinutes(kind, mess, params))));
    // 最长的单个非休息动作：max(12 + 48, 12 + 1, 8 + 5, 3, 5) = 60。
    const longestAction = max([
      farthestToRoom + longestClean,
      farthestToRoom + params.knockRefusedMinutes,
      farthestToService + params.cart.restockMinutes,
      params.callMinutes,
      params.waitStepMinutes,
    ]);
    // 14:29 开始最长的动作，做完再从最远处走回服务间休息：(360 - 1) + 60 + 8 + 30 = 457。
    const latestBreakEnd = breakLatest - 1 + longestAction + farthestToService + breakMinutes;
    expect(latestBreakEnd).toBeLessThan(hardStop);
    expect(latestBreakEnd).toBe(457);
    expect(toClock(latestBreakEnd)).toBe('16:07');
  });

  it('算上事件，最晚的强制休息也在 17:00 之前结束：按现有参数是 468（16:18）', () => {
    // 457 再加：加送毛巾 2 分钟，做完报修 2 分钟，接着回应贵重失物 6 分钟和冒充者 1 分钟，457 + 2 + 2 + 6 + 1 = 468。
    const end = latestBreakEndWithEvents(params);
    expect(end).toBeLessThan(params.shift.hardStop);
    expect(end).toBe(468);
    expect(toClock(end)).toBe('16:18');
  });
});

/** 赶车的几个数（params.bus）要守的约束。三档和性质测试用的 ODD_PARAMS 都查。 */
function expectBusFits({ every, scenarios, share, settled, decides, glance, card }: Params['bus']): void {
  // 车从整点数起：一小时排得下整数班，每个整点才都有一班。不大于 0 的话，往前往后找车的循环停不下来。
  expect(Number.isInteger(every), 'every').toBe(true);
  expect(every, 'every').toBeGreaterThan(0);
  expect(60 % every, 'every').toBe(0);
  expect(Number.isInteger(scenarios), 'scenarios').toBe(true);
  expect(scenarios, 'scenarios').toBeGreaterThan(0);
  // 从松到紧，要赶的那班赶得上的把握越来越小，都在 0 和 1 之间。
  const { loose, normal, tight, hard } = share;
  expect(loose, 'loose').toBeLessThan(1);
  expect(normal, 'normal').toBeLessThan(loose);
  expect(tight, 'tight').toBeLessThan(normal);
  expect(hard, 'hard').toBeLessThan(tight);
  expect(hard, 'hard').toBeGreaterThan(0);
  // 两头的界线在四档以外：刚定下来的那班车，不会一开工就写赶不上了或者稳了。
  expect(settled, 'settled').toBeGreaterThan(0);
  expect(settled, 'settled').toBeLessThan(hard);
  expect(1 - settled, '1 - settled').toBeGreaterThan(loose);
  expect(decides, 'decides').toBeGreaterThan(0);
  expect(decides, 'decides').toBeLessThanOrEqual(1);
  // 先看一眼用的世界要比全部的少，不然白看；放宽的那一点要小于 decides，不然哪扇门都过得了这一眼。
  expect(Number.isInteger(glance.scenarios), 'glance.scenarios').toBe(true);
  expect(glance.scenarios, 'glance.scenarios').toBeGreaterThan(0);
  expect(glance.scenarios, 'glance.scenarios').toBeLessThan(scenarios);
  expect(glance.short, 'glance.short').toBeGreaterThan(0);
  expect(glance.short, 'glance.short').toBeLessThan(decides);
  // 赶上几班就过，不能多过一张卡的班数。
  for (const [name, value] of Object.entries(card)) {
    expect(Number.isInteger(value), name).toBe(true);
    expect(value, name).toBeGreaterThan(0);
  }
  expect(card.need, 'need').toBeLessThanOrEqual(card.rounds);
}

/**
 * 算上事件以后，最晚的强制休息结束的时刻：14:29 开始最长的动作，做完回应弹出来的事件，再从最远处走回服务间休息。
 * 打扫做完还要报修；淋浴声和敲门被拒都比打扫完短，客人回来只会让动作提前结束，前台催房不花时间。
 * 加送毛巾一班至多一次，落在这个动作途中或者走回服务间的路上都一样多。做完一间房时失物（贵重的更久）和冒充者可能一起弹出，
 * 要先回应才能去休息。
 */
function latestBreakEndWithEvents(params: Params): Minute {
  const ev = params.events;
  const service = params.layout.servicePoint;
  const roomPlaces = allRooms(params).map((room) => placeOf(room, params));
  const positions = [service, ...roomPlaces];
  const farthestToRoom = Math.max(...positions.flatMap((from) => roomPlaces.map((to) => walkMinutes(from, to, params))));
  const farthestToService = Math.max(...positions.map((from) => walkMinutes(from, service, params)));
  const longestClean = Math.max(...KINDS.flatMap((kind) => MESS_LEVELS.map((mess) => cleanMinutes(kind, mess, params))));
  const longestAction = Math.max(
    farthestToRoom + longestClean + ev.maintenance.minutes,
    farthestToRoom + params.knockRefusedMinutes,
    farthestToRoom + ev.showerNoise.minutes,
    farthestToService + params.cart.restockMinutes,
    params.callMinutes,
    params.waitStepMinutes,
  );
  const responses = Math.max(ev.lostProperty.minutes, ev.lostProperty.valuableMinutes) + ev.impostor.minutes;
  const { breakLatest, breakMinutes } = params.shift;
  return breakLatest - 1 + longestAction + ev.extraTowels.minutes + responses + farthestToService + breakMinutes;
}

describe('性质测试用的 ODD_PARAMS', () => {
  it('算上事件，最晚的强制休息也在 17:00（480）之前结束：445（tests/helpers/params.ts 里写的数）', () => {
    expect(latestBreakEndWithEvents(ODD_PARAMS)).toBe(445);
    expect(latestBreakEndWithEvents(ODD_PARAMS)).toBeLessThan(ODD_PARAMS.shift.hardStop);
  });

  it('赶车的几个数换掉以后，约束照样守着（BUS_PARAMS 用的是同一份）', () => {
    expectBusFits(ODD_PARAMS.bus);
    expect(BUS_PARAMS.bus).toBe(ODD_PARAMS.bus);
  });
});

describe('难度档之间的差别', () => {
  it('紧档只比标准档少两份布草', () => {
    expect(PARAMS.standard.cart.capacity).toBe(8);
    expect(PARAMS.tight.cart.capacity).toBe(6);
    expect(PARAMS.tight.vipDeadlines).toEqual(PARAMS.standard.vipDeadlines);
  });

  it('周末档多一个贵宾，客人出门晚 30 分钟', () => {
    expect(PARAMS.weekend.cart.capacity).toBe(6);
    expect(PARAMS.weekend.vipDeadlines).toHaveLength(3);
    expect(PARAMS.weekend.guests.leaveDelay).toBe(30);
    expect(PARAMS.standard.guests.leaveDelay).toBe(0);
  });

  it('新手的数值三档相同：紧档和周末档共用标准档的那个对象', () => {
    expect(PARAMS.tight.novice).toBe(PARAMS.standard.novice);
    expect(PARAMS.weekend.novice).toBe(PARAMS.standard.novice);
  });

  it('全知的数值三档相同：紧档和周末档共用标准档的那个对象', () => {
    expect(PARAMS.tight.oracle).toBe(PARAMS.standard.oracle);
    expect(PARAMS.weekend.oracle).toBe(PARAMS.standard.oracle);
  });

  it('手写规则的数值三档相同：紧档和周末档共用标准档的那个对象', () => {
    expect(PARAMS.tight.rulebook).toBe(PARAMS.standard.rulebook);
    expect(PARAMS.weekend.rulebook).toBe(PARAMS.standard.rulebook);
  });

  it('老手的数值三档相同：紧档和周末档共用标准档的那个对象', () => {
    expect(PARAMS.tight.veteran).toBe(PARAMS.standard.veteran);
    expect(PARAMS.weekend.veteran).toBe(PARAMS.standard.veteran);
  });

  it('赶车的数值三档相同：紧档和周末档共用标准档的那个对象', () => {
    expect(PARAMS.tight.bus).toBe(PARAMS.standard.bus);
    expect(PARAMS.weekend.bus).toBe(PARAMS.standard.bus);
  });

  it('难度随星期递增', () => {
    expect([1, 2, 3].map(tierForWeekday)).toEqual(['standard', 'standard', 'standard']);
    expect([4, 5].map(tierForWeekday)).toEqual(['tight', 'tight']);
    expect([6, 0].map(tierForWeekday)).toEqual(['weekend', 'weekend']);
  });
});

describe('PARAMS 深度冻结', () => {
  it('从 PARAMS 能走到的每个对象和数组都冻结了', () => {
    const objects = objectsIn(PARAMS);
    // 先确认确实走到了各层的对象和数组，免得什么都没收集到时空过：
    // 三档共用的子对象（紧档和周末档由标准档展开）、各档自己的子对象、楼层和房号的数组、最深处的脏乱概率。
    const samples: object[] = [
      PARAMS,
      PARAMS.standard,
      PARAMS.tight,
      PARAMS.weekend,
      PARAMS.standard.shift,
      PARAMS.tight.cart,
      PARAMS.weekend.guests,
      PARAMS.weekend.vipDeadlines,
      PARAMS.standard.layout.floors,
      PARAMS.standard.layout.servicePoint,
      ...PARAMS.standard.layout.floors.map((plan) => plan.rooms),
      PARAMS.standard.stayClues.family.mess,
      PARAMS.standard.events.rushRequest,
      PARAMS.tight.events.extraTowels,
      PARAMS.weekend.events.impostor,
      PARAMS.weekend.novice,
      PARAMS.weekend.oracle,
      PARAMS.weekend.rulebook,
      PARAMS.weekend.veteran,
      PARAMS.weekend.bus,
      PARAMS.weekend.bus.share,
      PARAMS.weekend.bus.card,
    ];
    for (const sample of samples) expect(objects.has(sample)).toBe(true);
    expect([...objects].filter((object) => !Object.isFrozen(object))).toEqual([]);
  });

  it('给一个字段赋值抛 TypeError，值不变', () => {
    // 测试文件是 ES 模块，在严格模式下运行：给冻结对象的字段赋值会抛 TypeError。
    const { cart } = PARAMS.tight;
    const capacity = cart.capacity;
    try {
      expect(() => {
        cart.capacity = capacity + 1;
      }).toThrow(TypeError);
    } finally {
      // 没冻结时上面的赋值会成功：改回原值，免得影响同一文件里的其他用例。冻结时值没变，不会走到这里的赋值。
      if (cart.capacity !== capacity) cart.capacity = capacity;
    }
    // 紧档的布草车仍是 6 份。
    expect(PARAMS.tight.cart.capacity).toBe(6);
  });
});
