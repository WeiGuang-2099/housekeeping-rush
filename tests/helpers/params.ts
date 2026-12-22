/**
 * 性质测试用的一套参数 ODD_PARAMS，以及确认它和三档确实都不同的 numbersUsedByRules、numbersUsedByScore、
 * numbersUsedByNovice、numbersUsedByOracle、numbersUsedByGenerateEvents；手写规则和老手另用一套 RULEBOOK_PARAMS，以及
 * numbersUsedByRulebook、numbersUsedByVeteran；赶车这一块（把握、今天的车、定成败的门、余量）另用一套 BUS_PARAMS，以及
 * numbersUsedByOdds、numbersUsedByBus、numbersUsedBySlack（见它们的说明）。
 *
 * ODD_PARAMS 的楼层和房号，以及 rules 用到的每项数值（见 numbersUsedByRules，含事件的分钟数和份数）、score 用到的每项数值
 * （见 numbersUsedByScore）、新手用到的每项数值（见 numbersUsedByNovice）、全知用到的每项数值
 * （见 numbersUsedByOracle）、掷事件（generateEvents）用到的概率和时段（见 numbersUsedByGenerateEvents）、赶车自己的几个数
 * （params.bus，见 numbersUsedByBus）都和三档不同，用来检查 rules、legalActionsForView、score、新手、全知、generateEvents
 * 和赶车的数值都从传入的参数读。
 * 其余各项里，下面这些沿用标准档：tier 仍是 'standard'；客人、线索、退房和请勿打扰的分布，星级就是标准档的
 * 同一个对象；退房房和续住房的间数、服务间的门位也和标准档相同。开工前的时刻（-45）、目标下班时间（400）、
 * 请勿打扰房的间数（3）和贵宾时限（[250]）也换了，和三档都不同，但 rules 和 score 不读它们（score 读的贵宾时限
 * 是 World 里每间房的 vipDeadline）。要检查别的模块的数值都从参数读，先像 numbersUsedByRules 那样
 * 列出它用到的数值，确认和三档都不同。
 */

import { allRooms } from '../../src/engine/layout';
import { PARAMS, type Params } from '../../src/engine/params';

/**
 * rules、score、新手和全知用到的每项数值都和三档不同的参数：楼层和房号、服务间所在楼层、步行和电梯、各项耗时、布草、
 * 脏乱系数、休息窗口、17:00、三项罚时、新手的休息时刻和全知的束宽都换了。rules 或 score 里只要有一处没从 world.params 读
 * （写死了数值，或直接引用 PARAMS），tests/rules.property.test.ts 里"数值都从 world.params 读"的性质，或者
 * tests/score.property.test.ts、tests/score.test.ts 里用 ODD_PARAMS 跑的计分就会失败；新手没从传入的 params 读，
 * tests/novice.property.test.ts 里用 ODD_PARAMS 跑的"对照新手规则"和 tests/novice.test.ts 里用 ODD_PARAMS 的用例就会失败；
 * 全知的模型没从 world.params 读，tests/oracle.property.test.ts 里用 ODD_PARAMS 重放计划、核对成绩就会对不上；
 * 事件的分钟数和份数没从 world.params 读，tests/events.property.test.ts 里用 ODD_PARAMS 跑的参照模型就会对不上；
 * generateEvents 的概率和时段没从传入的参数读，tests/generate-events.test.ts 里 ODD_PARAMS 的统计和时段检查就会失败。
 * 最晚的强制休息：任意位置到任意房间最远是 {3, 3} 到 {5, 5}，(3 + 5) × 2 + 3 = 19 分钟；最长的打扫是 40 × 1.5 = 60；
 * 回服务间 {5, 0} 最远是 {5, 5}，5 × 2 = 10 分钟。(300 - 1) + (19 + 60) + 10 + 20 = 408，仍在 480 之前结束。
 * 算上事件：途中加送毛巾 5 分钟、做完报修 8 分钟，再回应贵重失物 12 分钟和冒充者 11 分钟，408 + 5 + 8 + 12 + 11 = 444，
 * 也在 480 之前结束。
 */
