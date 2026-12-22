/**
 * 采样：从一个 View 抽"可能的世界"（docs/DESIGN.md 的"老手"）。老手（veteran.ts）和赶车的把握（odds.ts）都用它。
 *
 * 1. 只看 View 和 params，拿不到 World。先把日志读成一份已知的事（knownFrom），再按 params 里公开的分布，抽和这些事
 *    对得上的世界（sampleWorld）。抽出来的世界要是真的，玩家照样做到这一步，看到的会和现在的 View 一模一样
 *    （tests/sampling.property.test.ts 从开工重放日志来查，描述编号也照抄）。逐项的抽法和 generate 用的是同一份
 *    （src/engine/draws.ts），不导入 generate，也不读种子。
 *
 * 2. 抽法是拒绝采样：照公开的分布抽，对不上已知的事就重抽，抽到对得上为止。这样得到的正好是条件分布，不用另写一份公式。
 *    时刻的范围都是左开右闭 (after, by]：
 *    - 脏乱：开过门就是看到的那一档，没开过照线索的分布。
 *    - 退房：没标记已退的，晚于最近一通电话的挂断时刻。标记了的，晚于标记以前最后一通电话的挂断时刻，不晚于标记它的那通
 *      电话的挂断时刻；被前台催过的，还不晚于催的时刻。延迟退房印在任务单上，时刻是公开的。
 *    - 客人出门（续住房和请勿打扰房）：没敲过门的不加条件。被拒过的，晚于那次到门口的时刻，并且往上取整正好是客人说的
 *      回来时间。敲门这一关过了的（进了门，或者听到淋浴声），不晚于那次到门口的时刻。到了门口没敲门的（加送毛巾以后布草
 *      不够、来不及）不算敲过。
 *    - 摘牌：还不知道摘牌的，晚于最近一次确认仍挂牌的时刻，或者整班不摘。知道了的，晚于得知以前最后一次看到还挂着的
 *      时刻，不晚于得知的那一刻（路过、停留时得知的，日志只写在哪个动作里，取那个动作里最后一次看到它门位的时刻）。
 *    - 已经发生的事件原样留着。没发生的，以到现在都没发生为条件：开过门的房间没有淋浴声；做完的房间没有客人中途回来、维修
 *      和失物；做到一半的，客人还没回来；加送毛巾晚于最近一次路过有房间的门位；冒充者晚于最近一次做完房间。
 *    - 前台催房和退房时刻一起抽，有一样对不上就都重抽：催哪一间，看催的那一刻哪几间已经退了。还没催过，就是今天不催、
 *      时刻还没到，或者到点时那间已经做完；催过了，那一刻已经退了的房间越多，正好挑中它的可能越小。
 *
 * 3. 随机数。第几个场景、哪间房、哪一类隐藏信息，各有自己的随机流，起点由任务单（房号、房型、线索、延迟退房、贵宾时限）
 *    派生，和这一班的种子无关，也和 View 里别的东西无关。所以同一个 View 抽出来的世界永远相同；而且同一班里前后两步，
 *    没被新消息推翻的那些值不变，把握变了是因为发生了事，不是因为重新抽了一次签。只有退房时刻和前台催房是一起抽、一起
 *    重抽的，打完电话、催过房的那一步，个别场景里没被推翻的也会跟着换（量过，几万个值里一两个）。
 *    任务单不含描述编号：界面开班带描述目录，模拟器不带，两边抽出来的世界要一样。
 *
 * 4. 描述编号照抄 View 里的（没开过门的是 null），推演用不着它。
 */

import {
  ON_TIME_SEGMENTS,
  cleanMinutes,
  createSeekableRng,
  drawCheckout,
  drawDndLift,
  drawExtraTowels,
  drawGuestLeaves,
  drawGuestReturns,
  drawImpostor,
  drawLostProperty,
  drawMaintenance,
  drawMess,
  drawRushMinute,
  drawShowerNoise,
  hashSeed,
  messDistribution,
  mixSeed,
  rushCandidates,
  sightingsOf,
  type Clue,
  type EventRecord,
  type LogEntry,
  type MessLevel,
  type Minute,
  type Params,
  type Place,
  type Rng,
  type RoomId,
  type RoomTruth,
  type RoomView,
  type ScheduledEvent,
  type StayClue,
  type View,
  type World,
} from '../engine';

