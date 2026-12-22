/**
 * 余量里的"从现在起一点不耽误，最早几点还完车"（src/ui/slack.ts）的单元测试。规格是那个文件开头的注释：现在的钟点，加剩下的
 * 打扫、走路、休息、补货、还车、躲不掉的等、躲不掉的罚时。期望值都手算，算法写在用例旁边；随机局面上的性质（各项加得起来、
 * 都做完以后就是成绩、只看 View、对照另写的一份、放弃哪几间全部枚举一遍）在 tests/ui-slack.property.test.ts。
 *
 * 局面都由规则推出来（initial 加一串合法动作）。small 是只有写明的几间房的酒店：没写到的是整班不摘牌的请勿打扰房，摘牌的概率
 * 改成 0，余量里一分钟也不占。手算用到的数（标准档）：每两间房一个门位，1201、1202 是门位 1，1207、1208 是门位 4；走一个门位
 * 1 分钟，电梯 4 分钟，服务间在 12 楼门位 0；没开过门的，住一晚的退房房算 29 分钟，商务的续住房算 14 分钟，游客的 17 分钟；
 * 开了门是普通的，退房房 30 分钟，续住房 15 分钟；退房房 2 份布草，续住房 1 份，车里 8 份；休息 30、补货 5、还车 5、电话 2。
 * 退房房要先打电话问出已退才进得去，所以先做掉几间的用例用续住房。
 */

import { describe, expect, it } from 'vitest';
import {
  apply,
  generate,
  initial,
  observe,
  PARAMS,
  recall,
  runShift,
  score,
  type Clue,
  type FloorPlan,
  type MessLevel,
  type Minute,
  type Params,
  type RoomId,
  type RoomKind,
  type ScheduledEvent,
  type State,
  type Tier,
  type View,
  type World,
} from '../src/engine';
import { novice } from '../src/policies/novice';
import { earliestFinish, expectedMinutes, liftOdds, slackChange, type Earliest } from '../src/ui/slack';
import { act, last, play, progress, waitUntil } from './helpers/drive';
import { BUS_PARAMS } from './helpers/params';
import { deepFreeze, TIERS } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, hotel, stayover, type RoomSetup } from './helpers/world';

const { standard } = PARAMS;

/** 一层八间房，门位 1 到 4 各两间。 */
function plan(floor: number): FloorPlan {
  return { floor, rooms: [1, 2, 3, 4, 5, 6, 7, 8].map((room) => floor * 100 + room) };
}

interface SmallOptions {
  floors?: FloorPlan[];
  params?: Partial<Params>;
  events?: ScheduledEvent[];
}

/** 只有 rooms 这几间房的酒店，默认只有 12 楼（见文件开头）。 */
function small(rooms: Record<RoomId, RoomSetup>, { floors = [plan(12)], params = {}, events = [] }: SmallOptions = {}): World {
  const ids = floors.flatMap((floor) => floor.rooms);
  const layout = { ...standard.layout, floors };
  return controlledWorld(rooms, {
    params: hotel(ids, { layout, dnd: { ...standard.dnd, liftChance: 0 }, ...params }),
    events,
  });
}

/** 房号各配同一种房间。 */
function each(ids: readonly RoomId[], room: RoomSetup): Record<RoomId, RoomSetup> {
  return Object.fromEntries(ids.map((id) => [id, room]));
}

/** 这一刻的"最早"。交给它的只有深度冻结的 View 和参数。 */
function earliest(world: World, state: State): Earliest {
  return earliestFinish(deepFreeze(observe(world, state)), world.params);
}

/** 休息完（120 去，150 回），在服务间等到 minute。 */
function restedAt(world: World, minute: Minute): State {
  return waitUntil(world, play(world, waitUntil(world, initial(world), 120), act.break()), minute);
}

describe('一间房要打扫几分钟（expectedMinutes）', () => {
  // 标准档：退房房整洁 24、普通 30、灾难 48，续住房和请勿打扰房 12、15、24。
  it.each<[Clue, RoomKind, expected: Minute, how: string]>([
    ['oneNight', 'departure', 29, '0.4 × 24 + 0.5 × 30 + 0.1 × 48 = 29.4'],
    ['threeNightsPlus', 'departure', 35, '0.15 × 24 + 0.5 × 30 + 0.35 × 48 = 35.4'],
    ['partyOrFamily', 'departure', 41, '0.05 × 24 + 0.35 × 30 + 0.6 × 48 = 40.5，正好一半往上取'],
    ['business', 'stayover', 14, '0.5 × 12 + 0.4 × 15 + 0.1 × 24 = 14.4'],
    ['tourist', 'stayover', 17, '0.25 × 12 + 0.5 × 15 + 0.25 × 24 = 16.5，正好一半往上取'],
    ['family', 'stayover', 19, '0.1 × 12 + 0.4 × 15 + 0.5 × 24 = 19.2'],
    ['longStay', 'dnd', 15, '0.3 × 12 + 0.6 × 15 + 0.1 × 24 = 15'],
  ])('没开过门的 %s（%s）算 %i 分钟：%s', (clue, kind, expected) => {
    expect(expectedMinutes({ kind, clue, mess: null }, standard)).toBe(expected);
  });

  it.each<[RoomKind, MessLevel, Minute]>([
    ['departure', 'tidy', 24],
    ['departure', 'disaster', 48],
    ['stayover', 'normal', 15],
    ['dnd', 'disaster', 24],
  ])('开过门的 %s 照看到的 %s：%i 分钟，和客人类型无关', (kind, mess, expected) => {
    for (const clue of kind === 'departure' ? (['oneNight', 'partyOrFamily'] as const) : (['business', 'family'] as const)) {
      expect(expectedMinutes({ kind, clue, mess }, standard)).toBe(expected);
    }
  });

  it('分布、基础时间和系数从参数读：BUS_PARAMS 的退房房 30、50、60，续住房 15、25、30', () => {
    // 0.25 × 30 + 0.45 × 50 + 0.3 × 60 = 48；0.35 × 15 + 0.35 × 25 + 0.3 × 30 = 23。
    expect(expectedMinutes({ kind: 'departure', clue: 'threeNightsPlus', mess: null }, BUS_PARAMS)).toBe(48);
    expect(expectedMinutes({ kind: 'stayover', clue: 'tourist', mess: null }, BUS_PARAMS)).toBe(23);
    expect(expectedMinutes({ kind: 'stayover', clue: 'tourist', mess: 'disaster' }, BUS_PARAMS)).toBe(30);
  });
});

