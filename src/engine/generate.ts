/**
 * 生成一个班次的世界：把全部隐藏信息一次掷好（docs/DESIGN.md，"隐藏信息与线索"）。
 *
 * 这是引擎里唯一使用随机数的地方。同一个种子、同一份 params 和同一份描述目录，生成的世界永远相同；
 * 不带目录时描述都是 null。玩家的动作影响不到这里。
 *
 * 几处约定：
 *
 * 1. 时刻一律是整数分钟。params 里的时间窗 [from, to) 左闭右开，在里面等概率抽一个整数分钟，
 *    所以首尾相接的退房早、晚两段（现在是 [0, 120) 和 [120, 150)）互不重叠。
 *    打扫耗时（基础时间乘脏乱系数）也必须是整数分钟，checkParams 用 rules.cleanMinutes 逐项检查。
 *    其余耗时（callMinutes、walkMinutesPerDoor 等）和固定时刻（beforeStart、hardStop、breakLatest、
 *    vipDeadlines 等）直接取自 params，generate 不检查它们是不是整数。三档内置参数里现在用到的这些值，
 *    由 tests/params.test.ts 断言为整数；自定义 params 要自己保证，否则引擎里可能出现非整数分钟，
 *    班次甚至可能在结束前就没有合法动作。
 *
 * 2. 开工前就已退房、或客人开工前已出门的房间，availableFrom 记为 params.shift.beforeStart。
 *    它是负数，具体取值不影响玩法。时间窗都不早于开工，所以 availableFrom 小于 0 就等于"开工前"。
 *
 * 3. 子随机流。每间房的每一项各用一条随机流，种子是 `${seed}:room:${房号}:${用途}`，用途有 clue、mess、available、
 *    dndLift 和 description（房间描述，见第 5 条）；房型分配用 `${seed}:kinds`，贵宾用 `${seed}:vip`。好处有两个：
 *    以后加新的随机项（阶段 2 的事件）各用新的流，已有种子生成的房间不变，加描述时就是这样，别的隐藏信息逐字不变；
 *    调一个概率时只有受它影响的那一项会变，比如提高摘牌概率，原来摘牌的房间仍在同一时刻摘牌。
 *    批量模拟对比两组参数时，差异来自参数本身，而不是整个世界被重新掷了一遍。
 *
 * 4. 贵宾候选不够。贵宾房只从非延迟退房的退房房里抽。这样的房间少于 vipDeadlines 的长度时，
 *    从延迟退房房里随机挑出缺的数量，改成普通退房：退房时刻按开工前、早、晚三段的比例重抽。
 *    这样"贵宾数量等于时限个数"和"贵宾不是延迟退房"两条都不破例。
 *    按现在的参数（6 间退房房，各有一成延迟退房），周末档（3 个贵宾）约每 790 个世界补一次，
 *    标准档和紧档（2 个贵宾）约每 18000 个世界一次。周末档延迟退房的实际比例因此比 params 低约万分之二。
 *
 * 5. 房间描述。描述目录（descriptions，内容在 src/content/descriptions.ts）是随版本发布的公开内容，由调用方传进来，
 *    引擎只认识 DescriptionEntry 的形状；不传就是空目录，描述都是 null，结果和没有这一项时逐字相同（模拟器就不传）。
 *    别的隐藏信息全部掷完以后，每间房按房型（请勿打扰房摘牌后按续住房处理，用续住的描述）、线索、脏乱档位，
 *    在目录里找标签相同的条目，保持目录里的顺序，用这间房自己的随机流 `room:房号:description` 等概率挑一条；
 *    没有相符的条目就是 null。一间房的编号只由它的房型和线索（公开）、脏乱档位（和描述同一刻揭晓）、目录（公开）
 *    和它自己的随机流决定，不看别的房间，所以开门看到的描述不比脏乱档位多透露任何东西。
 *    不去重，同一班里两间标签相同的房间可能拿到同一条：按"本班已经用过的不再用"去重，开门看到的描述就会受
 *    别的、还没开门的房间的脏乱影响，等于泄露隐藏信息。目录里有空的或重复的编号时报错。
 *
 * 6. 事件（docs/DESIGN.md 的"事件"）由 generateEvents 掷：只看种子、params 和已经掷好的房间，各用自己的随机流，
 *    绑定房间的四种是 `room:房号:用途`（用途是事件的类型），每班至多一个的三种是 `${seed}:类型`，所以加了事件以后
 *    已有种子的房间逐字不变，调一种事件的概率也不影响别的事件。generate 掷完房间（和描述）以后调用它，把掷好的事件
 *    写进世界（阶段 2 事件一项的第三步，界面能显示、能回应事件以后才打开，docs/TASKS.md）；它单独导出，测试用它
 *    给受控的房间掷事件。
 */

