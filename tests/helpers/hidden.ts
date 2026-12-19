/**
 * 不泄露性质用的第二个世界。
 *
 * hideDifferently(world, state, noise)：state 是在 world 上从开工起执行一串合法动作得到的状态（前缀），
 * 返回另一个世界，只改动玩家到 state 为止还不知道的隐藏信息和还没发生的事件，改成什么由 noise 决定。
 * 同一串动作在两个世界里都合法，每一步的状态（含日志）完全相同。
 *
 * 改动的范围都从 state.rooms、state.fired 和 state.log 精确推出来。推错有两种，由不同的地方发现：
 * - 改多了（改到玩家已经知道的信息，或者让一个事件在前缀里发生、不发生、换个时刻发生）：两个世界的前缀状态会不同，
 *   或者 View 会不同（描述编号不进 State；被 17:00 截断的房间改了脏乱，状态也可能照样相同）。rules 的不泄露性质在第二个
 *   世界里逐步重放前缀、比较状态，observe 的不泄露性质还比较每一步的 View，两者合起来能发现。tests/helpers.test.ts 的
 *   自检还用固定种子在 ODD_PARAMS 和三档下各抽 1000 个前缀（没有事件的世界，和带事件的世界各一批），逐步重放、比较状态：
 *   随机抽样不一定抽得到的少见推错，只要落在这批样本里，每次都抓得到。
 * - 改少了（漏掉某一类隐藏信息或某一种事件，或者某一类里漏掉一种房型，甚至一项都不改）：前缀状态照样相同，逐步比较
 *   发现不了，不泄露性质对没改的那部分等于没查。这一侧由 tests/helpers.test.ts 的自检发现：下面"完全没揭晓的值"每类、
 *   每种房型都确实改动过，七种事件每种都确实改动过（加上、去掉或者挪了），种子也换了。"只知道范围的值"那一组没有这样的自检。
 * rules 的不泄露性质用它比较状态、合法动作和报错文字；observe 的不泄露性质用它比较 View：
 * 同一前缀的每一步，observe(world, 状态) 和 observe(第二个世界, 状态) 应当完全相同。
 *
 * 完全没揭晓的值，任意改：
 * - 没开过门的房间：脏乱，以及房间描述的编号（descriptionId，开门后才显示）。
 * - 没标记、不是延迟退房的退房房：退房时刻改到前缀结束之后。
 * - 没得知摘牌的请勿打扰房：摘牌时刻改为 null（整班不摘）或前缀结束之后。
 * - 前缀里没敲过门的续住房和请勿打扰房：客人出门时刻。去过却没敲门的也算（加送毛巾以后来不及敲门、布草不够，在门口回头）。
 *
 * 只知道范围的值（部分揭晓），在已知的范围里改：
 * - 已标记、不是延迟退房的退房房：玩家只知道退房时刻晚于标记它之前最后一通电话的挂断时刻，不晚于标记它的那通电话的
 *   挂断时刻；标记它之前没打过电话的，只知道不晚于那次挂断时刻，可以改到开工前。前台催房催的是它（催的时候顺带标成已退，
 *   可能在任何一通电话之前）：还知道退房时刻不晚于催的时刻（前台说客人已经走了；generateEvents 只催已经退了房的房间），
 *   上界取两者里早的，这样第二个世界里的催房照样合法。
 * - 敲门这一关过了的续住房和请勿打扰房（进了门，或者听到淋浴声）：只知道客人出门不晚于到门口的时刻。
 * - 敲门被拒过的续住房和请勿打扰房：只知道出门晚于被拒那次到门口的时刻，并且按 comeBackRounding 向上取整
 *   等于回来时间 c，也就是晚于 c - comeBackRounding、不晚于 c。
 *   到门口的时刻是出发加步行，再加途中加送毛巾停下的分钟数（tests/helpers/events.ts 的 doorTime）。
 * - 已知摘牌的请勿打扰房：只知道摘牌晚于得知之前每一次看到它所在门位的时刻，也晚于得知之前每一通电话的挂断时刻。
 *   上界：电话得知的，不晚于那通电话的挂断时刻；路过或停留得知的，不晚于那个动作里最后一次看到它所在门位的时刻
 *   （日志只记在哪个动作里得知，不记是那个动作里的哪一次看到的）。看到门位的时刻算上加送毛巾停下的分钟数。
 *
 * 事件（world.events）。已经发生的（标识在 state.fired 里）原样留着；还没发生的按下面的条件随意加上、去掉或者挪，
 * 条件保证它在前缀里照样不发生，玩家到 state 为止看不出有没有它。新加的都合法（types.ts 里 ScheduledEvent 的注释，
 * tests/helpers/events.ts 的 eventProblems），对着的是第二个世界改过的房间（脏乱、退房时刻）。原来没发生的那些不留，
 * 要么不要，要么重新撒一个。
 * - 淋浴声（续住房和请勿打扰房）：没开过门的房间随意加、去（敲门被拒、在门口回头都还没轮到它）；开过门的，没发生就没有。
 * - 客人中途回来（续住房和请勿打扰房）：做完了还没发生的，没有（做完就一定做到过那一分钟）；没做完的随意：没有，或者
 *   第 workDone + 1 到总时长减 1 分钟回来（总时长按第二个世界的脏乱算；被 17:00 截断的房间开过门，脏乱没改），说什么都行。
 * - 维修、失物（失物只在退房房）：做完的房间原样留着（做完时没发生，就是没有）；没做完的随意，贵重不贵重也随意。
 * - 前台催房：没发生的，三选一：没有；催的时刻晚于前缀结束（早于 17:00），催第二个世界里到那时能被催的任何一间；或者
 *   催的时刻不晚于前缀结束，催的是到那时已经做完的一间（到点时已经做完就不催，也不留痕迹）。
 * - 加送毛巾：没发生的，没有，或者时刻晚于前缀里步行途中最后一次到达有房间的门位（早于 17:00 的到达才算；
 *   没发生就没有停下，到达时刻不用挪），不晚于 17:00。
 * - 冒充者：没发生的，没有，或者时刻晚于前缀里最晚做完一间房的时刻，不晚于 17:00。
 *
 * 延迟退房房的退房时刻是公开的（任务单上注明延迟退房，时刻在 params 里），不改。
 * 种子也换掉（改成 `${world.seed}:hidden`）：View 里如果带了种子，不泄露性质就会失败。
 * rules 不读种子，rules 的不泄露性质不受影响。没有事件的世界照样按上面的条件加上事件，加上的都在前缀以后才可能发生。
 */

