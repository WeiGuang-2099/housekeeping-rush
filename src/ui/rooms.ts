/**
 * 玩家对每间房知道什么：平面图和任务单共用的状态和已知信息，以及任务单的顺序。
 *
 * 1. 只读 View、params 和 recall 的结果，不读 World、State（班次进行中界面只读 View，docs/DESIGN.md 的技术选型）。
 *    纯函数，不修改传入的对象。这里不产出文字：状态和已知信息都是编号加数据，组件按编号从语言包取文案（format.ts）。
 *
 * 2. 状态（RoomStatus），按顺序取第一条成立的：
 *    - done：做完了。
 *    - locked：还不能进，要等新消息：退房房主管还没报已退，或者请勿打扰房还不知道摘牌。
 *    - later：客人说过回来时间，现在还没到。规则按到达门口的时刻算，可以提前出发（docs/DESIGN.md 的动作一览）；
 *      这里只说此刻还进不了门，现在出发几点到、赶不赶得上，是动作预览那一项的事。
 *    - open：看起来能进。续住房的客人在不在，不敲门不知道；布草够不够、来不来得及，也留给动作预览。
 *
 * 3. 已知信息（RoomFact），一间房列成几条，顺序固定：
 *    贵宾时限、催房时限（overdue：做完了的看完成时刻是否晚于时限；没做完的看现在是否已经到了时限，
 *    因为动作至少花 1 分钟，到了时限还没做完就一定赶不上）；延迟退房和客人几点走（checkout.lateCheckout.at）；
 *    做完了的写完成时刻；没做完的按房型写进度：退房房写主管报没报已退；请勿打扰房还不知道摘牌的写最近一次确认仍挂牌的
 *    时刻（recall 的 confirmedAt，没确认过是 null），确认的时刻已经推得出今天不会摘牌的（第 8 条）换成另一条，
 *    已知摘牌的写已摘牌，再和续住房一样写回来时间，没有回来时间、也没开过门的写还没敲过门；
 *    开过门的写脏乱档位和这间房总共要打扫的分钟数（cleanMinutes），做到一半被 17:00 截断的再写已做的分钟数。
 *
 * 4. 任务单的顺序（docs/DESIGN.md："有时限的排在前面"）分四组，组内按 view.rooms 的顺序：
 *    有时限（贵宾或催房）、还没做完的，按最早的时限排；其余还没做完的；还不知道摘牌的请勿打扰房（它们不挡收工，
 *    任务单上淡显）；做完了的。
 *
 * 5. 平面图房间方块第二行的说明（RoomTag），按顺序取第一条成立的：此刻是 later 的写回来时间；有贵宾时限的写贵宾时限；
 *    有催房时限的写催房时限；都没有就写线索。
 *
 * 6. 刚开过门的房间（justOpened）：最后一条日志是开门的打扫（做完，或者做到 17:00 被截断）时，就是那间房；
 *    没有日志、敲门被拒、别的动作都没有。动作栏没选动作时写"开门看到"的描述用它，不另外记状态，全由 View 推出：
 *    做了下一个动作就没有了。
 * 7. 同样只看最后一条日志的还有这几个：刚敲门被拒（justRefused），是那间房和客人说的回来时间；刚打完电话（justCalled），
 *    是主管这次新报的已退房间和已摘牌的请勿打扰房（电话只报新的变化）；刚补完货（justRestocked），是补完的时刻（那条日志的
 *    end）和车里现在的份数（view.cart）；刚休息完（justRested），是休息完的时刻（end）。另有在门口看到的摘牌（justNoticed）：
 *    这一步路过或停留在门位时新看到摘了牌的请勿打扰房（日志的 noticedLifted，电话报的不在里面），哪种动作都可能有，
 *    常常是空的。刚打扫完一间贵宾房、做完的时刻不晚于贵宾时限（justVipInTime），是房号、时限和早了几分钟（score 的口径：
 *    doneAt 不晚于时限就不罚）；刚打扫完最后一间能做的房间（justDoneAll）：剩下没做完的都是还不知道摘牌的请勿打扰房
 *    （或者一间都不剩），是房间总数和剩下的那几间，按 splitHung 分成说不准的和今天不会摘牌了的（第 8 条），和收工预览
 *    一个分法。动作栏没选动作时写上一个动作的结果用它们。
 *    上一个动作的结果有哪几句、按什么先后（resultKinds）也在这里定：动作本身的结果至多一句（按日志的结果：开门的打扫是
 *    开门看到，敲门被拒、电话、补货、休息各一句，等待和收工还车没有），再是贵宾、做完最后一间、在门口看到的摘牌。
 *    动作栏照它写字（format.ts 的 resultLines，开门的房间没有描述时不写开门看到），动效照它排每一句出现的时刻
 *    （motion.ts），两处是同一份名单。
 * 8. 今天不会摘牌了（hungForGood）：摘牌只在 params.dnd 的 [liftFrom, liftTo) 里的某一分钟发生（generate.ts），
 *    这是任务单上写明的公开规则；确认仍挂牌的时刻 c 说明摘牌时刻晚于 c（rules.ts 按"摘牌时刻不晚于这一刻"揭晓）。
 *    c 不早于 liftTo - 1 时，时段里已经没有还能摘牌的分钟，这间房今天不会摘牌了：不算没做完，打电话、路过也问不出新消息。
 *    没确认过（null）、或者确认得更早的，还可能在 c 之后摘牌，照旧是还不知道摘牌。只用 recall 的结果和公开的参数，
 *    不比 View 多知道什么。
 */