import { allRooms, placeOf } from './layout';
import type { MessDistribution, Params } from './params';
import { createRng, type Rng } from './rng';
import { cleanMinutes } from './rules';
import type {
  DepartureClue,
  DescriptionEntry,
  DescriptionKind,
  MessLevel,
  Minute,
  RoomId,
  RoomKind,
  RoomTruth,
  ScheduledEvent,
  StayClue,
  World,
} from './types';

/**
 * 抽取时的固定顺序。顺序决定随机数映射到哪个结果，所以写死在这里，不依赖 params 里对象键的顺序。
 * 漏掉的项永远抽不到，会被 tests/generate.test.ts 的统计测试发现。
 */
const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];
/** 只用于参数检查，不参与抽取。 */
const ROOM_KINDS = ['departure', 'stayover', 'dnd'] as const satisfies readonly RoomKind[];
const STAY_CLUES = ['business', 'tourist', 'family', 'longStay'] as const satisfies readonly StayClue[];
const DEPARTURE_CLUES = ['oneNight', 'threeNightsPlus', 'partyOrFamily'] as const satisfies readonly DepartureClue[];

type CheckoutSegment = keyof Params['checkout'];
const CHECKOUT_SEGMENTS = ['beforeStart', 'early', 'late', 'lateCheckout'] as const satisfies readonly CheckoutSegment[];
/** 不含延迟退房的三段，补足贵宾候选时用。 */
const ON_TIME_SEGMENTS = ['beforeStart', 'early', 'late'] as const satisfies readonly CheckoutSegment[];

/**
 * 按 params 生成一个班次的世界。rooms 按楼层顺序（allRooms 的顺序）排列。descriptions 是描述目录，
 * 不给就是空目录，描述都是 null。规则见文件开头的注释。
 */
export function generate(seed: string, params: Params, descriptions: readonly DescriptionEntry[] = []): World {
  const ids = allRooms(params);
  checkParams(params, ids.length);
  checkDescriptions(descriptions);

  const stream = (purpose: string): Rng => createRng(`${seed}:${purpose}`);

  const kinds = stream('kinds').shuffle(kindPool(params.mix));
  const drawn = ids.map((id, index) => {
    const kind = kinds[index];
    // checkParams 已经保证房型数量等于房间数量，这里只是让类型检查知道。
    if (kind === undefined) throw new Error('generate: 房型数量少于房间数量');
    return drawRoom(id, kind, params, (aspect) => stream(`room:${id}:${aspect}`));
  });

  const vipRng = stream('vip');
  const withVips = assignVipDeadlines(ensureVipCandidates(drawn, params, vipRng), params, vipRng);
  const rooms = describeRooms(withVips, descriptions, stream);

  // 事件由 generateEvents 掷（见文件开头第 6 条），界面能显示、能回应事件以后再在这里调用。
  return { seed, params, rooms, events: generateEvents(seed, params, rooms) };
}