describe('还不知道摘牌的，以后还会摘牌的概率（liftOdds）', () => {
  it.each<[string, Minute | null, number]>([
    ['没确认过：任务单上说的一半', null, 1 / 2],
    ['摘牌的时段（150 起）还没到就确认的：还是一半', 149, 1 / 2],
    ['时段过了一半（180 分钟里排除了 150 到 239 这 90 分钟）：0.25 比 0.25 加 0.5', 239, 1 / 3],
    ['只剩最后一分钟（329）：0.5 / 180 比它加 0.5，就是 1 比 181', 328, 1 / 181],
    ['最后一分钟也确认过了：今天不会摘牌了', 329, 0],
    ['更晚', 480, 0],
  ])('%s', (_name, confirmedAt, expected) => {
    expect(liftOdds(confirmedAt, standard)).toBeCloseTo(expected, 12);
  });

  it('每一个确认的时刻都和一分钟一分钟数出来的相同：还可能摘牌的那些分钟，比它们加上整班不摘', () => {
    for (const params of [...TIERS.map((tier) => PARAMS[tier]), BUS_PARAMS]) {
      const { liftChance, liftFrom, liftTo } = params.dnd;
      for (let confirmedAt = -1; confirmedAt <= params.shift.hardStop; confirmedAt++) {
        let later = 0;
        for (let minute = liftFrom; minute < liftTo; minute++) {
          if (minute > confirmedAt) later += liftChance / (liftTo - liftFrom);
        }
        expect(liftOdds(confirmedAt, params), `确认于 ${confirmedAt}`).toBeCloseTo(later / (later + 1 - liftChance), 12);
      }
    }
  });

  it('一定会摘牌的参数下，时段过完了也是 0，不是 0 除以 0', () => {
    const sure: Params = { ...standard, dnd: { ...standard.dnd, liftChance: 1 } };
    expect(liftOdds(null, sure)).toBe(1);
    expect(liftOdds(329, sure)).toBe(0);
  });
});

describe('现在的钟点加各项', () => {
  it('开工，一间退房房：打扫 29，走 2，休息 30，还车 5，最早 66', () => {
    const world = small({ 1201: departure() });
    expect(earliest(world, initial(world))).toEqual({
      at: 66,
      parts: { clean: 29, walk: 2, rest: 30, restock: 0, back: 5, wait: 0, fine: 0 },
    });
  });

  it('做完了的不再算：电话 2，走 1，打扫 30，做完是 33，剩下走 1、休息 30、还车 5，最早 69', () => {
    const world = small({ 1201: departure() });
    const state = play(world, initial(world), act.call(), act.service(1201));
    expect(state.minute).toBe(33);
    expect(earliest(world, state)).toEqual({
      at: 69,
      parts: { clean: 0, walk: 1, rest: 30, restock: 0, back: 5, wait: 0, fine: 0 },
    });
  });

  it('休息过了就不再算休息：150 时还剩 29 + 2 + 5，最早 186', () => {
    const world = small({ 1201: departure() });
    expect(earliest(world, restedAt(world, 150))).toMatchObject({ at: 186, parts: { rest: 0 } });
  });
});

describe('走路：每层走到最远的一间，几层先后怎么排最近就怎么排', () => {
  // 三层都有八间房，12 楼门位 0 是服务间。先把 done 依次做完，人就站在最后那间的门口。
  it.each<[string, done: RoomId[], left: RoomId[], walk: Minute]>([
    ['1203：去门位 2 再回来', [], [1203], 4],
    ['1201 和 1207：走到门位 4 再回来，1201 顺路', [], [1201, 1207], 8],
    ['1301：坐两趟电梯，每趟再走 1 个门位', [], [1301], 10],
    ['1203 和 1301：2 + (2 + 4 + 1) + (1 + 4)，先哪层都一样', [], [1203, 1301], 14],
    ['1105、1201 和 1303：12 楼放在头上，1 + (1 + 4 + 3) + (3 + 4 + 2) + (2 + 4)；夹在中间多坐一趟电梯', [], [1105, 1201, 1303], 24],
    ['人在 1305 门口，剩 1301 和 1203：1301 往回走就顺路，(3 + 4 + 2) + 2', [1305], [1301, 1203], 11],
    ['人在 1301 门口，剩 1305 和 1203：先往里走到底，2 + (3 + 4 + 2) + 2', [1301], [1305, 1203], 13],
    ['人在 1207 门口，剩 1201：回服务间顺路', [1207], [1201], 4],
    ['人在 1203 门口，剩 1205：再往里 1，回来 3', [1203], [1205], 4],
    ['人在 1207 门口，都做完了：走回服务间', [1207], [], 4],
    ['人在 1305 门口，都做完了：走 3，坐电梯 4', [1305], [], 7],
  ])('%s', (_name, done, left, walk) => {
    const world = small(each([...done, ...left], stayover()), { floors: [plan(11), plan(12), plan(13)] });
    const state = play(world, initial(world), ...done.map(act.service));
    expect(earliest(world, state).parts.walk).toBe(walk);
  });
});