/** 一个时刻已知的范围，左开右闭 (after, by]；没有下界、上界时是负无穷、正无穷。 */
interface Range {
  after: Minute;
  by: Minute;
}

type GuestReturns = Extract<ScheduledEvent, { type: 'guestReturns' }>;
type RushRequest = Extract<ScheduledEvent, { type: 'rushRequest' }>;

/** 一间房到现在为止已知的事（文件开头第 2 条）。 */
interface KnownRoom {
  readonly room: RoomView;
  /** 退房房的退房时刻，续住房和请勿打扰房的客人出门时刻。 */
  readonly leaves: Range;
  /** 请勿打扰房的摘牌时刻；还不知道摘牌时 by 是正无穷，整班不摘也对得上。 */
  readonly lifts: Range;
  /** 已经听到过淋浴声、报修过。 */
  shower: boolean;
  repaired: boolean;
  /** 已经发生过的客人中途回来：累计做到第几分钟、说了什么；没发生过为 null。 */
  returned: Pick<GuestReturns, 'afterWork' | 'outcome'> | null;
  /** 已经捡到的失物贵不贵重；没捡到过为 null。 */
  lost: { readonly valuable: boolean } | null;
}

/** 每班至多一个的加送毛巾、冒充者：发生过没有，掷好的时刻已知的范围。 */
interface KnownOnce extends Range {
  happened: boolean;
}

/** 从一个 View 读出来的、抽世界要用的全部已知的事。只由 knownFrom 构造。 */
export interface Known {
  readonly view: View;
  readonly params: Params;
  /** 随机流的起点，由任务单派生（文件开头第 3 条）。 */
  readonly origin: number;
  /** 按 view.rooms 的顺序。 */
  readonly rooms: readonly KnownRoom[];
  /** 已经催过的前台催房；没催过为 null。 */
  readonly rush: { readonly room: RoomId; readonly at: Minute } | null;
  readonly towels: Readonly<KnownOnce>;
  readonly impostor: Readonly<KnownOnce>;
}

/** 把 View 的日志读成已知的事（文件开头第 2 条）。不修改 view。 */
export function knownFrom(view: View, params: Params): Known {
  const rooms = view.rooms.map(
    (room): KnownRoom => ({
      room,
      leaves: anytime(),
      lifts: anytime(),
      shower: false,
      repaired: false,
      returned: null,
      lost: null,
    }),
  );
  const towels: KnownOnce = { happened: false, ...anytime() };
  const impostor: KnownOnce = { happened: false, ...anytime() };
  let rush: Known['rush'] = null;
  // 日志读到哪里为止，已经标记已退的退房房、已经得知摘牌的请勿打扰房。
  const flagged = new Set<RoomId>();
  const lifted = new Set<RoomId>();

  for (const entry of view.log) {
    const seen = sightingsOf(entry, params);
    const call = entry.outcome.type === 'called' ? entry.outcome : null;

    // 摘牌：电话按挂断时刻，路过和停留按看到它门位的时刻。
    for (const { room, lifts } of rooms) {
      if (room.kind !== 'dnd' || lifted.has(room.id)) continue;
      const minutes = seen.filter((sighting) => samePlace(sighting.place, room.place)).map((sighting) => sighting.minute);
      if (call !== null) minutes.push(entry.end);
      const byCall = call !== null && call.newlyLifted.includes(room.id);
      if (byCall || entry.noticedLifted.includes(room.id)) {
        lifts.by = byCall ? entry.end : Math.max(...minutes);
        lifted.add(room.id);
      } else lifts.after = Math.max(lifts.after, ...minutes);
    }

    // 前台催房：催的那间到催的时刻已经退了。先于这一步的电话处理：挂断以前催到的，电话不再报它（rules.ts 开头第 5 条）。
    const rushed = recordOf(entry, 'rushRequest');
    if (rushed !== undefined) {
      rush = { room: rushed.room, at: rushed.at };
      const { leaves } = find(rooms, rushed.room);
      leaves.by = Math.min(leaves.by, rushed.at);
      flagged.add(rushed.room);
    }

    // 电话：报了的不晚于挂断时刻，没报的晚于挂断时刻。
    if (call !== null) {
      for (const { room, leaves } of rooms) {
        if (room.kind !== 'departure' || flagged.has(room.id)) continue;
        if (call.newlyDeparted.includes(room.id)) {
          leaves.by = entry.end;
          flagged.add(room.id);
        } else leaves.after = Math.max(leaves.after, entry.end);
      }
    }

    // 打扫：敲门知道客人出没出门；客人中途回来的那一分钟，照到门口以后做的分钟数算（一间房在这以前没有停过：能让它停下的
    // 只有客人回来这一次和 17:00）。
    if (entry.action.type === 'service') {
      const known = find(rooms, entry.action.room);
      const atDoor = doorTime(entry);
      if (known.room.kind !== 'departure') readKnock(known.leaves, entry, atDoor, params);
      const back = recordOf(entry, 'guestReturns');
      if (back !== undefined) known.returned = { afterWork: back.at - atDoor, outcome: back.outcome };
    }

    for (const record of entry.events) {
      if (record.type === 'showerNoise') find(rooms, record.room).shower = true;
      if (record.type === 'maintenance') find(rooms, record.room).repaired = true;
      if (record.type === 'lostProperty') find(rooms, record.room).lost = { valuable: record.valuable };
    }

    // 加送毛巾：路过有房间的门位（17:00 以前）却没被叫住，就是时刻还没到；被叫住了，就是上一个这样的门位以后才到的时刻。
    if (!towels.happened && walks(entry)) {
      const given = recordOf(entry, 'extraTowels');
      for (const { place, minute } of seen.slice(0, -1)) {
        if (place.door === 0 || minute >= params.shift.hardStop) continue;
        if (given !== undefined && minute >= given.at) break;
        towels.after = Math.max(towels.after, minute);
      }
      if (given !== undefined) {
        towels.happened = true;
        towels.by = given.at;
      }
    }

    // 冒充者：做完一间房却没碰上，就是时刻还没到；按打扫做完的那一刻比，不含报修的分钟数。
    if (!impostor.happened && entry.outcome.type === 'cleaned') {
      const { doneAt } = find(rooms, entry.outcome.room).room;
      if (doneAt === null) throw new Error(`采样：日志里 ${entry.outcome.room} 做完了，View 里却没有`);
      if (recordOf(entry, 'impostor') === undefined) impostor.after = Math.max(impostor.after, doneAt);
      else {
        impostor.happened = true;
        impostor.by = doneAt;
      }
    }
  }
  return { view, params, origin: hashSeed(sheetOf(view)), rooms, rush, towels, impostor };
}