/**
 * 掷一班的事件（文件开头第 6 条）。rooms 是这个种子掷好的房间（generate 的结果里的 rooms），按它的顺序逐间掷
 * 绑定房间的四种：续住房和请勿打扰房的淋浴声、客人中途回来，每间房的维修，退房房的失物；再掷每班至多一个的
 * 前台催房、加送毛巾、冒充者。返回的列表就按这个顺序，同一个标识（类型加房号，每班一个的只有类型）至多一个。
 * 前台催房先掷时刻，再在到那一刻已经退了房、不是贵宾房的退房房里等概率掷一间，一间都没有就不催。
 * 客人回来的那一分钟在这间房的打扫时长里等概率（不含 0 和总时长），总时长不到 2 分钟就没有这个事件。
 */
export function generateEvents(seed: string, params: Params, rooms: readonly RoomTruth[]): ScheduledEvent[] {
  const stream = (purpose: string): Rng => createRng(`${seed}:${purpose}`);
  const ev = params.events;
  const events: ScheduledEvent[] = [];

  for (const room of rooms) {
    const roomStream = (type: ScheduledEvent['type']): Rng => stream(`room:${room.id}:${type}`);
    if (room.kind !== 'departure') {
      if (roomStream('showerNoise').chance(ev.showerNoise.chancePerStayover)) {
        events.push({ type: 'showerNoise', room: room.id });
      }
      const returns = roomStream('guestReturns');
      const total = cleanMinutes(room.kind, room.mess, params);
      if (returns.chance(ev.guestReturns.chancePerStayover) && total >= 2) {
        const afterWork = returns.int(1, total - 1);
        const outcome = returns.chance(ev.guestReturns.continueChance) ? 'continue' : 'comeBackLater';
        events.push({ type: 'guestReturns', room: room.id, afterWork, outcome });
      }
    }
    if (roomStream('maintenance').chance(ev.maintenance.chancePerRoom)) {
      events.push({ type: 'maintenance', room: room.id });
    }
    if (room.kind === 'departure') {
      const lost = roomStream('lostProperty');
      if (lost.chance(ev.lostProperty.chancePerDeparture)) {
        events.push({ type: 'lostProperty', room: room.id, valuable: lost.chance(ev.lostProperty.valuableShare) });
      }
    }
  }

  const rush = stream('rushRequest');
  if (rush.chance(ev.rushRequest.chancePerShift)) {
    const at = minuteIn(rush, ev.rushRequest.from, ev.rushRequest.to);
    const candidates = rooms.filter(
      (room) => room.kind === 'departure' && room.vipDeadline === null && room.availableFrom <= at,
    );
    if (candidates.length > 0) events.push({ type: 'rushRequest', room: rush.pick(candidates).id, at });
  }
  const towels = stream('extraTowels');
  if (towels.chance(ev.extraTowels.chancePerShift)) {
    events.push({ type: 'extraTowels', at: minuteIn(towels, ev.extraTowels.from, ev.extraTowels.to) });
  }
  const impostor = stream('impostor');
  if (impostor.chance(ev.impostor.chancePerShift)) {
    events.push({ type: 'impostor', at: minuteIn(impostor, ev.impostor.from, ev.impostor.to) });
  }
  return events;
}

/** 参数自相矛盾时直接报错，不生成一个悄悄出错的世界。 */
function checkParams(params: Params, roomCount: number): void {
  const { departures, stayovers, dnd } = params.mix;
  if (departures + stayovers + dnd !== roomCount) {
    throw new Error(`generate: mix 合计 ${departures + stayovers + dnd} 间，楼层里有 ${roomCount} 间`);
  }
  if (params.vipDeadlines.length > departures) {
    throw new Error(`generate: 有 ${params.vipDeadlines.length} 个贵宾时限，退房房只有 ${departures} 间`);
  }
  const onTimeShare = ON_TIME_SEGMENTS.reduce((sum, segment) => sum + params.checkout[segment].share, 0);
  if (params.vipDeadlines.length > 0 && !(onTimeShare > 0)) {
    throw new Error('generate: 有贵宾时限，但退房分布里没有非延迟退房的部分');
  }
  // 每种房型乘每档脏乱系数都要得到整数分钟；不是整数时 cleanMinutes 抛错。
  for (const kind of ROOM_KINDS) {
    for (const mess of MESS_LEVELS) cleanMinutes(kind, mess, params);
  }
}