describe('补货：车里的不够还没动手的几间用，要补几次', () => {
  const DEPARTURES = [1201, 1202, 1203, 1204, 1205, 1206, 1207, 1208];

  it.each<[string, departures: number, stayovers: number, capacity: number, restock: Minute]>([
    ['4 间退房房要 8 份，车里正好 8 份', 4, 0, 8, 0],
    ['再加 1 间续住房，要 9 份：补一次', 4, 1, 8, 5],
    ['8 间退房房要 16 份：还是补一次', 8, 0, 8, 5],
    ['8 间退房房，车只装得下 5 份：差 11 份，补三次', 8, 0, 5, 15],
  ])('%s', (_name, departures, stayovers, capacity, restock) => {
    const ids = DEPARTURES.slice(0, departures + stayovers);
    const rooms = { ...each(ids, stayover()), ...each(ids.slice(0, departures), departure()) };
    const world = small(rooms, { params: { cart: { ...standard.cart, capacity } } });
    expect(earliest(world, initial(world)).parts.restock).toBe(restock);
  });

  it('照车里现在的份数：做完一间续住房剩 7 份，4 间退房房要 8 份，要补一次；补过货就够了', () => {
    const world = small({ ...each([1201, 1202, 1203, 1204], departure()), 1205: stayover() });
    const done = play(world, initial(world), act.service(1205));
    expect(done.cart).toBe(7);
    expect(earliest(world, done).parts.restock).toBe(5);
    expect(earliest(world, play(world, done, act.restock())).parts.restock).toBe(0);
  });

  it('做完了的不再要：4 间退房房做完一间，车里 6 份，剩下 3 间正好要 6 份', () => {
    const world = small(each([1201, 1202, 1203, 1204], departure()));
    const state = play(world, initial(world), act.call(), act.service(1201));
    expect(state.cart).toBe(6);
    expect(earliest(world, state).parts.restock).toBe(0);
  });
});

describe('躲不掉的等：已经知道几点以后才进得去，做别的也填不满的那几分钟', () => {
  const late = departure({ lateCheckout: true, availableFrom: 210 });

  it('只有一间 12:00 才退的延迟退房：210 + 打扫 29 + 走回来 1 + 还车 5 = 245；忙的只有 66 分钟，等 179', () => {
    const world = small({ 1201: late });
    expect(earliest(world, initial(world))).toEqual({
      at: 245,
      parts: { clean: 29, walk: 2, rest: 30, restock: 0, back: 5, wait: 179, fine: 0 },
    });
  });

  it('两间延迟退房只能一间接一间：210 + 29 × 2，再从离服务间最近的那间走回来 1，还车 5，274', () => {
    // 忙的是 58 + 走到门位 4 再回来 8 + 休息 30 + 还车 5 = 101。
    const world = small({ 1201: late, 1207: late });
    expect(earliest(world, initial(world))).toMatchObject({ at: 274, parts: { clean: 58, walk: 8, wait: 173 } });
  });

  it('别的活填得满就不等：另外还有 6 间退房房，忙到 251，比 245 晚', () => {
    // 29 × 7 = 203，走到门位 4 再回来 8，休息 30，14 份布草补一次 5，还车 5。
    const world = small({ 1201: late, ...each([1202, 1203, 1204, 1205, 1206, 1207], departure()) });
    expect(earliest(world, initial(world))).toMatchObject({ at: 251, parts: { clean: 203, wait: 0 } });
  });

  it('客人说 45 分以后再来：45 + 打扫 17 + 走回来 1 + 还车 5 = 68；忙到 55，等 13', () => {
    // 游客 43 分出门。走 1 分钟到门口，敲门被拒 1 分钟，客人说的时刻往上取整到 15 分钟。
    const world = small({ 1201: stayover({ clue: 'tourist', availableFrom: 43 }) });
    const state = play(world, initial(world), act.service(1201));
    expect([state.minute, progress(state, 1201).knownAvailableFrom]).toEqual([2, 45]);
    expect(earliest(world, state)).toEqual({
      at: 68,
      parts: { clean: 17, walk: 1, rest: 30, restock: 0, back: 5, wait: 13, fine: 0 },
    });
  });

  it('两间说的时刻不同：从早的那个时刻起两间连着做，45 + 17 × 2 + 1 比 60 + 17 + 2 晚，加还车 85', () => {
    // 1203 的游客 58 分出门，说 60 以后。忙的是现在 4 + 34 + 走回来 2 + 休息 30 + 还车 5 = 75。
    const tourist = (availableFrom: Minute): RoomSetup => stayover({ clue: 'tourist', availableFrom });
    const world = small({ 1201: tourist(43), 1203: tourist(58) });
    const state = play(world, initial(world), act.service(1201), act.service(1203));
    expect([state.minute, progress(state, 1203).knownAvailableFrom]).toEqual([4, 60]);
    expect(earliest(world, state)).toMatchObject({ at: 85, parts: { clean: 34, walk: 2, wait: 10 } });
  });

  it('晚的那个时刻晚得多：90 + 17 + 走回来 2 比 45 + 17 × 2 + 1 晚，加还车 114；早的那间不从 90 算起', () => {
    const tourist = (availableFrom: Minute): RoomSetup => stayover({ clue: 'tourist', availableFrom });
    const world = small({ 1201: tourist(43), 1203: tourist(88) });
    const state = play(world, initial(world), act.service(1201), act.service(1203));
    expect([state.minute, progress(state, 1203).knownAvailableFrom]).toEqual([4, 90]);
    expect(earliest(world, state)).toMatchObject({ at: 114, parts: { clean: 34, walk: 2, wait: 39 } });
  });
});