import { cleanMinutes, eventKeyOf } from '../../src/engine/rules';
import type {
  EventKey,
  EventRecord,
  LogEntry,
  MessLevel,
  Minute,
  Place,
  RoomId,
  RoomTruth,
  ScheduledEvent,
  State,
  World,
} from '../../src/engine/types';
import { doorTime, rushCandidates, walkArrivals } from './events';

const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];

function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`下标 ${index} 越界`);
  return item;
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}

/**
 * 一个动作里玩家看到门位的时刻（门位观察）：步行途中每到一个门位（含起点和终点）在到达的那一分钟看一次（加送毛巾停下的
 * 门位以后往后挪），动作结束时在所在门位再看一次。打电话、等待和回应不走路，只有结束时的那一次。只返回 place 这个门位上的时刻。
 */
function sightings(entry: LogEntry, place: Place, world: World): Minute[] {
  const visits = walkArrivals(entry, world.params);
  visits.push({ place: entry.to, minute: entry.end });
  return visits.filter((visit) => samePlace(visit.place, place)).map((visit) => visit.minute);
}

/** 这通电话标记了 room 为已退。 */
function flagged(entry: LogEntry, room: RoomId): boolean {
  return entry.outcome.type === 'called' && entry.outcome.newlyDeparted.includes(room);
}

/** 这一步里前台催的是 room（催的时候顺带标成已退）。 */
function rushRecord(entry: LogEntry, room: RoomId): Extract<EventRecord, { type: 'rushRequest' }> | undefined {
  return entry.events.find(
    (record): record is Extract<EventRecord, { type: 'rushRequest' }> => record.type === 'rushRequest' && record.room === room,
  );
}

/** 这通电话让玩家得知 room 已摘牌。 */
function liftedByCall(entry: LogEntry, room: RoomId): boolean {
  return entry.outcome.type === 'called' && entry.outcome.newlyLifted.includes(room);
}

/** 这一步在门口敲过门（敲门被拒、进门、听到淋浴声都算）。加送毛巾以后来不及敲门、布草不够，在门口回头的没敲。 */
function knocked(entry: LogEntry): boolean {
  const { outcome } = entry;
  return outcome.type !== 'turnedBack' || outcome.reason === 'showerNoise';
}