/** 隐藏信息的种类，各有各的随机流。数字只用来派生随机流的起点；改了，抽出来的世界就都变了。 */
const STREAM = {
  mess: 0,
  leaves: 1,
  dndLift: 2,
  showerNoise: 3,
  guestReturns: 4,
  maintenance: 5,
  lostProperty: 6,
  rushRequest: 7,
  extraTowels: 8,
  impostor: 9,
} as const;
const STREAM_KINDS = Object.keys(STREAM).length;

/**
 * 第 index 间房的 what 这一类、第 attempt 次一起重抽用的随机流；每班一个的，index 取房间总数。
 * 背后是同一个对象换起点，所以拿到就用完，不能同时留着两条。
 */
type Streams = (index: number, what: keyof typeof STREAM, attempt?: number) => Rng;

/** 重抽的次数上限。真实的世界总对得上，所以一定抽得到；抽不到说明日志读错了，直接报错，不空转。 */
const MAX_DRAWS = 1_000_000;

/** 不是延迟退房的退房房：要和前台催房一起抽退房时刻（写进 truth）。 */
interface Departure {
  readonly truth: RoomTruth;
  readonly leaves: Range;
  readonly index: number;
}

/**
 * 抽第 scenario 个（从 0 数起）和 known 对得上的世界，见文件开头第 2、3 条。同样的参数给出同样的世界。
 * given 把一间还没开过门的房间的脏乱定成某一档，别的随机流都不动：赶车的把握用它算"开出来是这一档会怎样"。
 */