import {
  cleanMinutes,
  type Clue,
  type HungDnd,
  type MessLevel,
  type Minute,
  type Params,
  type Recall,
  type RoomId,
  type RoomView,
  type View,
} from '../engine';

/** 一间房此刻的状态，含义见文件开头第 2 条。 */
export type RoomStatus = 'done' | 'locked' | 'later' | 'open';

/** 一条已知信息，含义和顺序见文件开头第 3 条。时刻是开工后第几分钟。 */
export type RoomFact =
  | { readonly code: 'vip'; readonly deadline: Minute; readonly overdue: boolean }
  | { readonly code: 'rush'; readonly deadline: Minute; readonly overdue: boolean }
  | { readonly code: 'lateCheckout'; readonly at: Minute }
  | { readonly code: 'departed' }
  | { readonly code: 'notDeparted' }
  | { readonly code: 'comeBack'; readonly at: Minute }
  | { readonly code: 'notKnocked' }
  | { readonly code: 'stillHung'; readonly confirmedAt: Minute | null }
  | { readonly code: 'hungForGood'; readonly confirmedAt: Minute }
  | { readonly code: 'lifted' }
  | { readonly code: 'mess'; readonly level: MessLevel; readonly minutes: Minute }
  | { readonly code: 'workDone'; readonly minutes: Minute; readonly total: Minute }
  | { readonly code: 'done'; readonly at: Minute };

/** 平面图房间方块第二行的说明，见文件开头第 5 条。 */
export type RoomTag =
  | { readonly code: 'later'; readonly at: Minute }
  | { readonly code: 'vip'; readonly deadline: Minute }
  | { readonly code: 'rush'; readonly deadline: Minute }
  | { readonly code: 'clue'; readonly clue: Clue };

/** 一间房：View 里的样子，加上推出来的状态和已知信息。 */
export interface RoomInfo {
  readonly room: RoomView;
  readonly status: RoomStatus;
  readonly facts: readonly RoomFact[];
}

/** 任务单上的分组，顺序见文件开头第 4 条。 */
export type TaskGroup = 'deadline' | 'todo' | 'hung' | 'done';

const GROUP_ORDER: readonly TaskGroup[] = ['deadline', 'todo', 'hung', 'done'];

/** now 这一刻这间房的状态。 */
export function roomStatus(room: RoomView, now: Minute): RoomStatus {
  if (room.doneAt !== null) return 'done';
  if (room.kind === 'departure' && !room.flaggedDeparted) return 'locked';
  if (room.kind === 'dnd' && !room.dndLifted) return 'locked';
  if (room.knownAvailableFrom !== null && room.knownAvailableFrom > now) return 'later';
  return 'open';
}

/** 时限 deadline 是否已经赶不上：做完了的看完成时刻，没做完的看现在是否已经到了时限。 */
export function isOverdue(room: RoomView, deadline: Minute, now: Minute): boolean {
  return room.doneAt !== null ? room.doneAt > deadline : now >= deadline;
}

/**
 * 一间房的已知信息，按文件开头第 3 条的顺序。memory 是同一个 View 的 recall 结果：还不知道摘牌的请勿打扰房
 * 要在 memory.stillHung 里，不在就抛错（recall 和 View 对不上）。
 */