export const ODD_PARAMS: Params = {
  ...PARAMS.standard,
  shift: {
    beforeStart: -45,
    targetFinish: 400,
    hardStop: 480,
    breakEarliest: 100,
    breakLatest: 300,
    breakMinutes: 20,
    returnCartMinutes: 7,
  },
  layout: {
    floors: [
      { floor: 3, rooms: [301, 302, 303, 304, 305, 306] },
      { floor: 5, rooms: [501, 502, 503, 504, 505, 506, 507, 508, 509, 510] },
    ],
    servicePoint: { floor: 5, door: 0 },
    walkMinutesPerDoor: 2,
    liftMinutes: 3,
  },
  mix: { departures: 6, stayovers: 7, dnd: 3 },
  // 退房房 30、50、60 分钟，续住房和请勿打扰房 15、25、30 分钟，都是整数。
  rooms: { departure: { baseMinutes: 40, linen: 3 }, stayover: { baseMinutes: 20, linen: 2 } },
  messMultiplier: { tidy: 0.75, normal: 1.25, disaster: 1.5 },
  cart: { capacity: 7, restockMinutes: 4 },
  callMinutes: 3,
  knockRefusedMinutes: 2,
  waitStepMinutes: 4,
  // 08:30 是当天第 510 分钟，能被 10 整除。
  comeBackRounding: 10,
  vipDeadlines: [250],
  // 三项各不相同，也和三档的 30、20、45 都不同。
  penalties: { vipLate: 35, rushLate: 25, unfinished: 50 },
  // 新手的休息时刻：三档都是 240（12:30）。200 在这套参数的休息窗口 [100, 300) 里，也不等于 100 和 300，
  // 新手写死 240、或者错读成 breakEarliest、breakLatest，都会在 200 之后的第一个决策点和这里对不上。
  novice: { breakAt: 200 },
  // 全知的束宽：三档都是 24。
  oracle: { beamWidth: 10 },
  // 老手抽的世界数，和偏离手写规则的门槛：三档都是 60 和 1。
  veteran: { scenarios: 12, deviateErrors: 1.5 },
  // 赶车：三档都是 20 分钟一班，抽 600 个世界，松紧 0.5、0.4、0.3、0.2，0.03 以内算定了，差 0.4 算定成败的门（先拿 120 个世界
  // 看一眼，还差 0.15 以上就算了），5 班赶上 3 班。
  // 12 分钟一班照样停在整点上；开工的 08:30 不在班次上（510 = 42 × 12 + 6），忘了从整点数起就对不上。抽 40 个，画主界面的测试快一些。
  bus: {
    every: 12,
    scenarios: 40,
    share: { loose: 0.55, normal: 0.45, tight: 0.35, hard: 0.25 },
    settled: 0.05,
    decides: 0.3,
    glance: { scenarios: 15, short: 0.1 },
    card: { rounds: 7, need: 4 },
  },
  // 事件。rules 读的分钟数和份数（numbersUsedByRules）都和三档不同，彼此也不同，也避开这套参数里别的耗时
  // （2、3、4、7、10、20）：读错了一项，会和应当读的那项对不上。generateEvents 读的概率和时段
  // （numbersUsedByGenerateEvents）也都和三档不同；时段都在这套参数的 17:00（480）以前。
  events: {
    showerNoise: { chancePerStayover: 0.08, minutes: 6, retryAfter: 25 },
    guestReturns: { chancePerStayover: 0.1, continueChance: 0.3, comeBackAfter: 35 },
    rushRequest: { chancePerShift: 0.6, from: 120, to: 280, minutesAllowed: 50 },
    extraTowels: { chancePerShift: 0.4, from: 20, to: 400, minutes: 5, linen: 2 },
    maintenance: { chancePerRoom: 0.08, minutes: 8 },
    lostProperty: { chancePerDeparture: 0.25, minutes: 9, valuableShare: 0.4, valuableMinutes: 12 },
    impostor: { chancePerShift: 0.5, from: 60, to: 420, minutes: 11 },
  },
};

/**
 * rules 用到的每一项数值，用来确认 ODD_PARAMS 和三档都不同。事件的分钟数和份数也在里面：淋浴声花几分钟、几分钟以后
 * 才能再来，客人说请稍后再来是几分钟以后，催房给几分钟，加送毛巾花几分钟、给几份，报修几分钟，失物登记（贵重的）几分钟，
 * 拒绝冒充者几分钟。tests/events.property.test.ts 在 ODD_PARAMS 下逐步核对事件的记录和耗时，读错了就对不上。
 */