/** 描述目录里有空的或重复的编号时直接报错：编号要能唯一认出一条描述。 */
function checkDescriptions(descriptions: readonly DescriptionEntry[]): void {
  const seen = new Set<string>();
  for (const { id } of descriptions) {
    if (id === '' || seen.has(id)) throw new Error(`generate: 描述目录里有空的或重复的编号 ${JSON.stringify(id)}`);
    seen.add(id);
  }
}

/** 按 mix 排好的房型，打乱后按楼层顺序分给各个房间。 */
function kindPool(mix: Params['mix']): RoomKind[] {
  return [
    ...Array<RoomKind>(mix.departures).fill('departure'),
    ...Array<RoomKind>(mix.stayovers).fill('stayover'),
    ...Array<RoomKind>(mix.dnd).fill('dnd'),
  ];
}

/** 一间房除贵宾和描述以外的隐藏信息，描述先写 null（describeRooms 最后再挑）。aspect 是用途名，每个用途一条随机流。 */
function drawRoom(id: RoomId, kind: RoomKind, params: Params, stream: (aspect: string) => Rng): RoomTruth {
  const place = placeOf(id, params);

  if (kind === 'departure') {
    const clue = pickByShare(stream('clue'), DEPARTURE_CLUES, params.departureClues);
    return {
      id,
      place,
      kind,
      clue,
      mess: drawMess(stream('mess'), params.departureClues[clue].mess),
      ...drawCheckout(stream('available'), params, CHECKOUT_SEGMENTS),
      vipDeadline: null,
      dndLiftsAt: null,
      descriptionId: null,
    };
  }

  // 续住房和请勿打扰房都带续住线索；请勿打扰房摘牌后按续住房处理。
  const clue = pickByShare(stream('clue'), STAY_CLUES, params.stayClues);
  return {
    id,
    place,
    kind,
    clue,
    mess: drawMess(stream('mess'), params.stayClues[clue].mess),
    availableFrom: drawGuestLeaves(stream('available'), params, clue),
    lateCheckout: false,
    vipDeadline: null,
    dndLiftsAt: kind === 'dnd' ? drawDndLift(stream('dndLift'), params) : null,
    descriptionId: null,
  };
}

/** 按 share 抽一条线索。 */
function pickByShare<K extends string>(rng: Rng, order: readonly K[], table: Record<K, { share: number }>): K {
  return rng.pick(order, order.map((key) => table[key].share));
}

function drawMess(rng: Rng, mess: MessDistribution): MessLevel {
  return rng.pick(MESS_LEVELS, MESS_LEVELS.map((level) => mess[level]));
}

/** 在时间窗 [from, to) 里等概率抽一个整数分钟。 */
function minuteIn(rng: Rng, from: Minute, to: Minute): Minute {
  if (!(Number.isInteger(from) && Number.isInteger(to) && from < to)) {
    throw new Error(`generate: 时间窗 [${from}, ${to}) 必须是非空的整数分钟区间`);
  }
  return rng.int(from, to - 1);
}

/** 退房房的退房时刻（availableFrom）：按 segments 里各段的 share 选一段，再在段内抽时刻。 */
function drawCheckout(
  rng: Rng,
  params: Params,
  segments: readonly CheckoutSegment[],
): Pick<RoomTruth, 'availableFrom' | 'lateCheckout'> {
  const { checkout } = params;
  const segment = rng.pick(segments, segments.map((name) => checkout[name].share));
  switch (segment) {
    case 'beforeStart':
      return { availableFrom: params.shift.beforeStart, lateCheckout: false };
    case 'early':
    case 'late':
      return { availableFrom: minuteIn(rng, checkout[segment].from, checkout[segment].to), lateCheckout: false };
    case 'lateCheckout':
      return { availableFrom: checkout.lateCheckout.at, lateCheckout: true };
  }
}