export function roomFacts(room: RoomView, now: Minute, params: Params, memory: Recall): RoomFact[] {
  const facts: RoomFact[] = [];
  if (room.vipDeadline !== null) {
    facts.push({ code: 'vip', deadline: room.vipDeadline, overdue: isOverdue(room, room.vipDeadline, now) });
  }
  if (room.rushDeadline !== null) {
    facts.push({ code: 'rush', deadline: room.rushDeadline, overdue: isOverdue(room, room.rushDeadline, now) });
  }
  if (room.lateCheckout) facts.push({ code: 'lateCheckout', at: params.checkout.lateCheckout.at });
  if (room.doneAt !== null) facts.push({ code: 'done', at: room.doneAt });
  else facts.push(...progressFacts(room, params, memory));
  if (room.mess !== null) {
    const total = cleanMinutes(room.kind, room.mess, params);
    facts.push({ code: 'mess', level: room.mess, minutes: total });
    if (room.doneAt === null && room.workDone > 0) facts.push({ code: 'workDone', minutes: room.workDone, total });
  }
  return facts;
}

/** 没做完的房间的进度，见文件开头第 3 条。 */
function progressFacts(room: RoomView, params: Params, memory: Recall): RoomFact[] {
  if (room.kind === 'departure') return [room.flaggedDeparted ? { code: 'departed' } : { code: 'notDeparted' }];
  const facts: RoomFact[] = [];
  if (room.kind === 'dnd') {
    if (!room.dndLifted) {
      const { confirmedAt } = hungOf(memory, room.id);
      return [
        confirmedAt !== null && hungForGood(confirmedAt, params)
          ? { code: 'hungForGood', confirmedAt }
          : { code: 'stillHung', confirmedAt },
      ];
    }
    facts.push({ code: 'lifted' });
  }
  if (room.knownAvailableFrom !== null) facts.push({ code: 'comeBack', at: room.knownAvailableFrom });
  else if (room.mess === null) facts.push({ code: 'notKnocked' });
  return facts;
}

function hungOf(memory: Recall, room: RoomId): HungDnd {
  const found = memory.stillHung.find((hung) => hung.room === room);
  if (found === undefined) throw new Error(`rooms: recall 里没有还不知道摘牌的请勿打扰房 ${room}，recall 和 View 对不上`);
  return found;
}

/**
 * 还挂着牌的请勿打扰房在 confirmedAt 这一刻确认仍挂牌以后，今天还会不会摘牌（见文件开头第 8 条）：
 * confirmedAt 不早于摘牌时段的最后一分钟（params.dnd.liftTo - 1）就不会了。没确认过的不要传进来，它还说不准。
 */
export function hungForGood(confirmedAt: Minute, params: Params): boolean {
  return confirmedAt >= params.dnd.liftTo - 1;
}

/** 还不知道摘牌的请勿打扰房，按今天还会不会摘牌分成两份。 */
export interface HungSplit {
  /** 还说不准会不会摘牌的。 */
  readonly unsure: readonly RoomId[];
  /** 今天不会摘牌了的。 */
  readonly forGood: readonly RoomId[];
}

/** 把 recall 的 stillHung 按 hungForGood 分成两份（见文件开头第 8 条），各按 stillHung 原来的顺序（view.rooms 的顺序）。 */
export function splitHung(memory: Recall, params: Params): HungSplit {
  const settled = (dnd: HungDnd): boolean => dnd.confirmedAt !== null && hungForGood(dnd.confirmedAt, params);
  return {
    unsure: memory.stillHung.filter((dnd) => !settled(dnd)).map((dnd) => dnd.room),
    forGood: memory.stillHung.filter(settled).map((dnd) => dnd.room),
  };
}

/** View 里每间房的状态和已知信息，按 view.rooms 的顺序。memory 是 recall(view, params) 的结果。 */
export function roomInfos(view: View, params: Params, memory: Recall): RoomInfo[] {
  return view.rooms.map(
    (room): RoomInfo => ({
      room,
      status: roomStatus(room, view.minute),
      facts: roomFacts(room, view.minute, params, memory),
    }),
  );
}

/** 这间房在任务单上的分组。 */
export function taskGroup(room: RoomView): TaskGroup {
  if (room.doneAt !== null) return 'done';
  if (room.vipDeadline !== null || room.rushDeadline !== null) return 'deadline';
  if (room.kind === 'dnd' && !room.dndLifted) return 'hung';
  return 'todo';
}

/** 任务单的顺序（见文件开头第 4 条）。返回新数组，不修改传入的数组。 */
export function taskSheetOrder(infos: readonly RoomInfo[]): RoomInfo[] {
  // Array.prototype.sort 是稳定的：比较结果为 0 的保持 view.rooms 的顺序。
  return [...infos].sort((a, b) => {
    const groupA = taskGroup(a.room);
    const groupB = taskGroup(b.room);
    if (groupA !== groupB) return GROUP_ORDER.indexOf(groupA) - GROUP_ORDER.indexOf(groupB);
    // 只有"有时限、还没做完"那一组按时限排；做完了的贵宾房和别的做完了的房间一样按 view.rooms 的顺序。
    return groupA === 'deadline' ? earliestDeadline(a.room) - earliestDeadline(b.room) : 0;
  });
}