export function sampleWorld(known: Known, scenario: number, given: { room: RoomId; mess: MessLevel } | null = null): World {
  const { params } = known;
  if (given !== null && find(known.rooms, given.room).room.mess !== null) {
    throw new Error(`采样：${given.room} 开过门，脏乱已经知道了`);
  }
  const rng = createSeekableRng();
  const origin = mixSeed(known.origin, scenario);
  const stream: Streams = (index, what, attempt = 0) => {
    rng.seek(mixSeed(mixSeed(origin, index * STREAM_KINDS + STREAM[what]), attempt));
    return rng;
  };

  const rooms: RoomTruth[] = [];
  const events: ScheduledEvent[] = [];
  const departures: Departure[] = [];
  known.rooms.forEach(({ room, leaves, lifts, shower, returned, repaired, lost }, index) => {
    const { id, kind, clue, doneAt } = room;
    const mess =
      given !== null && given.room === id
        ? given.mess
        : (room.mess ?? drawMess(stream(index, 'mess'), messDistribution(clue, params)));
    const truth: RoomTruth = {
      id,
      place: room.place,
      kind,
      clue,
      mess,
      // 退房房先填延迟退房的时刻，不是延迟退房的下面和前台催房一起抽。
      availableFrom:
        kind === 'departure' ? params.checkout.lateCheckout.at : drawLeaving(stream(index, 'leaves'), room, leaves, params),
      lateCheckout: room.lateCheckout,
      vipDeadline: room.vipDeadline,
      dndLiftsAt: kind === 'dnd' ? drawOnce(stream(index, 'dndLift'), drawDndLift, lifts, room.dndLifted, params) : null,
      descriptionId: room.descriptionId,
    };
    rooms.push(truth);
    if (kind === 'departure' && !room.lateCheckout) departures.push({ truth, leaves, index });

    if (kind !== 'departure') {
      if (shower || (room.mess === null && drawShowerNoise(stream(index, 'showerNoise'), params))) {
        events.push({ type: 'showerNoise', room: id });
      }
      const total = cleanMinutes(kind, mess, params);
      const back = returned ?? (doneAt === null ? drawReturns(stream(index, 'guestReturns'), total, room.workDone, params) : null);
      if (back !== null) events.push({ type: 'guestReturns', room: id, ...back });
    }
    if (repaired || (doneAt === null && drawMaintenance(stream(index, 'maintenance'), params))) {
      events.push({ type: 'maintenance', room: id });
    }
    if (kind === 'departure') {
      const found = lost ?? (doneAt === null ? drawLostProperty(stream(index, 'lostProperty'), params) : null);
      if (found !== null) events.push({ type: 'lostProperty', room: id, ...found });
    }
  });

  const rush = drawDepartures(known, rooms, departures, stream);
  if (rush !== null) events.push(rush);
  const { towels, impostor } = known;
  const towelsAt = drawOnce(stream(rooms.length, 'extraTowels'), drawExtraTowels, towels, towels.happened, params);
  if (towelsAt !== null) events.push({ type: 'extraTowels', at: towelsAt });
  const impostorAt = drawOnce(stream(rooms.length, 'impostor'), drawImpostor, impostor, impostor.happened, params);
  if (impostorAt !== null) events.push({ type: 'impostor', at: impostorAt });

  // 种子留空：这是抽出来的世界，不是哪个种子掷的。
  return { seed: '', params, rooms, events };
}

/**
 * 退房时刻和前台催房一起抽，有一样对不上就都重抽（文件开头第 2 条最后一项）。退房时刻写进 departures 的 truth
 * （和 rooms 里是同一批对象），返回催房的事件；今天不催为 null。
 */
function drawDepartures(
  known: Known,
  rooms: readonly RoomTruth[],
  departures: readonly Departure[],
  stream: Streams,
): RushRequest | null {
  const { params, rush } = known;
  for (let attempt = 0; attempt < MAX_DRAWS; attempt++) {
    for (const { truth, leaves, index } of departures) {
      const rng = stream(index, 'leaves', attempt);
      truth.availableFrom = until(
        () => drawCheckout(rng, params, ON_TIME_SEGMENTS).availableFrom,
        (minute) => within(minute, leaves),
      );
    }
    const rng = stream(rooms.length, 'rushRequest', attempt);
    if (rush !== null) {
      // 催过了：那一刻已经退了的几间里等概率挑一间，挑中的正好是它。它自己总在里面，所以至少有一间。
      if (rng.chance(1 / rushCandidates(rooms, rush.at).length)) return { type: 'rushRequest', ...rush };
      continue;
    }
    const at = drawRushMinute(rng, params);
    const candidates = at === null ? [] : rushCandidates(rooms, at);
    if (at === null || candidates.length === 0) return null;
    const { id } = rng.pick(candidates);
    // 时刻已经过了、到点时那间还没做完，前台早就催过了，和"还没催过"对不上。
    const { doneAt } = find(known.rooms, id).room;
    if (at > known.view.minute || (doneAt !== null && doneAt <= at)) return { type: 'rushRequest', room: id, at };
  }
  throw new Error('采样：退房时刻和前台催房抽不到对得上的');
}