export function numbersUsedByRules(params: Params): Record<string, number> {
  const ev = params.events;
  return {
    hardStop: params.shift.hardStop,
    breakEarliest: params.shift.breakEarliest,
    breakLatest: params.shift.breakLatest,
    breakMinutes: params.shift.breakMinutes,
    returnCartMinutes: params.shift.returnCartMinutes,
    servicePointFloor: params.layout.servicePoint.floor,
    walkMinutesPerDoor: params.layout.walkMinutesPerDoor,
    liftMinutes: params.layout.liftMinutes,
    roomCount: allRooms(params).length,
    departureBaseMinutes: params.rooms.departure.baseMinutes,
    departureLinen: params.rooms.departure.linen,
    stayoverBaseMinutes: params.rooms.stayover.baseMinutes,
    stayoverLinen: params.rooms.stayover.linen,
    tidy: params.messMultiplier.tidy,
    normal: params.messMultiplier.normal,
    disaster: params.messMultiplier.disaster,
    capacity: params.cart.capacity,
    restockMinutes: params.cart.restockMinutes,
    callMinutes: params.callMinutes,
    knockRefusedMinutes: params.knockRefusedMinutes,
    waitStepMinutes: params.waitStepMinutes,
    comeBackRounding: params.comeBackRounding,
    showerNoiseMinutes: ev.showerNoise.minutes,
    showerNoiseRetryAfter: ev.showerNoise.retryAfter,
    guestReturnsComeBackAfter: ev.guestReturns.comeBackAfter,
    rushMinutesAllowed: ev.rushRequest.minutesAllowed,
    extraTowelsMinutes: ev.extraTowels.minutes,
    extraTowelsLinen: ev.extraTowels.linen,
    maintenanceMinutes: ev.maintenance.minutes,
    lostPropertyMinutes: ev.lostProperty.minutes,
    lostPropertyValuableMinutes: ev.lostProperty.valuableMinutes,
    impostorMinutes: ev.impostor.minutes,
  };
}

/**
 * 掷事件（src/engine/generate.ts 的 generateEvents）读的概率和时段，用来确认 ODD_PARAMS 和三档都不同
 * （tests/generate-events.test.ts 在 ODD_PARAMS 下核对掷出来的时刻落在时段里）。它算客人回来的那一分钟时经由
 * cleanMinutes 读的打扫分钟见 numbersUsedByRules。
 */
export function numbersUsedByGenerateEvents(params: Params): Record<string, number> {
  const ev = params.events;
  return {
    showerNoiseChance: ev.showerNoise.chancePerStayover,
    guestReturnsChance: ev.guestReturns.chancePerStayover,
    continueChance: ev.guestReturns.continueChance,
    rushChance: ev.rushRequest.chancePerShift,
    rushFrom: ev.rushRequest.from,
    rushTo: ev.rushRequest.to,
    extraTowelsChance: ev.extraTowels.chancePerShift,
    extraTowelsFrom: ev.extraTowels.from,
    extraTowelsTo: ev.extraTowels.to,
    maintenanceChance: ev.maintenance.chancePerRoom,
    lostPropertyChance: ev.lostProperty.chancePerDeparture,
    valuableShare: ev.lostProperty.valuableShare,
    impostorChance: ev.impostor.chancePerShift,
    impostorFrom: ev.impostor.from,
    impostorTo: ev.impostor.to,
  };
}

/** score 用到的每一项数值，用来确认 ODD_PARAMS 和三档都不同。 */
export function numbersUsedByScore(params: Params): Record<string, number> {
  return {
    hardStop: params.shift.hardStop,
    vipLate: params.penalties.vipLate,
    rushLate: params.penalties.rushLate,
    unfinished: params.penalties.unfinished,
  };
}

/**
 * 新手（src/policies/novice.ts）直接读的每一项数值，用来确认 ODD_PARAMS 和三档都不同：休息时刻、17:00、
 * 布草车的容量，以及它算步行分钟时 walkMinutes 读的两项。它判定合法动作时经由 legalActionsForView 读的数值
 * 见 numbersUsedByRules。
 */
export function numbersUsedByNovice(params: Params): Record<string, number> {
  return {
    breakAt: params.novice.breakAt,
    hardStop: params.shift.hardStop,
    capacity: params.cart.capacity,
    walkMinutesPerDoor: params.layout.walkMinutesPerDoor,
    liftMinutes: params.layout.liftMinutes,
  };
}

/**
 * 全知（src/policies/oracle.ts）直接读的每一项数值，用来确认 ODD_PARAMS 和三档都不同：束宽，以及它的模型照规则推演
 * （含事件的分钟数和份数）、照 score 计分时读的数值。失物、冒充者的回应分钟数是经由 rules 的 eventPrompt 读的，
 * 也列在这里。它经由 cleanMinutes、walkMinutes、walkPath 读的数值（基础打扫时间、脏乱系数、楼层）见
 * numbersUsedByRules；新手的走法也是它的候选，新手读的见 numbersUsedByNovice。
 */
