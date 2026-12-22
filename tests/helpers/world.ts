/**
 * 规则测试用的受控世界。
 *
 * 从 generate 生成的世界出发，按房号整个换掉任务单信息和隐藏信息
 * （kind、clue、mess、availableFrom、lateCheckout、vipDeadline、dndLiftsAt）。
 * id 和 place 仍由房号决定。事件默认没有，要的话用 options.events 写明（掷好的事件，同一个标识至多一个）。descriptionId 是可选的：写了就用写的，不写就是 null：受控世界换了房型、
 * 线索和脏乱，生成时挑的描述对不上（generate 在这里不带描述目录，给的本来就是 null）；departure、stayover、dnd
 * 不给它默认值。
 *
 * 没写到的房间一律换成"整班不摘牌的请勿打扰房"：玩家永远不会得知它摘牌，
 * 所以它不能打扫、不挡收工，路过和打电话也得不到它的任何消息。
 * 这样每个用例只受自己写出来的房间影响，不依赖某个种子恰好生成了什么。
 *
 * 参数默认是 HAND_PARAMS，不是上线的 PARAMS：受控世界里的钟点都是手算的，调参不该动它们（见 HAND_PARAMS 的说明）。
 */

import { generate } from '../../src/engine/generate';
import { PARAMS, type Params, type Tier } from '../../src/engine/params';
import type { Clue, MessLevel, Minute, RoomId, RoomKind, ScheduledEvent, World } from '../../src/engine/types';

/**
 * 手算的用例用的参数，三档各一套：和 PARAMS 只差打给主管（2 分钟）和登记贵重失物（5 分钟，登记 3 加一通电话 2），这两个数停在
 * 2026-12-22 调参以前（那次改成了 3 和 6）。受控世界里的钟点是一步一步手算出来的，很多正好卡在时限、退房、摘牌的边界上，
 * 而规则对不对和一通电话打几分钟无关：跟着调参改，两百多个用例都要重算，还容易把边界改没了。以后再调别的数，也在这里把它停住。
 * 上线的数值不归受控世界管：tests/params.test.ts、对三档跑的性质测试、模拟器的冒烟测试和 tests/ui-records.test.ts 钉住的几班
 * 用的都是 PARAMS。
 */
export const HAND_PARAMS: Readonly<Record<Tier, Params>> = Object.freeze({
  standard: handParams(PARAMS.standard),
  tight: handParams(PARAMS.tight),
  weekend: handParams(PARAMS.weekend),
});

function handParams(params: Params): Params {
  const { events } = params;
  const lostProperty = Object.freeze({ ...events.lostProperty, valuableMinutes: 5 });
  return Object.freeze({ ...params, callMinutes: 2, events: Object.freeze({ ...events, lostProperty }) });
}

/** 受控世界里每间房写明的字段。 */
export interface RoomSetup {
  kind: RoomKind;
  clue: Clue;
  mess: MessLevel;
  availableFrom: Minute;
  lateCheckout: boolean;
  vipDeadline: Minute | null;
  dndLiftsAt: Minute | null;
  /** 房间描述的编号。可选，构造函数不给默认值：没写就是 null，写了就用写的。 */
  descriptionId?: string | null;
}

/** 开工前（params.shift.beforeStart，三档都是 -30）：开工前就已退房，或客人开工前已出门。 */
export const BEFORE_START: Minute = PARAMS.standard.shift.beforeStart;

type RoomOptions = Partial<Omit<RoomSetup, 'kind'>>;

/** 退房房。默认：住一晚，普通脏乱，开工前已退房，不是延迟退房，不是贵宾房。 */
export function departure(options: RoomOptions = {}): RoomSetup {
  return {
    kind: 'departure',
    clue: 'oneNight',
    mess: 'normal',
    availableFrom: BEFORE_START,
    lateCheckout: false,
    vipDeadline: null,
    dndLiftsAt: null,
    ...options,
  };
}

/** 续住房。默认：商务客人，普通脏乱，客人开工前已出门。 */
export function stayover(options: RoomOptions = {}): RoomSetup {
  return {
    kind: 'stayover',
    clue: 'business',
    mess: 'normal',
    availableFrom: BEFORE_START,
    lateCheckout: false,
    vipDeadline: null,
    dndLiftsAt: null,
    ...options,
  };
}

/** 请勿打扰房。默认：商务客人，普通脏乱，客人开工前已出门，整班不摘牌。 */
export function dnd(options: RoomOptions = {}): RoomSetup {
  return {
    kind: 'dnd',
    clue: 'business',
    mess: 'normal',
    availableFrom: BEFORE_START,
    lateCheckout: false,
    vipDeadline: null,
    dndLiftsAt: null,
    ...options,
  };
}

export interface WorldOptions {
  /** 难度档，默认标准档，取 HAND_PARAMS 里那一套。给了 params 时忽略。 */
  tier?: Tier;
  params?: Params;
  seed?: string;
  /** 掷好的事件，默认没有。 */
  events?: ScheduledEvent[];
}

/**
 * 一层楼、只有 rooms 这几间房的小酒店，给受控世界的 params 用：每两间一个门位，和服务间在同一层。没有贵宾时限，别的规则照
 * 标准档，要改的写在 extra 里。房间都写明了，就没有请勿打扰房引出来的电话，几点做完可以手算。
 */
export function hotel(rooms: RoomId[], extra: Partial<Params> = {}): Params {
  const { standard } = HAND_PARAMS;
  return {
    ...standard,
    layout: { ...standard.layout, floors: [{ floor: standard.layout.servicePoint.floor, rooms }] },
    mix: { departures: rooms.length, stayovers: 0, dnd: 0 },
    vipDeadlines: [],
    ...extra,
  };
}

/** 按房号写明房间的受控世界。没写到的房间是整班不摘牌的请勿打扰房（见文件开头）。 */
export function controlledWorld(rooms: Record<RoomId, RoomSetup>, options: WorldOptions = {}): World {
  const params = options.params ?? HAND_PARAMS[options.tier ?? 'standard'];
  const base = generate(options.seed ?? 'controlled', params);
  const ids = new Set(base.rooms.map((room) => room.id));
  for (const key of Object.keys(rooms)) {
    if (!ids.has(Number(key))) throw new Error(`受控世界：楼层里没有房间 ${key}`);
  }
  return {
    ...base,
    rooms: base.rooms.map((room) => ({
      ...room,
      descriptionId: null,
      ...(rooms[room.id] ?? dnd()),
      id: room.id,
      place: room.place,
    })),
    events: options.events ?? [],
  };
}

/** 在已有的世界上改几间房的个别字段，其余不变。用来构造只差隐藏信息的第二个世界。 */
export function patchWorld(world: World, patches: Record<RoomId, Partial<RoomSetup>>): World {
  const ids = new Set(world.rooms.map((room) => room.id));
  for (const key of Object.keys(patches)) {
    if (!ids.has(Number(key))) throw new Error(`patchWorld：楼层里没有房间 ${key}`);
  }
  return {
    ...world,
    rooms: world.rooms.map((room) => ({ ...room, ...(patches[room.id] ?? {}), id: room.id, place: room.place })),
  };
}