describe('半途停下的房间', () => {
  it('照真的脏乱减去做过的：灾难的续住房 24 分钟，做了 10 分钟，客人说 30 分钟以后再来', () => {
    // 150 休息完，151 到门口，161 停下，191 以后再来。191 + 14 + 走回来 1 + 还车 5 = 211；忙到 161 + 14 + 1 + 5 = 181。
    const world = small(
      { 1201: stayover({ mess: 'disaster' }) },
      { events: [{ type: 'guestReturns', room: 1201, afterWork: 10, outcome: 'comeBackLater' }] },
    );
    const state = play(world, restedAt(world, 150), act.service(1201));
    expect(progress(state, 1201)).toMatchObject({ workDone: 10, knownAvailableFrom: 191 });
    expect(earliest(world, state)).toEqual({
      at: 211,
      parts: { clean: 14, walk: 1, rest: 0, restock: 0, back: 5, wait: 30, fine: 0 },
    });
  });

  it('布草第一次开门就拿走了，不再要：车里剩 7 份，另外 3 间退房房和 1 间续住房正好用 7 份', () => {
    const world = small(
      { 1201: stayover({ mess: 'disaster' }), ...each([1202, 1203, 1204], departure()), 1205: stayover() },
      { events: [{ type: 'guestReturns', room: 1201, afterWork: 10, outcome: 'comeBackLater' }] },
    );
    const state = play(world, restedAt(world, 150), act.service(1201));
    expect(state.cart).toBe(7);
    // 161 + 14 + 29 × 3 + 14 + 走到门位 3 再回来 5 + 还车 5 = 286。
    expect(earliest(world, state)).toMatchObject({ at: 286, parts: { clean: 115, walk: 5, restock: 0, wait: 0 } });
  });
});