/** 构造第二个世界，规则见文件开头。 */
export function hideDifferently(world: World, state: State, noise: readonly number[]): World {
  const { log } = state;
  const prefixEnd = state.minute;
  const { beforeStart, hardStop } = world.params.shift;
  const { comeBackRounding } = world.params;
  let cursor = 0;
  const next = (): number => noise[cursor++ % noise.length] ?? 0;
  /** lo 到 hi 之间（两端都含）的一个整数。 */
  const between = (lo: Minute, hi: Minute): Minute => lo + (next() % (hi - lo + 1));
  /** 不晚于 hi 的一个整数：开工前，或者 hi 往前不超过 120 分钟。 */
  const notAfter = (hi: Minute): Minute => (next() % 3 === 0 ? beforeStart : hi - (next() % 121));

  /**
   * 已标记退房房的退房时刻：（标记它之前最后一通电话的挂断时刻, 上界]。上界是标记它的那通电话的挂断时刻；
   * 前台催的是它的，还不晚于催的时刻（文件开头"只知道范围的值"第一条）。
   */
  const departedAt = (room: RoomTruth): Minute => {
    const index = log.findIndex((entry) => flagged(entry, room.id) || rushRecord(entry, room.id) !== undefined);
    const marking = at(log, index);
    const rush = log.map((entry) => rushRecord(entry, room.id)).find((record) => record !== undefined);
    const upper = Math.min(
      flagged(marking, room.id) ? marking.end : Number.POSITIVE_INFINITY,
      rush === undefined ? Number.POSITIVE_INFINITY : rush.at,
    );
    const calls = log.slice(0, index).filter((entry) => entry.outcome.type === 'called');
    return calls.length === 0 ? notAfter(upper) : between(at(calls, calls.length - 1).end + 1, upper);
  };

  /**
   * 敲过门的续住房和请勿打扰房，客人的出门时刻：按被拒和敲门这一关过了推出的范围。一次门都没敲过（没去过，或者
   * 去了都在门口回头）就是 null，按完全没揭晓的值改。
   */
  const leavesAt = (services: readonly LogEntry[]): Minute | null => {
    let lower: Minute | null = null;
    let upper = Number.POSITIVE_INFINITY;
    for (const entry of services.filter(knocked)) {
      const arrival = doorTime(entry);
      if (entry.outcome.type === 'knockRefused') {
        // 被拒：出门晚于到达时刻，并且晚于 c - comeBackRounding、不晚于 c。
        const comeBackAt = entry.outcome.comeBackAt;
        lower = Math.max(lower ?? arrival, arrival, comeBackAt - comeBackRounding);
        upper = Math.min(upper, comeBackAt);
      } else {
        // 敲门这一关过了（进了门，或者听到淋浴声）：出门不晚于到达时刻。
        upper = Math.min(upper, arrival);
      }
    }
    if (!Number.isFinite(upper)) return null;
    return lower === null ? notAfter(upper) : between(lower + 1, upper);
  };

  /**
   * 已知摘牌的请勿打扰房的摘牌时刻：晚于得知之前看到它门位的每一刻和每通电话的挂断时刻；
   * 不晚于电话得知时的挂断时刻，或者路过、停留得知的那个动作里最后一次看到它门位的时刻。
   */
  const liftsAt = (room: RoomTruth): Minute => {
    const index = log.findIndex((entry) => liftedByCall(entry, room.id) || entry.noticedLifted.includes(room.id));
    const learned = at(log, index);
    const latest = liftedByCall(learned, room.id) ? learned.end : Math.max(...sightings(learned, room.place, world));
    const earlier = log
      .slice(0, index)
      .flatMap((entry) => [...sightings(entry, room.place, world), ...(entry.outcome.type === 'called' ? [entry.end] : [])]);
    return earlier.length === 0 ? notAfter(latest) : between(Math.max(...earlier) + 1, latest);
  };

  const rooms = world.rooms.map((room, index): RoomTruth => {
    const known = at(state.rooms, index);
    let changed: RoomTruth = room;
    if (!known.messRevealed) {
      const mess = MESS_LEVELS[next() % MESS_LEVELS.length] ?? 'normal';
      const descriptionId = next() % 2 === 0 ? null : `description-${next() % 10}`;
      changed = { ...changed, mess, descriptionId };
    }

    if (room.kind === 'departure') {
      if (room.lateCheckout) return changed;
      const availableFrom = known.flaggedDeparted ? departedAt(room) : prefixEnd + 1 + (next() % 120);
      return { ...changed, availableFrom };
    }

    // 续住房和请勿打扰房。
    const services = log.filter((entry) => entry.action.type === 'service' && entry.action.room === room.id);
    const leaves = leavesAt(services);
    const availableFrom = leaves ?? (next() % 3 === 0 ? beforeStart : next() % hardStop);
    changed = { ...changed, availableFrom };
    if (room.kind === 'dnd') {
      let dndLiftsAt: Minute | null;
      if (known.dndLiftKnown) dndLiftsAt = liftsAt(room);
      else dndLiftsAt = next() % 2 === 0 ? null : prefixEnd + 1 + (next() % 120);
      changed = { ...changed, dndLiftsAt };
    }
    return changed;
  });

  return { ...world, seed: `${world.seed}:hidden`, rooms, events: otherEvents(world, state, rooms, next) };
}