export function numbersUsedByOracle(params: Params): Record<string, number> {
  const ev = params.events;
  return {
    // 全知的模型照 rules 推演事件（src/policies/oracle.ts 开头第 8 条），读的事件数值和 rules 的一样。
    showerNoiseMinutes: ev.showerNoise.minutes,
    showerNoiseRetryAfter: ev.showerNoise.retryAfter,
    guestReturnsComeBackAfter: ev.guestReturns.comeBackAfter,
    rushMinutesAllowed: ev.rushRequest.minutesAllowed,
    extraTowelsMinutes: ev.extraTowels.minutes,
    extraTowelsLinen: ev.extraTowels.linen,
    maintenanceMinutes: ev.maintenance.minutes,
    lostPropertyMinutes: ev.lostProperty.minutes,
    lostPropertyValuableMinutes: ev.lostProperty.valuableMinutes,
    impostorMinutes: ev.impostor.minutes,
    beamWidth: params.oracle.beamWidth,
    hardStop: params.shift.hardStop,
    breakEarliest: params.shift.breakEarliest,
    breakLatest: params.shift.breakLatest,
    breakMinutes: params.shift.breakMinutes,
    returnCartMinutes: params.shift.returnCartMinutes,
    servicePointFloor: params.layout.servicePoint.floor,
    walkMinutesPerDoor: params.layout.walkMinutesPerDoor,
    liftMinutes: params.layout.liftMinutes,
    departureLinen: params.rooms.departure.linen,
    stayoverLinen: params.rooms.stayover.linen,
    capacity: params.cart.capacity,
    restockMinutes: params.cart.restockMinutes,
    callMinutes: params.callMinutes,
    knockRefusedMinutes: params.knockRefusedMinutes,
    waitStepMinutes: params.waitStepMinutes,
    vipLate: params.penalties.vipLate,
    rushLate: params.penalties.rushLate,
    unfinished: params.penalties.unfinished,
  };
}

/**
 * 手写规则（src/policies/rulebook.ts）、推演和老手的测试用的一套参数：在 ODD_PARAMS 的基础上，把手写规则读的公开分布（每种续住线索
 * 开工时客人在房里的概率和出门的时间窗，客人整体推迟和加成，退房的开工前、早、晚三段和延迟退房的时刻，请勿打扰的摘牌）
 * 和它自己的两个数也换掉，numbersUsedByRulebook 列的每一项都和三档不同。ODD_PARAMS 本身沿用标准档的分布
 * （tests/ui-outline.test.ts 要它们是同一个对象），所以另起一套。各项仍然自洽：退房四段的 share 加起来是 1，时间窗都是
 * 非空的整数分钟区间，延迟退房和摘牌都在 ODD_PARAMS 的 17:00（480）以前；续住线索的 share 和脏乱分布沿用标准档。
 */
export const RULEBOOK_PARAMS: Params = {
  ...ODD_PARAMS,
  checkout: {
    beforeStart: { share: 0.15 },
    early: { share: 0.45, from: 10, to: 100 },
    late: { share: 0.25, from: 100, to: 170 },
    lateCheckout: { share: 0.15, at: 190 },
  },
  stayClues: {
    business: { ...PARAMS.standard.stayClues.business, inRoomAtStart: 0.35, leaveFrom: 5, leaveTo: 70 },
    tourist: { ...PARAMS.standard.stayClues.tourist, inRoomAtStart: 0.6, leaveFrom: 20, leaveTo: 140 },
    family: { ...PARAMS.standard.stayClues.family, inRoomAtStart: 0.8, leaveFrom: 40, leaveTo: 200 },
    longStay: { ...PARAMS.standard.stayClues.longStay, inRoomAtStart: 0.95, leaveFrom: 160, leaveTo: 250 },
  },
  guests: { leaveDelay: 10, inRoomBoost: 0.05 },
  dnd: { liftChance: 0.6, liftFrom: 140, liftTo: 300 },
  // 三档都是 1 和 0.5。
  rulebook: { callNews: 0.8, maxRisk: 0.4 },
};