describe('到 17:00 做不完的几间：照没做完的罚，17:00 以前不许收工', () => {
  // 有放弃了的，最早也要 17:00 回到服务间、还车 5，再加罚时，差的那几分钟是 wait；忙到更晚就不用等。
  const three = { ...each([1201, 1202], departure()), 1203: stayover() };

  it.each<[string, Record<RoomId, RoomSetup>, Minute, Earliest]>([
    [
      '480 + 走 1 + 打扫 29，正好 17:00 做完：不罚，走回来的 1 分钟不算',
      { 1201: departure() },
      480,
      { at: 480 + 29 + 2 + 5, parts: { clean: 29, walk: 2, rest: 0, restock: 0, back: 5, wait: 0, fine: 0 } },
    ],
    [
      '晚 1 分钟：做不完，不为它打扫、走路，等到 17:00',
      { 1201: departure() },
      481,
      { at: 510 + 5 + 45, parts: { clean: 0, walk: 0, rest: 0, restock: 0, back: 5, wait: 29, fine: 45 } },
    ],
    [
      '三间一共 72 分钟，440 + 72 + 走 2 过了 17:00：放弃一间最久的就够，忙到 492',
      three,
      440,
      { at: 510 + 5 + 45, parts: { clean: 43, walk: 4, rest: 0, restock: 0, back: 5, wait: 23, fine: 45 } },
    ],
    [
      '480：两间退房房各自都还做得完，和续住房合起来就不行，留下快的续住房',
      three,
      480,
      { at: 510 + 5 + 90, parts: { clean: 14, walk: 4, rest: 0, restock: 0, back: 5, wait: 12, fine: 90 } },
    ],
    [
      '500：一间都做不完',
      three,
      500,
      { at: 510 + 5 + 135, parts: { clean: 0, walk: 0, rest: 0, restock: 0, back: 5, wait: 10, fine: 135 } },
    ],
    [
      '492：门位 4 的续住房正好 17:00 做完，再走回来 4、还车 5，已经过了 17:00，不用再等',
      { 1201: departure(), 1207: stayover() },
      492,
      { at: 492 + 14 + 8 + 5 + 45, parts: { clean: 14, walk: 8, rest: 0, restock: 0, back: 5, wait: 0, fine: 45 } },
    ],
  ])('%s', (_name, rooms, minute, expected) => {
    const world = small(rooms);
    expect(earliest(world, restedAt(world, minute))).toEqual(expected);
  });

  it('补货也占时间：车只装得下 2 份，两间退房房要补一次，446 + 58 + 1 + 5 正好 17:00，晚 1 分钟就只做得完一间', () => {
    const world = small(each([1201, 1202], departure()), { params: { cart: { ...standard.cart, capacity: 2 } } });
    expect(earliest(world, restedAt(world, 446))).toMatchObject({ at: 446 + 58 + 2 + 5 + 5, parts: { clean: 58, restock: 5, wait: 0, fine: 0 } });
    // 忙到 447 + 29 + 2 + 5 = 483。
    expect(earliest(world, restedAt(world, 447))).toMatchObject({ at: 515 + 45, parts: { clean: 29, restock: 0, wait: 32, fine: 45 } });
  });

  it('还没休的休息也占时间：7 间退房房，268 + 203 + 走 4 + 补货 5 + 休息 30 正好 17:00', () => {
    const world = small(each([1201, 1202, 1203, 1204, 1205, 1206, 1207], departure()));
    const at = (minute: Minute): Earliest => earliest(world, waitUntil(world, initial(world), minute));
    expect(at(268)).toMatchObject({ at: 268 + 203 + 8 + 30 + 5 + 5, parts: { clean: 203, walk: 8, wait: 0, fine: 0 } });
    // 放弃要多走一个门位的 1207，忙到 269 + 174 + 6 + 30 + 5 + 5 = 489。
    expect(at(269)).toMatchObject({ at: 515 + 45, parts: { clean: 174, walk: 6, wait: 26, fine: 45 } });
  });

  it('人站在比最后一间更靠里的门位：往回走的路也占时间，498 + 走 3 + 剩下的 10 过了 17:00', () => {
    // 1201 做了 5 分钟，客人回来说再来；480 去 1207（门位 4），498 做完。1201 还差 10 分钟，走过去就是 501。
    const world = small(each([1201, 1207], stayover()), {
      events: [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }],
    });
    const halfway = play(world, restedAt(world, 150), act.service(1201));
    const state = play(world, waitUntil(world, halfway, 480), act.service(1207));
    expect([state.minute, state.place.door, progress(state, 1201).workDone]).toEqual([498, 4, 5]);
    // 真的去做，17:00 时停下，还差 1 分钟。
    expect(progress(apply(world, state, act.service(1201)), 1201)).toMatchObject({ doneAt: null, workDone: 9 + 5 });
    expect(earliest(world, state)).toMatchObject({ at: 515 + 45, parts: { clean: 0, walk: 4, wait: 8, fine: 45 } });
  });

  // 先把 done 做完，人就站在它的门口；剩下两间续住房，打扫 28 分钟。到 minute 还正好 17:00 做完，晚 1 分钟就只做得完一间。
  it.each<[string, done: RoomId, left: RoomId[], minute: Minute, walk: Minute]>([
    ['人在门位 4，剩门位 1 和 2：先去近的，2 + 1；先去门位 1 要多走 1 分钟', 1207, [1201, 1203], 510 - 28 - 3, 4],
    ['人在门位 2，剩门位 1 和 4：先去近的，1 + 3；只算到最里面那一间就少了', 1203, [1201, 1207], 510 - 28 - 4, 6],
    ['人在门位 3，剩门位 1 和 4：近的是门位 4，1 + 3；先去门位 1 要 2 + 3', 1205, [1201, 1207], 510 - 28 - 4, 5],
  ])('走到最后一间就算做完，先去近的一头：%s', (_name, done, left, minute, walk) => {
    const world = small(each([done, ...left], stayover()));
    const waiting = (until: Minute): State => waitUntil(world, play(world, restedAt(world, 160), act.service(done)), until);
    expect(earliest(world, waiting(minute))).toMatchObject({ at: minute + 28 + walk + 5, parts: { clean: 28, walk, wait: 0, fine: 0 } });
    expect(earliest(world, waiting(minute + 1))).toMatchObject({ at: 515 + 45, parts: { clean: 14, fine: 45 } });
  });

  it('做不做得完照走到最后一间的最短的路判，不照走回服务间的那条：走一个门位 2 分钟、电梯 1 分钟时，两条先去的楼层不同', () => {
    // 人在 1201 门口（门位 1），剩 1207（门位 4）和 1301。走回服务间的最短是先 1207：6 + (8 + 1 + 2) + (2 + 1) = 20，照这个先后
    // 走到最后一间是 17；先 1301 只要 (2 + 1 + 2) + (2 + 1 + 8) = 16。466 + 14 × 2 + 16 正好 17:00。
    const floors = [plan(12), plan(13)];
    const layout = { ...standard.layout, floors, walkMinutesPerDoor: 2, liftMinutes: 1 };
    const world = small(each([1201, 1207, 1301], stayover()), { floors, params: { layout } });
    const from = (minute: Minute): State => waitUntil(world, play(world, restedAt(world, 160), act.service(1201)), minute);
    expect(from(466).place).toEqual({ floor: 12, door: 1 });
    expect(earliest(world, from(466))).toMatchObject({ at: 466 + 28 + 20 + 5, parts: { clean: 28, walk: 20, wait: 0, fine: 0 } });
    // 晚 1 分钟，放弃多走的那间：去 1301 走 5，去 1207 走 6。忙到 467 + 14 + 5 + 3 + 5 = 494。
    expect(earliest(world, from(467))).toMatchObject({ at: 515 + 45, parts: { clean: 14, walk: 8, wait: 21, fine: 45 } });
  });

  it('一样久的两间，留下不用坐电梯的，和任务单上谁在前面没有关系', () => {
    // 490：1201 走 1，505 做完；1301 走 5，509 做完；两间都做要到 490 + 28 + 7。忙到 490 + 14 + 2 + 5 = 511。
    const world = small(each([1301, 1201], stayover()), { floors: [plan(13), plan(12)] });
    const state = restedAt(world, 490);
    expect(observe(world, state).rooms.find((room) => [1201, 1301].includes(room.id))?.id).toBe(1301);
    expect(earliest(world, state)).toMatchObject({ at: 515 + 45, parts: { clean: 14, walk: 2, wait: 4, fine: 45 } });
  });

  it('客人说 17:10 以后再来：等不到了，照没做完的罚，不再为它等，只等到 17:00', () => {
    // 484 出发，485 到门口，做 5 分钟，490 停下，520 以后才能再来。
    const world = small(
      { 1201: stayover() },
      { events: [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }] },
    );
    const state = play(world, restedAt(world, 484), act.service(1201));
    expect([state.minute, progress(state, 1201).knownAvailableFrom]).toEqual([490, 520]);
    expect(earliest(world, state)).toMatchObject({ at: 515 + 45, parts: { clean: 0, walk: 1, wait: 19, fine: 45 } });
  });

  it('听到淋浴声，16:49 以后才能再来，还要 14 分钟：到 17:00 做不完，照没做完的罚；早 3 分钟就做得完', () => {
    // 478 出发，479 到门口，淋浴声 1 分钟，听到的时刻加 20 分钟是 499；499 + 14 = 513。
    const world = small({ 1201: stayover() }, { events: [{ type: 'showerNoise', room: 1201 }] });
    const late = play(world, restedAt(world, 478), act.service(1201));
    expect([late.minute, progress(late, 1201).knownAvailableFrom]).toEqual([480, 499]);
    expect(earliest(world, late)).toMatchObject({ at: 515 + 45, parts: { clean: 0, walk: 1, wait: 29, fine: 45 } });
    // 496 + 14 正好 17:00，走回来 1，还车 5。
    const inTime = play(world, restedAt(world, 475), act.service(1201));
    expect(progress(inTime, 1201).knownAvailableFrom).toBe(496);
    expect(earliest(world, inTime)).toMatchObject({ at: 516, parts: { clean: 14, walk: 1, wait: 19, fine: 0 } });
  });

  it('说了时刻的两间要一间接一间做：482 起两间 28 分钟正好 17:00，483 起就只做得完一间', () => {
    // 规则里回来的时刻各种各样（淋浴声加 20 分钟，敲门被拒往上取整到 15 分钟），这里手工安上。现在 470，忙的是 28 + 2 + 5。
    const world = small(each([1201, 1202], stayover()));
    const view = observe(world, restedAt(world, 470));
    const askedBack = (knownAvailableFrom: Minute): Earliest => {
      const rooms = view.rooms.map((room) => (room.id === 1201 || room.id === 1202 ? { ...room, knownAvailableFrom } : room));
      return earliestFinish({ ...view, rooms }, world.params);
    };
    expect(askedBack(482)).toMatchObject({ at: 482 + 28 + 1 + 5, parts: { clean: 28, wait: 11, fine: 0 } });
    // 483 + 14 + 1 + 5 = 503，还要等到 17:00；忙到 470 + 14 + 2 + 5 = 491。
    expect(askedBack(483)).toMatchObject({ at: 515 + 45, parts: { clean: 14, wait: 24, fine: 45 } });
  });
});