/**
 * 第二个世界的事件表（文件开头"事件"一段）：发生过的原样留着，没发生的按条件重新撒。rooms 是第二个世界的房间，
 * next 接着 hideDifferently 的那串数往下取。
 */
function otherEvents(world: World, state: State, rooms: readonly RoomTruth[], next: () => number): ScheduledEvent[] {
  const { params } = world;
  const { hardStop } = params.shift;
  const prefixEnd = state.minute;
  const fired = new Set<EventKey>(state.fired);
  const between = (lo: Minute, hi: Minute): Minute => lo + (next() % (hi - lo + 1));
  const events: ScheduledEvent[] = [];
  /** 原样留着原来的这个事件（原来没有就什么也不加）。 */
  const keep = (key: EventKey): void => {
    const original = world.events.find((event) => eventKeyOf(event) === key);
    if (original !== undefined) events.push(original);
  };

  rooms.forEach((room, index) => {
    const known = at(state.rooms, index);
    if (room.kind !== 'departure') {
      const shower: EventKey = `showerNoise:${room.id}`;
      if (fired.has(shower)) keep(shower);
      else if (!known.messRevealed && next() % 2 === 0) events.push({ type: 'showerNoise', room: room.id });

      const returns: EventKey = `guestReturns:${room.id}`;
      const total = cleanMinutes(room.kind, room.mess, params);
      if (fired.has(returns)) keep(returns);
      else if (known.doneAt === null && known.workDone + 1 <= total - 1 && next() % 2 === 0) {
        events.push({
          type: 'guestReturns',
          room: room.id,
          afterWork: between(known.workDone + 1, total - 1),
          outcome: next() % 2 === 0 ? 'continue' : 'comeBackLater',
        });
      }
    }

    const maintenance: EventKey = `maintenance:${room.id}`;
    if (fired.has(maintenance) || known.doneAt !== null) keep(maintenance);
    else if (next() % 3 === 0) events.push({ type: 'maintenance', room: room.id });

    if (room.kind === 'departure') {
      const lost: EventKey = `lostProperty:${room.id}`;
      if (fired.has(lost) || known.doneAt !== null) keep(lost);
      else if (next() % 2 === 0) events.push({ type: 'lostProperty', room: room.id, valuable: next() % 2 === 0 });
    }
  });

  // 前台催房。
  if (fired.has('rushRequest')) keep('rushRequest');
  else {
    const choice = next() % 3;
    if (choice === 1 && prefixEnd + 1 <= hardStop - 1) {
      // 催的时刻在前缀以后：催到那时能被催的任何一间。
      const later = between(prefixEnd + 1, hardStop - 1);
      const candidates = rushCandidates(rooms, later);
      const room = candidates[next() % Math.max(1, candidates.length)];
      if (room !== undefined) events.push({ type: 'rushRequest', room: room.id, at: later });
    } else if (choice === 2) {
      // 催的时刻在前缀里：催的是到那时已经做完的一间（不是贵宾房的退房房），到点时就不催。
      const done = rooms.flatMap((room, index) => {
        const { doneAt } = at(state.rooms, index);
        if (room.kind !== 'departure' || room.vipDeadline !== null) return [];
        return doneAt !== null && doneAt <= Math.min(prefixEnd, hardStop - 1) ? [{ room, doneAt }] : [];
      });
      const picked = done[next() % Math.max(1, done.length)];
      if (picked !== undefined) {
        const earlier = between(picked.doneAt, Math.min(prefixEnd, hardStop - 1));
        if (rushCandidates([picked.room], earlier).length > 0) events.push({ type: 'rushRequest', room: picked.room.id, at: earlier });
      }
    }
  }

  // 加送毛巾：晚于前缀里步行途中最后一次到达有房间的门位（早于 17:00 的到达）。
  if (fired.has('extraTowels')) keep('extraTowels');
  else if (next() % 2 === 0) {
    const arrivals = state.log.flatMap((entry) =>
      walkArrivals(entry, params)
        .filter((arrival) => arrival.place.door !== 0 && arrival.minute < hardStop)
        .map((arrival) => arrival.minute),
    );
    const latest = arrivals.length === 0 ? -1 : Math.max(...arrivals);
    events.push({ type: 'extraTowels', at: between(latest + 1, hardStop) });
  }

  // 冒充者：晚于前缀里最晚做完一间房的时刻。
  if (fired.has('impostor')) keep('impostor');
  else if (next() % 2 === 0) {
    const doneTimes = state.rooms.flatMap((room) => (room.doneAt === null ? [] : [room.doneAt]));
    const latest = doneTimes.length === 0 ? -1 : Math.max(...doneTimes);
    if (latest + 1 <= hardStop) events.push({ type: 'impostor', at: between(latest + 1, hardStop) });
  }
  return events;
}