/** 最早的时限。只对"有时限、还没做完"那一组调用，那一组的房间至少有一个时限。 */
function earliestDeadline(room: RoomView): Minute {
  return Math.min(...[room.vipDeadline, room.rushDeadline].filter((deadline): deadline is Minute => deadline !== null));
}

/**
 * 刚开过门的房间（见文件开头第 6 条）：最后一条日志的结果是 cleaned 或 interrupted 时，那间房在 View 里的 RoomView；
 * 没有日志、敲门被拒、别的动作，都是 null。
 */
export function justOpened(view: View): RoomView | null {
  const entry = view.log[view.log.length - 1];
  if (entry === undefined) return null;
  const { outcome } = entry;
  if (outcome.type !== 'cleaned' && outcome.type !== 'interrupted') return null;
  return view.rooms.find((room) => room.id === outcome.room) ?? null;
}

/** 刚敲门被拒（见文件开头第 7 条）。 */
export interface RefusedKnock {
  readonly room: RoomId;
  /** 客人说的回来时间。 */
  readonly comeBackAt: Minute;
}

/** 最后一条日志是敲门被拒时，那间房和客人说的回来时间；没有日志、别的动作都是 null。 */
export function justRefused(view: View): RefusedKnock | null {
  const outcome = view.log[view.log.length - 1]?.outcome;
  return outcome?.type === 'knockRefused' ? { room: outcome.room, comeBackAt: outcome.comeBackAt } : null;
}

/** 刚打完电话（见文件开头第 7 条）：主管这次新报的房间，各按 view.rooms 的顺序，都可能是空的。 */
export interface CallNews {
  readonly departed: readonly RoomId[];
  readonly lifted: readonly RoomId[];
}

/** 最后一条日志是打给主管时，这次新报的已退房间和已摘牌的请勿打扰房；没有日志、别的动作都是 null。 */
export function justCalled(view: View): CallNews | null {
  const outcome = view.log[view.log.length - 1]?.outcome;
  return outcome?.type === 'called' ? { departed: outcome.newlyDeparted, lifted: outcome.newlyLifted } : null;
}

/** 刚补完货（见文件开头第 7 条）。 */
export interface Restocked {
  /** 补完的时刻：最后一条日志的 end。 */
  readonly at: Minute;
  /** 车里现在的份数（view.cart），补满了。 */
  readonly cart: number;
}

/** 最后一条日志是补货时，补完的时刻和车里现在的份数；没有日志、别的动作都是 null。 */
export function justRestocked(view: View): Restocked | null {
  const entry = view.log[view.log.length - 1];
  return entry?.outcome.type === 'restocked' ? { at: entry.end, cart: view.cart } : null;
}

/** 最后一条日志是休息时，休息完的时刻（那条日志的 end）；没有日志、别的动作都是 null。 */
export function justRested(view: View): Minute | null {
  const entry = view.log[view.log.length - 1];
  return entry?.outcome.type === 'breakTaken' ? entry.end : null;
}

/**
 * 最后一条日志里在门口看到摘了牌的请勿打扰房（见文件开头第 7 条）：日志的 noticedLifted，按 view.rooms 的顺序，
 * 就是 View 里这一步从还不知道摘牌变成已摘牌、又不是电话报的那几间。哪种动作都可能有；没有日志、这一步没看到的是空的。
 */
export function justNoticed(view: View): readonly RoomId[] {
  return view.log[view.log.length - 1]?.noticedLifted ?? [];
}

/** 刚做完一间贵宾房、赶上了时限（见文件开头第 7 条）。 */
export interface VipInTime {
  readonly room: RoomId;
  readonly deadline: Minute;
  /** 比时限早几分钟做完；正好在时限做完是 0。 */
  readonly early: Minute;
}

/** 最后一条日志是打扫做完一间贵宾房、做完的时刻不晚于贵宾时限时给出；没做完、晚了、不是贵宾房、别的动作都是 null。 */
export function justVipInTime(view: View): VipInTime | null {
  const room = justCleaned(view);
  if (room === null || room.vipDeadline === null || room.doneAt === null) return null;
  if (room.doneAt > room.vipDeadline) return null;
  return { room: room.id, deadline: room.vipDeadline, early: room.vipDeadline - room.doneAt };
}