/**
 * 手写规则（src/policies/rulebook.ts）直接读的每一项数值，用来确认 RULEBOOK_PARAMS 和三档都不同：它自己的两个数，
 * 算概率用的公开分布，以及 17:00、14:30、电话的分钟数、布草车的容量、两种房间的布草和服务间所在的楼层。
 * 服务间的门位三档都是 0，RULEBOOK_PARAMS 也是 0，不列。它判定合法动作时经由 legalActionsForView 读的数值见
 * numbersUsedByRules，算步行分钟时 walkMinutes 读的两项也在那里。
 */
export function numbersUsedByRulebook(params: Params): Record<string, number> {
  const { checkout, stayClues, guests, dnd } = params;
  return {
    callNews: params.rulebook.callNews,
    maxRisk: params.rulebook.maxRisk,
    ...Object.fromEntries(
      (['business', 'tourist', 'family', 'longStay'] as const).flatMap((clue) => [
        [`${clue}.inRoomAtStart`, stayClues[clue].inRoomAtStart],
        [`${clue}.leaveFrom`, stayClues[clue].leaveFrom],
        [`${clue}.leaveTo`, stayClues[clue].leaveTo],
      ]),
    ),
    leaveDelay: guests.leaveDelay,
    inRoomBoost: guests.inRoomBoost,
    beforeStartShare: checkout.beforeStart.share,
    earlyShare: checkout.early.share,
    earlyFrom: checkout.early.from,
    earlyTo: checkout.early.to,
    lateShare: checkout.late.share,
    lateFrom: checkout.late.from,
    lateTo: checkout.late.to,
    lateCheckoutAt: checkout.lateCheckout.at,
    liftChance: dnd.liftChance,
    liftFrom: dnd.liftFrom,
    liftTo: dnd.liftTo,
    hardStop: params.shift.hardStop,
    breakLatest: params.shift.breakLatest,
    callMinutes: params.callMinutes,
    capacity: params.cart.capacity,
    departureLinen: params.rooms.departure.linen,
    stayoverLinen: params.rooms.stayover.linen,
    servicePointFloor: params.layout.servicePoint.floor,
  };
}

/**
 * 推演（src/policies/rollout.ts）和老手（src/policies/veteran.ts）读的每一项数值，用来确认 RULEBOOK_PARAMS 和三档都不同。
 * 推演把规则、计分和手写规则都照抄成数字，所以就是那三份合起来（同名的键是同一项参数），再加老手自己的两个数。
 */
export function numbersUsedByVeteran(params: Params): Record<string, number> {
  return {
    ...numbersUsedByRules(params),
    ...numbersUsedByScore(params),
    ...numbersUsedByRulebook(params),
    scenarios: params.veteran.scenarios,
    deviateErrors: params.veteran.deviateErrors,
  };
}

/**
 * 赶车这一块（src/policies/odds.ts、src/ui/bus.ts、src/ui/door.ts、src/ui/slack.ts）的测试用的一套参数：在 RULEBOOK_PARAMS 的
 * 基础上，把每种线索的脏乱分布也换掉。采样照它抽没开过门的房间，余量照它算平均要打扫多久，而 ODD_PARAMS 和 RULEBOOK_PARAMS
 * 沿用标准档的分布，读错了地方在它们下面看不出来。每种线索的三档加起来都是 1。
 */
export const BUS_PARAMS: Params = {
  ...RULEBOOK_PARAMS,
  stayClues: {
    business: { ...RULEBOOK_PARAMS.stayClues.business, mess: { tidy: 0.4, normal: 0.45, disaster: 0.15 } },
    tourist: { ...RULEBOOK_PARAMS.stayClues.tourist, mess: { tidy: 0.35, normal: 0.35, disaster: 0.3 } },
    family: { ...RULEBOOK_PARAMS.stayClues.family, mess: { tidy: 0.2, normal: 0.45, disaster: 0.35 } },
    longStay: { ...RULEBOOK_PARAMS.stayClues.longStay, mess: { tidy: 0.4, normal: 0.35, disaster: 0.25 } },
  },
  departureClues: {
    oneNight: { ...RULEBOOK_PARAMS.departureClues.oneNight, mess: { tidy: 0.35, normal: 0.45, disaster: 0.2 } },
    threeNightsPlus: { ...RULEBOOK_PARAMS.departureClues.threeNightsPlus, mess: { tidy: 0.25, normal: 0.45, disaster: 0.3 } },
    partyOrFamily: { ...RULEBOOK_PARAMS.departureClues.partyOrFamily, mess: { tidy: 0.1, normal: 0.4, disaster: 0.5 } },
  },
};