describe('真实的班次：新手走到这一步，最早几点', () => {
  // 种子照 npm run sim 的写法，都是改 17:00 那一条时量出来的，错的那几分钟写在后面。没列出的房间都做完了，或者今天不会摘牌了。
  // 参数用 HAND_PARAMS：调参改了电话的分钟数，新手走到同一步就晚两分钟，第三局正好不再分得出漏没漏那 3 分钟。
  it.each<[seed: string, tier: Tier, step: number, how: string, minute: Minute, left: RoomId[], Earliest]>([
    [
      'sim-177',
      'tight',
      27,
      '16:21 在 1206 门口，剩 1303（带小孩的退房房 41 分钟）：471 + 走 9 + 41 过了 17:00。1305 的贵宾已经超时。原来忘了等到 17:00，早写 36 分钟',
      471,
      [1303],
      { at: 510 + 5 + 45 + 30, parts: { clean: 0, walk: 3, rest: 0, restock: 0, back: 5, wait: 36, fine: 75 } },
    ],
    [
      'sim-109',
      'standard',
      24,
      '16:30 在 1207 门口，做了 8 分钟，还差 7 分钟，客人说 16:55 以后：505 + 7 过了 17:00。1307 催过、超时了。原来还等着去做它，早写 39 分钟',
      480,
      [1207],
      { at: 510 + 5 + 45 + 20, parts: { clean: 0, walk: 4, rest: 0, restock: 0, back: 5, wait: 26, fine: 65 } },
    ],
    [
      'sim-492',
      'standard',
      23,
      '16:18 在 1307 门口，剩同一层靠电梯的 1301（41 分钟）：468 + 走 3 + 41 过了 17:00。1305 的贵宾已经超时。原来漏了往回走的 3 分钟',
      468,
      [1301],
      { at: 510 + 5 + 45 + 30, parts: { clean: 0, walk: 8, rest: 0, restock: 0, back: 5, wait: 34, fine: 75 } },
    ],
  ])('%s（%s 档）第 %i 步：%s', (seed, tier, step, _how, minute, left, expected) => {
    const world = generate(seed, HAND_PARAMS[tier]);
    const state = runShift(world, { kind: 'view', policy: novice }).states[step];
    if (state === undefined) throw new Error(`${seed} 没有第 ${step} 步`);
    // 先确认还是那个局面：生成或者规则改了，这里先失败。
    const view = observe(world, state);
    const hung = recall(view, world.params).stillHung.map(({ room }) => room);
    const undone = view.rooms.filter((room) => room.doneAt === null && !hung.includes(room.id)).map((room) => room.id);
    expect([view.minute, undone]).toEqual([minute, left]);
    expect(earliest(world, state)).toEqual(expected);
  });
});