/**
 * 刚做完最后一间能做的房间（见文件开头第 7 条）：房间总数，和剩下没做的还不知道摘牌的请勿打扰房（recall 的 stillHung）
 * 按 splitHung 分成的两份，说不准是不是已经摘了的（unsure）和今天不会摘牌了的（forGood），都按 view.rooms 的顺序。
 * 两份都空就是一间不剩。
 */
export interface DoneAll extends HungSplit {
  /** 房间总数（view.rooms 的长度）。 */
  readonly total: number;
}

/**
 * 最后一条日志是打扫做完一间房，而且做完以后没做完的房间都是还不知道摘牌的请勿打扰房（或者一间都不剩）时给出；
 * 别的都是 null。已经摘了牌、还没做的请勿打扰房算能做的，有它就不给。memory 是同一个 View 的 recall 结果：
 * 还不知道摘牌的请勿打扰房不会做完（摘了牌才能做），所以它的 stillHung 正好是剩下的那几间。
 */
export function justDoneAll(view: View, params: Params, memory: Recall): DoneAll | null {
  if (justCleaned(view) === null) return null;
  if (view.rooms.some((room) => room.doneAt === null && (room.kind !== 'dnd' || room.dndLifted))) return null;
  return { total: view.rooms.length, ...splitHung(memory, params) };
}

/**
 * 动作栏里上一个动作的结果是哪一句（文件开头第 7 条）：开门看到、敲门被拒、打完电话、补完货、休息完，做完赶上时限的贵宾房，
 * 做完最后一间，在门口看到的摘牌。
 */
export type ResultKind = 'opened' | 'refused' | 'called' | 'restocked' | 'rested' | 'vipInTime' | 'doneAll' | 'noticed';

/**
 * 上一个动作的结果有哪几句，按动作栏里写的先后（文件开头第 7 条）：动作本身的结果至多一句，再是 vipInTime、doneAll、noticed。
 * 开工时（没有日志）是空的。memory 是同一个 View 的 recall 结果。doneAll 和 noticed 不会一起出现（看到的房间摘了牌、
 * 还没做，就还有能做的房间），所以至多三句。
 */
export function resultKinds(view: View, params: Params, memory: Recall): ResultKind[] {
  const kinds: ResultKind[] = [];
  const outcome = outcomeKind(view);
  if (outcome !== null) kinds.push(outcome);
  if (justVipInTime(view) !== null) kinds.push('vipInTime');
  if (justDoneAll(view, params, memory) !== null) kinds.push('doneAll');
  if (justNoticed(view).length > 0) kinds.push('noticed');
  return kinds;
}

/**
 * 动作本身的结果是哪一句：按最后一条日志的结果；等待、收工还车、回应事件和开工时（没有日志）没有，为 null。
 * 列全结果的种类，引擎加了一种就过不了类型检查，提醒想好它写不写一句。
 */
function outcomeKind(view: View): ResultKind | null {
  const type = view.log[view.log.length - 1]?.outcome.type;
  switch (type) {
    case 'cleaned':
    case 'interrupted':
      return 'opened';
    case 'knockRefused':
      return 'refused';
    case 'called':
      return 'called';
    case 'restocked':
      return 'restocked';
    case 'breakTaken':
      return 'rested';
    case 'waited':
    case 'responded':
    case 'finished':
    case undefined:
      return null;
    // 到了门口没进去（淋浴声，加送毛巾以后来不及敲门或者布草不够）：事件进界面时再写一句（docs/TASKS.md 阶段 2），
    // 实际的班次现在没有事件。
    case 'turnedBack':
      return null;
  }
}

/** 最后一条日志是打扫做完（不是做到 17:00 停下）时，那一间房；别的都是 null。 */
function justCleaned(view: View): RoomView | null {
  const outcome = view.log[view.log.length - 1]?.outcome;
  if (outcome?.type !== 'cleaned') return null;
  return view.rooms.find((room) => room.id === outcome.room) ?? null;
}

/** 平面图房间方块第二行的说明，见文件开头第 5 条。 */
export function roomTag(info: RoomInfo): RoomTag {
  const { room } = info;
  if (info.status === 'later' && room.knownAvailableFrom !== null) return { code: 'later', at: room.knownAvailableFrom };
  if (room.vipDeadline !== null) return { code: 'vip', deadline: room.vipDeadline };
  if (room.rushDeadline !== null) return { code: 'rush', deadline: room.rushDeadline };
  return { code: 'clue', clue: room.clue };
}