/** 每种线索的脏乱分布，键是"线索.档位"。采样和余量都读。 */
function messShares(params: Params): Record<string, number> {
  return Object.fromEntries(
    [...Object.entries(params.stayClues), ...Object.entries(params.departureClues)].flatMap(([clue, { mess }]) =>
      Object.entries(mess).map(([level, share]) => [`${clue}.${level}`, share]),
    ),
  );
}

/**
 * 赶不赶得上车（src/policies/odds.ts）读的每一项数值，用来确认 BUS_PARAMS 和三档都不同：它自己的几个数（抽几个世界，几分钟
 * 一班，四档松紧），加上它经由采样和推演读的。采样照公开的分布抽：手写规则也读的那几样、脏乱、事件的概率和时段；推演照规则、
 * 计分和手写规则算（见 numbersUsedByVeteran 的说明）。
 */
export function numbersUsedByOdds(params: Params): Record<string, number> {
  const { every, scenarios, share } = params.bus;
  return {
    ...numbersUsedByRules(params),
    ...numbersUsedByScore(params),
    ...numbersUsedByRulebook(params),
    ...numbersUsedByGenerateEvents(params),
    ...messShares(params),
    every,
    scenarios,
    loosePace: share.loose,
    normalPace: share.normal,
    tightPace: share.tight,
    hardPace: share.hard,
  };
}

/**
 * 赶车的界面自己读的每一项数值，用来确认 ODD_PARAMS（BUS_PARAMS 沿用它的）和三档都不同：主界面那一条和赶没赶上（src/ui/bus.ts）
 * 读几分钟一班、多大的把握算有戏（share.hard）、多小的算定了；定成败的门（src/ui/door.ts）读差多少算定成败、先拿几个世界看一眼、
 * 还差多少就不往下算、17:00 和两种房间三档各打扫多久；考勤卡（src/ui/card.ts）读几班里赶上几班。它们经由 odds.ts、slack.ts 读的，见 numbersUsedByOdds、
 * numbersUsedBySlack。
 */
export function numbersUsedByBus(params: Params): Record<string, number> {
  const { every, share, settled, decides, glance, card } = params.bus;
  return {
    every,
    hardPace: share.hard,
    settled,
    decides,
    glanceScenarios: glance.scenarios,
    glanceShort: glance.short,
    rounds: card.rounds,
    need: card.need,
    hardStop: params.shift.hardStop,
    departureBaseMinutes: params.rooms.departure.baseMinutes,
    stayoverBaseMinutes: params.rooms.stayover.baseMinutes,
    tidy: params.messMultiplier.tidy,
    normal: params.messMultiplier.normal,
    disaster: params.messMultiplier.disaster,
  };
}

/**
 * 余量（src/ui/slack.ts）读的每一项数值，用来确认 BUS_PARAMS 和三档都不同：平均要打扫多久（基础时间、脏乱系数、每种线索的脏乱
 * 分布），走路，休息，布草和补货，还车，延迟退房的时刻，摘牌的概率和时段，三项罚时和 17:00。服务间的门位三档都是 0，
 * BUS_PARAMS 也是 0，不列。
 */
export function numbersUsedBySlack(params: Params): Record<string, number> {
  const { shift, layout, rooms, messMultiplier, cart, checkout, dnd, penalties } = params;
  return {
    ...messShares(params),
    departureBaseMinutes: rooms.departure.baseMinutes,
    departureLinen: rooms.departure.linen,
    stayoverBaseMinutes: rooms.stayover.baseMinutes,
    stayoverLinen: rooms.stayover.linen,
    tidy: messMultiplier.tidy,
    normal: messMultiplier.normal,
    disaster: messMultiplier.disaster,
    servicePointFloor: layout.servicePoint.floor,
    walkMinutesPerDoor: layout.walkMinutesPerDoor,
    liftMinutes: layout.liftMinutes,
    breakMinutes: shift.breakMinutes,
    returnCartMinutes: shift.returnCartMinutes,
    hardStop: shift.hardStop,
    capacity: cart.capacity,
    restockMinutes: cart.restockMinutes,
    lateCheckoutAt: checkout.lateCheckout.at,
    liftChance: dnd.liftChance,
    liftFrom: dnd.liftFrom,
    liftTo: dnd.liftTo,
    vipLate: penalties.vipLate,
    rushLate: penalties.rushLate,
    unfinished: penalties.unfinished,
  };
}