/**
 * 续住房和请勿打扰房的客人出门时刻（availableFrom）。
 * 请勿打扰房实际最早可进的时刻是 max(dndLiftsAt, availableFrom)，摘牌不等于客人已出门。
 * 以 min(1, inRoomAtStart + inRoomBoost) 的概率开工时人在房内，出门时刻在线索的时间窗里抽，
 * 再整体推迟 leaveDelay；否则客人开工前已出门。周末档的这个做法和 prototype/README.md 一致。
 */
function drawGuestLeaves(rng: Rng, params: Params, clue: StayClue): Minute {
  const { inRoomAtStart, leaveFrom, leaveTo } = params.stayClues[clue];
  const { inRoomBoost, leaveDelay } = params.guests;
  if (!rng.chance(Math.min(1, inRoomAtStart + inRoomBoost))) return params.shift.beforeStart;
  return minuteIn(rng, leaveFrom + leaveDelay, leaveTo + leaveDelay);
}

/** 请勿打扰房的摘牌时刻；null 表示整班不摘。 */
function drawDndLift(rng: Rng, params: Params): Minute | null {
  const { liftChance, liftFrom, liftTo } = params.dnd;
  return rng.chance(liftChance) ? minuteIn(rng, liftFrom, liftTo) : null;
}

function isVipCandidate(room: RoomTruth): boolean {
  return room.kind === 'departure' && !room.lateCheckout;
}

/** 贵宾候选不够时，把缺的数量的延迟退房房改成普通退房（见文件开头第 4 条）。 */
function ensureVipCandidates(rooms: RoomTruth[], params: Params, rng: Rng): RoomTruth[] {
  const shortfall = params.vipDeadlines.length - rooms.filter(isVipCandidate).length;
  if (shortfall <= 0) return rooms;

  const lateIds = rooms.filter((room) => room.kind === 'departure' && room.lateCheckout).map((room) => room.id);
  const promoted = new Set(rng.shuffle(lateIds).slice(0, shortfall));
  return rooms.map((room) =>
    promoted.has(room.id) ? { ...room, ...drawCheckout(rng, params, ON_TIME_SEGMENTS) } : room,
  );
}

/** 从候选里随机抽出贵宾房，按 vipDeadlines 的顺序依次分配时限。 */
function assignVipDeadlines(rooms: RoomTruth[], params: Params, rng: Rng): RoomTruth[] {
  const chosen = rng.shuffle(rooms.filter(isVipCandidate).map((room) => room.id));
  const deadlineOf = new Map<RoomId, Minute>();
  for (const [index, deadline] of params.vipDeadlines.entries()) {
    const id = chosen[index];
    // ensureVipCandidates 之后候选一定够数。
    if (id === undefined) throw new Error('generate: 贵宾候选不够');
    deadlineOf.set(id, deadline);
  }
  return rooms.map((room) => ({ ...room, vipDeadline: deadlineOf.get(room.id) ?? null }));
}

/**
 * 给每间房挑描述（见文件开头第 5 条）：目录里标签和这间房相符的条目，按目录的顺序，用这间房自己的随机流等概率挑一条；
 * 没有相符的条目就留着 null。目录为空时原样返回。
 */
function describeRooms(
  rooms: RoomTruth[],
  descriptions: readonly DescriptionEntry[],
  stream: (purpose: string) => Rng,
): RoomTruth[] {
  if (descriptions.length === 0) return rooms;
  return rooms.map((room) => {
    const kind: DescriptionKind = room.kind === 'departure' ? 'departure' : 'stayover';
    const candidates = descriptions.filter(
      (entry) => entry.kind === kind && entry.clue === room.clue && entry.mess === room.mess,
    );
    if (candidates.length === 0) return room;
    return { ...room, descriptionId: stream(`room:${room.id}:description`).pick(candidates).id };
  });
}