describe('已经躲不掉的时限罚时', () => {
  const vip = departure({ vipDeadline: 270 });

  it.each<[string, Minute, fine: Minute]>([
    ['245 直奔过去，开出整洁：246 + 24 = 270，正好赶上', 245, 0],
    ['晚 1 分钟就赶不上了', 246, 30],
    ['17:00 还没做：超时和没做完都罚', 510, 75],
  ])('贵宾时限 270，%s', (_name, minute, fine) => {
    const world = small({ 1201: vip });
    expect(earliest(world, restedAt(world, minute)).parts.fine).toBe(fine);
  });

  it('做完了的看几点做完：正好 270 做完不罚，271 做完罚 30', () => {
    // 打电话 2，走 1，普通的 30 分钟。
    const world = small({ 1201: vip });
    const doneFrom = (minute: Minute): State => play(world, restedAt(world, minute), act.call(), act.service(1201));
    expect(progress(doneFrom(237), 1201).doneAt).toBe(270);
    expect(earliest(world, doneFrom(237)).parts.fine).toBe(0);
    expect(earliest(world, doneFrom(238)).parts.fine).toBe(30);
  });

  it('前台 150 催的，时限 225：200 直奔过去还赶得上，201 就要罚 20', () => {
    const world = small({ 1201: departure() }, { events: [{ type: 'rushRequest', room: 1201, at: 150 }] });
    expect(progress(restedAt(world, 150), 1201).rushDeadline).toBe(225);
    expect(earliest(world, restedAt(world, 200)).parts.fine).toBe(0);
    expect(earliest(world, restedAt(world, 201)).parts.fine).toBe(20);
  });

  it('每间各算各的，加起来：245 时门位 2 的贵宾房已经赶不上，246 时两间都赶不上', () => {
    const world = small({ 1201: vip, 1203: vip });
    expect(earliest(world, restedAt(world, 245)).parts.fine).toBe(30);
    expect(earliest(world, restedAt(world, 246)).parts.fine).toBe(60);
  });

  it('开过门的照真的脏乱减去做过的，说了几点以后再来的从那时算起', () => {
    // 规则里有时限的都是退房房，不会半途停下，所以手工给半途停下的续住房安一个时限：191 以后再来，24 分钟做了 10 分钟，最早 205。
    const world = small(
      { 1201: stayover({ mess: 'disaster' }) },
      { events: [{ type: 'guestReturns', room: 1201, afterWork: 10, outcome: 'comeBackLater' }] },
    );
    const view = observe(world, play(world, restedAt(world, 150), act.service(1201)));
    const fineBy = (vipDeadline: Minute): Minute => {
      const rooms = view.rooms.map((room) => (room.id === 1201 ? { ...room, vipDeadline } : room));
      return earliestFinish({ ...view, rooms }, world.params).parts.fine;
    };
    expect(fineBy(205)).toBe(0);
    expect(fineBy(204)).toBe(30);
  });
});