/** 客人出门的时刻（续住房和请勿打扰房）。 */
function drawLeaving(rng: Rng, room: RoomView, leaves: Range, params: Params): Minute {
  const { clue } = room;
  if (!isStayClue(clue, params)) throw new Error(`采样：${room.id} 的线索 ${clue} 不是续住线索`);
  return until(
    () => drawGuestLeaves(rng, params, clue),
    (minute) => within(minute, leaves),
  );
}

/** 客人中途回来：以打扫到第 workDone 分钟还没回来为条件。正好在第 workDone 分钟回来的也算没发生：那一刻是 17:00，先停下。 */
function drawReturns(rng: Rng, total: Minute, workDone: Minute, params: Params): ReturnType<typeof drawGuestReturns> {
  return until(
    () => drawGuestReturns(rng, params, total),
    (back) => back === null || back.afterWork >= workDone,
  );
}

/**
 * 至多发生一次的事（摘牌、加送毛巾、冒充者）掷在什么时刻，不发生为 null。已经发生了的，时刻在 range 里；
 * 还没发生的，要么不发生，要么晚于 range.after。
 */
function drawOnce(
  rng: Rng,
  draw: (rng: Rng, params: Params) => Minute | null,
  range: Range,
  happened: boolean,
  params: Params,
): Minute | null {
  return until(
    () => draw(rng, params),
    (minute) => (minute === null ? !happened : within(minute, range)),
  );
}

/** 一直抽到 fits 为真。 */
function until<T>(draw: () => T, fits: (value: T) => boolean): T {
  for (let i = 0; i < MAX_DRAWS; i++) {
    const value = draw();
    if (fits(value)) return value;
  }
  throw new Error('采样：抽不到和已知的事对得上的值');
}

function within(minute: Minute, range: Range): boolean {
  return minute > range.after && minute <= range.by;
}

function anytime(): Range {
  return { after: Number.NEGATIVE_INFINITY, by: Number.POSITIVE_INFINITY };
}

/** 任务单上印着的，随机流的起点由它派生（文件开头第 3 条）。 */
function sheetOf(view: View): string {
  return JSON.stringify(view.rooms.map((room) => [room.id, room.kind, room.clue, room.lateCheckout, room.vipDeadline]));
}

/** 打扫的这一步什么时刻到的门口：出发加步行，再加途中加送毛巾停下的分钟数。 */
function doorTime(entry: LogEntry): Minute {
  return entry.start + entry.walk + (recordOf(entry, 'extraTowels')?.minutes ?? 0);
}

/** 从敲门的结果读客人出门的时刻（文件开头第 2 条"客人出门"）。 */
function readKnock(leaves: Range, entry: LogEntry, atDoor: Minute, params: Params): void {
  const { outcome } = entry;
  if (outcome.type === 'knockRefused') {
    leaves.after = Math.max(leaves.after, atDoor, outcome.comeBackAt - params.comeBackRounding);
    leaves.by = Math.min(leaves.by, outcome.comeBackAt);
  } else if (outcome.type !== 'turnedBack' || outcome.reason === 'showerNoise') {
    leaves.by = Math.min(leaves.by, atDoor);
  }
}

/** 这一步走路（打扫、补货、休息、收工），途中可能被叫住加送毛巾。打电话、等待和回应不走路。 */
function walks(entry: LogEntry): boolean {
  const { type } = entry.action;
  return type === 'service' || type === 'restock' || type === 'break' || type === 'finish';
}

/** 这一步里 type 类的事件记录，一步里同一类至多一个。 */
function recordOf<T extends EventRecord['type']>(entry: LogEntry, type: T): Extract<EventRecord, { type: T }> | undefined {
  return entry.events.find((record): record is Extract<EventRecord, { type: T }> => record.type === type);
}

function find(rooms: readonly KnownRoom[], id: RoomId): KnownRoom {
  const known = rooms.find(({ room }) => room.id === id);
  if (known === undefined) throw new Error(`采样：View 里没有房间 ${id}`);
  return known;
}

function isStayClue(clue: Clue, params: Params): clue is StayClue {
  return Object.hasOwn(params.stayClues, clue);
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}