describe('还不知道摘牌的请勿打扰房：照还会摘牌的概率折算，不为它走路、备布草', () => {
  /** 只有 rooms 这几间房，摘牌的概率照标准档（一半）。 */
  function hung(rooms: Record<RoomId, RoomSetup>, extra: Partial<Params> = {}): World {
    return controlledWorld(rooms, { params: hotel(Object.keys(rooms).map(Number), extra) });
  }

  it('开工：14 分钟的一半是 7，休息 30，还车 5，最早 42', () => {
    const world = hung({ 1201: dnd() });
    expect(earliest(world, initial(world))).toEqual({
      at: 42,
      parts: { clean: 7, walk: 0, rest: 30, restock: 0, back: 5, wait: 0, fine: 0 },
    });
  });

  it('打电话确认仍挂牌以后概率变小：239 挂断是三分之一，14 / 3 取整是 5；329 挂断是 0', () => {
    const world = hung({ 1201: dnd() });
    const called = (minute: Minute): State => play(world, restedAt(world, minute), act.call());
    expect(last(called(237)).end).toBe(239);
    expect(earliest(world, called(237))).toMatchObject({ at: 239 + 5 + 5, parts: { clean: 5 } });
    expect(earliest(world, called(327))).toMatchObject({ at: 329 + 5, parts: { clean: 0 } });
  });

  it('知道摘牌以后和别的房间一样：打扫 14，走 2', () => {
    const world = hung({ 1201: dnd({ dndLiftsAt: 160 }) });
    const state = play(world, restedAt(world, 160), act.call());
    expect(earliest(world, state)).toMatchObject({ at: 162 + 14 + 2 + 5, parts: { clean: 14, walk: 2 } });
  });

  it('车里只装得下 1 份：另有一间续住房时不用补货；知道摘牌以后要 2 份，补一次', () => {
    const world = hung({ 1201: dnd({ dndLiftsAt: 160 }), 1202: stayover() }, { cart: { ...standard.cart, capacity: 1 } });
    const state = restedAt(world, 160);
    expect(earliest(world, state).parts.restock).toBe(0);
    expect(earliest(world, play(world, state, act.call())).parts.restock).toBe(5);
  });

  it('到 17:00 做不完的罚时也照一半折算：503 + 7 正好 17:00，504 起算 23（45 的一半，正好一半往上取）', () => {
    const world = hung({ 1201: dnd() });
    expect(earliest(world, restedAt(world, 503))).toMatchObject({ at: 503 + 7 + 5, parts: { clean: 7, fine: 0 } });
    // 放弃的只有它：别的都做完了，随时可以收工，不用等到 17:00。
    expect(earliest(world, restedAt(world, 504))).toMatchObject({ at: 504 + 5 + 23, parts: { clean: 0, wait: 0, fine: 23 } });
  });

  it('能做的排在它前面：490 + 走 1 + 14 是 505，再折算的 7 分钟就过了 17:00；放弃的是它，不用等到 17:00', () => {
    // 先挑花时间少的，就会留下它（7 分钟），把 1202 挤掉，多罚 45、少罚 23。
    const world = hung({ 1201: dnd(), 1202: stayover() });
    expect(earliest(world, restedAt(world, 490))).toEqual({
      at: 490 + 14 + 2 + 5 + 23,
      parts: { clean: 14, walk: 2, rest: 0, restock: 0, back: 5, wait: 0, fine: 23 },
    });
  });

  it('能做的那间也做不完时，折算的 7 分钟还放得下：等到 17:00，罚能做的那一间', () => {
    // 496 + 走 1 + 14 = 511。496 + 7 + 还车 5 = 508，等到 17:00 再还车。
    const world = hung({ 1201: dnd(), 1202: stayover() });
    expect(earliest(world, restedAt(world, 496))).toEqual({
      at: 510 + 5 + 45,
      parts: { clean: 7, walk: 0, rest: 0, restock: 0, back: 5, wait: 7, fine: 45 },
    });
  });
});

describe('这一步让余量变了几分钟（slackChange）', () => {
  /** 开工、打完电话的 View，和接着做完 1201（脏乱是 mess）以后的 View。 */
  function clean(mess: MessLevel): { world: World; before: View; after: View } {
    const world = small({ 1201: departure({ mess }) });
    const called = play(world, initial(world), act.call());
    return { world, before: observe(world, called), after: observe(world, apply(world, called, act.service(1201))) };
  }

  it('没有上一步：0', () => {
    const { world, after } = clean('disaster');
    expect(slackChange(null, after, world.params)).toBe(0);
  });

  it.each<[MessLevel, Minute]>([
    ['tidy', 5],
    ['normal', -1],
    ['disaster', -19],
  ])('没开过门的算 29 分钟，开出来是 %s：余量变 %i', (mess, change) => {
    const { world, before, after } = clean(mess);
    expect(slackChange(before, after, world.params)).toBe(change);
  });

  it('打电话、白等都从余量里扣', () => {
    const world = small({ 1201: departure() });
    const start = initial(world);
    const change = (state: State): Minute => slackChange(observe(world, start), observe(world, state), world.params);
    expect(change(play(world, start, act.call()))).toBe(-2);
    expect(change(play(world, start, act.wait(5)))).toBe(-5);
  });

  it('本来就躲不掉的等，等掉了不扣', () => {
    const world = small({ 1201: departure({ lateCheckout: true, availableFrom: 210 }) });
    const start = observe(world, initial(world));
    // 开工时要等 179 分钟；150 休息完，再等到 209 都还没等够，210 起才扣。209 到门口正好 210。
    expect(slackChange(start, observe(world, restedAt(world, 209)), world.params)).toBe(0);
    expect(slackChange(start, observe(world, restedAt(world, 211)), world.params)).toBe(-2);
  });
});

describe('能做的都做完以后，"最早"就是走回去还车的成绩', () => {
  it('贵宾房 276 才做完，超时罚 30：走 1，还车 5，282 还完车，合 312', () => {
    const world = small({ 1201: departure({ vipDeadline: 270 }) });
    const state = play(world, restedAt(world, 243), act.call(), act.service(1201));
    const { finishMinute, equivalentFinish } = score(world, apply(world, state, act.finish()));
    expect([state.minute, finishMinute, equivalentFinish]).toEqual([276, 282, 312]);
    expect(earliest(world, state).at).toBe(312);
  });

  it('17:00 停下的房间：510 + 走 1 + 还车 5 + 没做完 45 = 561', () => {
    const world = small({ 1201: departure() });
    const state = play(world, restedAt(world, 480), act.call(), act.service(1201));
    expect([state.minute, progress(state, 1201).workDone]).toEqual([510, 27]);
    expect(score(world, apply(world, state, act.finish())).equivalentFinish).toBe(561);
    expect(earliest(world, state).at).toBe(561);
  });
});
