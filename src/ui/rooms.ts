/**
 * 玩家对每间房知道什么：平面图和任务单共用的状态和已知信息，以及任务单的顺序。
 *
 * 1. 只读 View、params 和 recall 的结果，不读 World、State（班次进行中界面只读 View，docs/DESIGN.md 的技术选型）。
 *    纯函数，不修改传入的对象。这里不产出文字：状态和已知信息都是编号加数据，组件按编号从语言包取文案（format.ts）。
 *
 * 2. 状态（RoomStatus），按顺序取第一条成立的：
 *    - done：做完了。
 *    - locked：还不能进，要等新消息：退房房主管还没报已退，或者请勿打扰房还不知道摘牌。
 *    - later：有回来时间（敲门被拒、听到淋浴声、客人回来请你稍后再来），现在还没到。规则按到达门口的时刻算，可以提前出发
 *      （docs/DESIGN.md 的动作一览）；这里只说此刻还进不了门，现在出发几点到、赶不赶得上，是动作预览那一项的事。
 *    - open：看起来能进。续住房的客人在不在，不敲门不知道；布草够不够、来不来得及，也留给动作预览。
 *
 * 3. 已知信息（RoomFact），一间房列成几条，顺序固定：
 *    贵宾时限、催房时限（overdue：做完了的看完成时刻是否晚于时限；没做完的看现在是否已经到了时限，
 *    因为动作至少花 1 分钟，到了时限还没做完就一定赶不上）；延迟退房和客人几点走（checkout.lateCheckout.at）；
 *    做完了的写完成时刻，再写做完时的事件（第 9 条：报修了，失物登记了或者没管）；没做完的按房型写进度：退房房写主管报没报
 *    已退；请勿打扰房还不知道摘牌的写最近一次确认仍挂牌的时刻（recall 的 confirmedAt，没确认过是 null），确认的时刻已经
 *    推得出今天不会摘牌的（第 8 条）换成另一条，已知摘牌的写已摘牌，再和续住房一样写回来时间和它的原因（第 9 条），
 *    没有回来时间、也没开过门的写还没敲过门；开过门的写脏乱档位和这间房总共要打扫的分钟数（cleanMinutes），做到一半停下的
 *    （被 17:00 截断，或者客人回来请你稍后再来）再写已做的分钟数。
 *
 * 4. 任务单的顺序（docs/DESIGN.md："有时限的排在前面"）分四组，组内按 view.rooms 的顺序：
 *    有时限（贵宾或催房）、还没做完的，按最早的时限排；其余还没做完的；还不知道摘牌的请勿打扰房（它们不挡收工，
 *    任务单上淡显）；做完了的。
 *
 * 5. 平面图房间方块第二行的说明（RoomTag），按顺序取第一条成立的：此刻是 later 的写回来时间；有贵宾时限的写贵宾时限；
 *    有催房时限的写催房时限；都没有就写线索。
 *
 * 6. 刚开过门的房间（justOpened）：最后一条日志是开门的打扫（做完，或者做到一半停下），并且是这间房第一次开门（以前的日志里
 *    没有开过它）时，就是那间房；回来接着做以前开过门的房间不算（开门看到只在第一次开门的那一步写）。没有日志、敲门被拒、
 *    到了门口没进去、别的动作都没有。动作栏没选动作时写"开门看到"的描述用它，不另外记状态，全由 View 推出：
 *    做了下一个动作就没有了。
 * 7. 同样只看最后一条日志的还有这几个：刚敲门被拒（justRefused），是那间房和客人说的回来时间；刚打完电话（justCalled），
 *    是主管这次新报的已退房间和已摘牌的请勿打扰房（电话只报新的变化）；刚补完货（justRestocked），是补完的时刻（那条日志的
 *    end）和车里现在的份数（view.cart）；刚休息完（justRested），是休息完的时刻（end）。另有在门口看到的摘牌（justNoticed）：
 *    这一步路过或停留在门位时新看到摘了牌的请勿打扰房（日志的 noticedLifted，电话报的不在里面），哪种动作都可能有，
 *    常常是空的。刚打扫完一间贵宾房、做完的时刻不晚于贵宾时限（justVipInTime），是房号、时限和早了几分钟（score 的口径：
 *    doneAt 不晚于时限就不罚）；刚打扫完最后一间能做的房间（justDoneAll）：剩下没做完的都是还不知道摘牌的请勿打扰房
 *    （或者一间都不剩），是房间总数和剩下的那几间，按 splitHung 分成说不准的和今天不会摘牌了的（第 8 条），和收工预览
 *    一个分法。事件那几样（第 9 条）：刚回来接着做（justResumed）、到门口听到淋浴声（justShower）、打扫到一半客人回来请你
 *    稍后再来（justGuestBack）、到了门口没进去（justTurnedBack）、刚回应完（justResponded），和这一步里的事件记录
 *    （justEvent）。动作栏没选动作时写上一个动作的结果用它们。
 * 8. 今天不会摘牌了（hungForGood）：摘牌只在 params.dnd 的 [liftFrom, liftTo) 里的某一分钟发生（generate.ts），
 *    这是任务单上写明的公开规则；确认仍挂牌的时刻 c 说明摘牌时刻晚于 c（rules.ts 按"摘牌时刻不晚于这一刻"揭晓）。
 *    c 不早于 liftTo - 1 时，时段里已经没有还能摘牌的分钟，这间房今天不会摘牌了：不算没做完，打电话、路过也问不出新消息。
 *    没确认过（null）、或者确认得更早的，还可能在 c 之后摘牌，照旧是还不知道摘牌。只用 recall 的结果和公开的参数，
 *    不比 View 多知道什么。
 * 9. 事件（docs/DESIGN.md 的"事件"）只从日志推：日志里只记已经发生的事件（types.ts 的 EventRecord）和回应，所以不比 View
 *    多知道什么。
 *    - 回来时间的原因（comeBackCause）：给这间房写下回来时间的是最近的哪一次：敲门被拒（客人说的）、到门口听到淋浴声，
 *      还是打扫到一半客人回来说请稍后再来。View 里三样是同一个 knownAvailableFrom，任务单和时间轴按原因换说法。
 *      日志里找不到（只有手工拼的 View 会这样）时当敲门被拒。
 *    - 做完时的事件：这间房报过修（日志里有它的维修记录）；它的失物回应过（回应的那条日志），按做法写登记了还是没管。
 *    - 回应的是什么（responseOf、justResponded）：回应的日志只记事件的标识和选项的编号。弹出时的记录（失物在哪间、贵不贵重；
 *      有人请你开门时在哪间）在弹出的那条日志里，照它用引擎的 eventPrompt 还原出当时的选项（和引擎弹出的是同一份），
 *      再按事件的种类和选项的标记（违规、判负）分出做法（ResponseRole），不看编号怎么写。
 * 10. 上一个动作的结果有哪几句、按什么先后（resultKinds）也在这里定，每一句的种类都不同（动作栏按种类给每一句排位置，
 *    动效按种类找到那一句）：
 *    - 这一步自己的那一句（ownKinds，按日志的结果）：开门的打扫，第一次开门是开门看到，回来接着做的是接着做（做完了，或者
 *      做到 17:00 还没做完）；客人回来请你稍后再来，在开门看到后面再接一句；敲门被拒、听到淋浴声、布草不够没进门、来不及
 *      敲门、电话、补货、休息各一句；回应是登记完失物、没管失物（违规）、请对方用自己的房卡开门，帮人开门判负了，班次结束，
 *      动作栏不写结果，这里也没有；等待和收工还车没有。
 *    - 这一步里发生的事件，按时刻先后，各一句（eventKinds）：加送毛巾、客人回来说请继续、前台催房、报修。日志条目的 events
 *      就是这个顺序（rules.ts 记进日志前按时刻排好，同一分钟按事件的种类），照它排。淋浴声和客人回来请你稍后再来已经是
 *      这一步自己的那一句；要回应的两种写在动作栏的回应里，不写成结果句。
 *    - 原来就有的：贵宾房赶上时限（vipInTime）、做完最后一间能做的房间（doneAll）、在门口看到的摘牌（noticed）。
 *    动作栏照它写字（format.ts 的 resultLines，开门的房间没有描述时不写开门看到），动效照它排每一句出现的时刻
 *    （motion.ts），两处是同一份名单。
 */

import {
  cleanMinutes,
  eventKeyOf,
  eventPrompt,
  type Clue,
  type EventKey,
  type EventOption,
  type EventRecord,
  type HungDnd,
  type LogEntry,
  type MessLevel,
  type Minute,
  type Outcome,
  type Params,
  type Recall,
  type RoomId,
  type RoomKind,
  type RoomView,
  type View,
} from '../engine';

/** 一间房此刻的状态，含义见文件开头第 2 条。 */
export type RoomStatus = 'done' | 'locked' | 'later' | 'open';

/** 回来时间的原因（文件开头第 9 条）：敲门被拒（客人说的）、到门口听到淋浴声、打扫到一半客人回来说请稍后再来。 */
export type ComeBackCause = 'refused' | 'shower' | 'guestBack';

/** 一条已知信息，含义和顺序见文件开头第 3 条。时刻是开工后第几分钟。 */
export type RoomFact =
  | { readonly code: 'vip'; readonly deadline: Minute; readonly overdue: boolean }
  | { readonly code: 'rush'; readonly deadline: Minute; readonly overdue: boolean }
  | { readonly code: 'lateCheckout'; readonly at: Minute }
  | { readonly code: 'departed' }
  | { readonly code: 'notDeparted' }
  | { readonly code: 'comeBack'; readonly at: Minute; readonly cause: ComeBackCause }
  | { readonly code: 'notKnocked' }
  | { readonly code: 'stillHung'; readonly confirmedAt: Minute | null }
  | { readonly code: 'hungForGood'; readonly confirmedAt: Minute }
  | { readonly code: 'lifted' }
  | { readonly code: 'mess'; readonly level: MessLevel; readonly minutes: Minute }
  | { readonly code: 'workDone'; readonly minutes: Minute; readonly total: Minute }
  | { readonly code: 'done'; readonly at: Minute }
  | { readonly code: 'maintenance' }
  | { readonly code: 'lostRegistered' }
  | { readonly code: 'lostIgnored' };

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
 * 一间房的已知信息，按文件开头第 3 条的顺序。room 是 view.rooms 里的一间；回来时间的原因和做完时的事件从 view 的日志推
 * （第 9 条）。memory 是同一个 View 的 recall 结果：还不知道摘牌的请勿打扰房要在 memory.stillHung 里，不在就抛错
 * （recall 和 View 对不上）。
 */
export function roomFacts(room: RoomView, view: View, params: Params, memory: Recall): RoomFact[] {
  const now = view.minute;
  const facts: RoomFact[] = [];
  if (room.vipDeadline !== null) {
    facts.push({ code: 'vip', deadline: room.vipDeadline, overdue: isOverdue(room, room.vipDeadline, now) });
  }
  if (room.rushDeadline !== null) {
    facts.push({ code: 'rush', deadline: room.rushDeadline, overdue: isOverdue(room, room.rushDeadline, now) });
  }
  if (room.lateCheckout) facts.push({ code: 'lateCheckout', at: params.checkout.lateCheckout.at });
  if (room.doneAt !== null) facts.push({ code: 'done', at: room.doneAt }, ...doneEventFacts(room.id, view, params));
  else facts.push(...progressFacts(room, view, params, memory));
  if (room.mess !== null) {
    const total = cleanMinutes(room.kind, room.mess, params);
    facts.push({ code: 'mess', level: room.mess, minutes: total });
    if (room.doneAt === null && room.workDone > 0) facts.push({ code: 'workDone', minutes: room.workDone, total });
  }
  return facts;
}

/** 没做完的房间的进度，见文件开头第 3 条。 */
function progressFacts(room: RoomView, view: View, params: Params, memory: Recall): RoomFact[] {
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
  if (room.knownAvailableFrom !== null) {
    facts.push({ code: 'comeBack', at: room.knownAvailableFrom, cause: comeBackCause(view, room.id) });
  } else if (room.mess === null) {
    facts.push({ code: 'notKnocked' });
  }
  return facts;
}

/** 做完的房间做完时的事件（文件开头第 9 条）：报修了；失物回应过的，登记了还是没管。 */
function doneEventFacts(room: RoomId, view: View, params: Params): RoomFact[] {
  const facts: RoomFact[] = [];
  const repaired = view.log.some((entry) => entry.events.some((record) => record.type === 'maintenance' && record.room === room));
  if (repaired) facts.push({ code: 'maintenance' });
  const lost = responseOf(view, params, `lostProperty:${room}`);
  if (lost !== null) facts.push(lost.role === 'ignore' ? { code: 'lostIgnored' } : { code: 'lostRegistered' });
  return facts;
}

function hungOf(memory: Recall, room: RoomId): HungDnd {
  const found = memory.stillHung.find((hung) => hung.room === room);
  if (found === undefined) throw new Error(`rooms: recall 里没有还不知道摘牌的请勿打扰房 ${room}，recall 和 View 对不上`);
  return found;
}

/**
 * 这间房的回来时间是怎么来的（文件开头第 9 条）：从最后一条日志往前找，第一条给它写下回来时间的是敲门被拒、听到淋浴声
 * 还是客人回来说请稍后再来。找不到时当敲门被拒。
 */
export function comeBackCause(view: View, room: RoomId): ComeBackCause {
  for (let index = view.log.length - 1; index >= 0; index--) {
    const entry = view.log[index];
    const cause = entry === undefined ? null : causeIn(entry, room);
    if (cause !== null) return cause;
  }
  return 'refused';
}

/** 这一条日志给 room 写下回来时间的原因；没写下的为 null。一步只做一间房，至多一种。 */
function causeIn(entry: LogEntry, room: RoomId): ComeBackCause | null {
  for (const record of entry.events) {
    if (record.type === 'showerNoise' && record.room === room) return 'shower';
    if (record.type === 'guestReturns' && record.room === room && record.outcome === 'comeBackLater') return 'guestBack';
  }
  return entry.outcome.type === 'knockRefused' && entry.outcome.room === room ? 'refused' : null;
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
      facts: roomFacts(room, view, params, memory),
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

/** 最后一条日志；没有日志为 undefined。 */
function lastEntry(view: View): LogEntry | undefined {
  return view.log[view.log.length - 1];
}

/** View 里的这间房；没有为 null。 */
function roomIn(view: View, id: RoomId): RoomView | null {
  return view.rooms.find((room) => room.id === id) ?? null;
}

/** 这一步开门打扫的房间（做完，或者做到一半停下）；没开门的为 null。 */
function openedIn(outcome: Outcome): RoomId | null {
  return outcome.type === 'cleaned' || outcome.type === 'interrupted' ? outcome.room : null;
}

/** 最后一条日志以前，这间房开过门没有。 */
function openedBefore(view: View, room: RoomId): boolean {
  return view.log.slice(0, -1).some((entry) => openedIn(entry.outcome) === room);
}

/**
 * 刚开过门的房间（见文件开头第 6 条）：最后一条日志的结果是 cleaned 或 interrupted、并且是这间房第一次开门时，那间房在
 * View 里的 RoomView；回来接着做的、没有日志、敲门被拒、别的动作，都是 null。
 */
export function justOpened(view: View): RoomView | null {
  const entry = lastEntry(view);
  const room = entry === undefined ? null : openedIn(entry.outcome);
  if (room === null || openedBefore(view, room)) return null;
  return roomIn(view, room);
}

/** 刚回来接着做以前开过门的房间（文件开头第 7 条）。 */
export interface Resumed {
  readonly room: RoomId;
  /** 做完的时刻；做到 17:00 还没做完为 null。 */
  readonly doneAt: Minute | null;
}

/**
 * 最后一条日志是打扫以前开过门的房间时（做完，或者做到 17:00 停下）给出；第一次开门的、没有日志、别的动作都是 null。
 * 客人回来请你稍后再来只会在第一次开门的那一步（打扫到第几分钟回来是掷好的，回来以前一直在做），所以这里没有它。
 */
export function justResumed(view: View): Resumed | null {
  const outcome = lastEntry(view)?.outcome;
  if (outcome === undefined) return null;
  if (outcome.type === 'cleaned') {
    const room = roomIn(view, outcome.room);
    return room === null || !openedBefore(view, room.id) ? null : { room: room.id, doneAt: room.doneAt };
  }
  if (outcome.type === 'interrupted' && outcome.reason === 'hardStop' && openedBefore(view, outcome.room)) {
    return { room: outcome.room, doneAt: null };
  }
  return null;
}

/** 刚敲门被拒（见文件开头第 7 条）。 */
export interface RefusedKnock {
  readonly room: RoomId;
  /** 客人说的回来时间。 */
  readonly comeBackAt: Minute;
}

/** 最后一条日志是敲门被拒时，那间房和客人说的回来时间；没有日志、别的动作都是 null。 */
export function justRefused(view: View): RefusedKnock | null {
  const outcome = lastEntry(view)?.outcome;
  return outcome?.type === 'knockRefused' ? { room: outcome.room, comeBackAt: outcome.comeBackAt } : null;
}

/** 日志里的一种事件记录。 */
export type EventRecordOf<T extends EventRecord['type']> = Extract<EventRecord, { readonly type: T }>;

/** 一条日志里 type 这一种事件的记录（一步里每种至多一个）；没有为 undefined。 */
function recordIn<T extends EventRecord['type']>(entry: LogEntry, type: T): EventRecordOf<T> | undefined {
  return entry.events.find((record): record is EventRecordOf<T> => record.type === type);
}

/** 最后一条日志里 type 这一种事件的记录（文件开头第 7 条）；没有日志、这一步没有这种事件都是 undefined。 */
export function justEvent<T extends EventRecord['type']>(view: View, type: T): EventRecordOf<T> | undefined {
  const entry = lastEntry(view);
  return entry === undefined ? undefined : recordIn(entry, type);
}

/** 最后一条日志是到门口听到淋浴声、没进门时，那条淋浴声的记录（哪间、几点到门口、几点以后再来）；别的都是 null。 */
export function justShower(view: View): EventRecordOf<'showerNoise'> | null {
  const entry = lastEntry(view);
  if (entry === undefined || entry.outcome.type !== 'turnedBack' || entry.outcome.reason !== 'showerNoise') return null;
  return recordIn(entry, 'showerNoise') ?? null;
}

/** 打扫到一半客人回来、请你稍后再来（文件开头第 7 条）。 */
export interface GuestBack {
  readonly room: RoomId;
  /** 客人回来的时刻，也是这一步结束的时刻。 */
  readonly at: Minute;
  /** 这间房已经做了几分钟。 */
  readonly workDone: Minute;
  /** 几点以后能再来。 */
  readonly comeBackAt: Minute;
}

/** 最后一条日志是打扫到一半客人回来、请你稍后再来时给出；别的都是 null。 */
export function justGuestBack(view: View): GuestBack | null {
  const entry = lastEntry(view);
  if (entry === undefined) return null;
  const { outcome } = entry;
  if (outcome.type !== 'interrupted' || outcome.reason !== 'guestReturns') return null;
  const record = recordIn(entry, 'guestReturns');
  if (record?.comeBackAt === undefined || record.comeBackAt === null) return null;
  return { room: outcome.room, at: record.at, workDone: outcome.workDone, comeBackAt: record.comeBackAt };
}

/** 到了门口没进去（文件开头第 7 条）：哪间，为什么（听到淋浴声；加送毛巾以后布草不够；来不及在 17:00 前敲门）。 */
export interface TurnedBack {
  readonly room: RoomId;
  readonly reason: 'showerNoise' | 'linenShort' | 'hardStop';
}

/** 最后一条日志是到了门口没进去时给出；别的都是 null。 */
export function justTurnedBack(view: View): TurnedBack | null {
  const outcome = lastEntry(view)?.outcome;
  return outcome?.type === 'turnedBack' ? { room: outcome.room, reason: outcome.reason } : null;
}

/** 这种房第一次开门要用几份布草（退房房按 params.rooms.departure，续住房和请勿打扰房按 stayover）。 */
export function linenOf(kind: RoomKind, params: Params): number {
  return kind === 'departure' ? params.rooms.departure.linen : params.rooms.stayover.linen;
}

/** 刚打完电话（见文件开头第 7 条）：主管这次新报的房间，各按 view.rooms 的顺序，都可能是空的。 */
export interface CallNews {
  readonly departed: readonly RoomId[];
  readonly lifted: readonly RoomId[];
}

/** 最后一条日志是打给主管时，这次新报的已退房间和已摘牌的请勿打扰房；没有日志、别的动作都是 null。 */
export function justCalled(view: View): CallNews | null {
  const outcome = lastEntry(view)?.outcome;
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
  const entry = lastEntry(view);
  return entry?.outcome.type === 'restocked' ? { at: entry.end, cart: view.cart } : null;
}

/** 最后一条日志是休息时，休息完的时刻（那条日志的 end）；没有日志、别的动作都是 null。 */
export function justRested(view: View): Minute | null {
  const entry = lastEntry(view);
  return entry?.outcome.type === 'breakTaken' ? entry.end : null;
}

/**
 * 最后一条日志里在门口看到摘了牌的请勿打扰房（见文件开头第 7 条）：日志的 noticedLifted，按 view.rooms 的顺序，
 * 就是 View 里这一步从还不知道摘牌变成已摘牌、又不是电话报的那几间。哪种动作都可能有；没有日志、这一步没看到的是空的。
 */
export function justNoticed(view: View): readonly RoomId[] {
  return lastEntry(view)?.noticedLifted ?? [];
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
 * 做完的那一步弹出了要回应的事件时，回应完最后一件的那一步再给一次（answeredAfterCleaning）：做完的那一步要先回应，
 * 收工的样子写不了（format.ts 的 backText），回应完才写得出来（2026-12-20 审查）；那一步不再闪（motion.ts）。
 * 别的都是 null。已经摘了牌、还没做的请勿打扰房算能做的，有它就不给。memory 是同一个 View 的 recall 结果：
 * 还不知道摘牌的请勿打扰房不会做完（摘了牌才能做），所以它的 stillHung 正好是剩下的那几间。
 */
export function justDoneAll(view: View, params: Params, memory: Recall): DoneAll | null {
  if (justCleaned(view) === null && !answeredAfterCleaning(view)) return null;
  if (view.rooms.some((room) => room.doneAt === null && (room.kind !== 'dnd' || room.dndLifted))) return null;
  return { total: view.rooms.length, ...splitHung(memory, params) };
}

/**
 * 最后一条日志是回应，回应完没有要回应的了（班次也没结束），往前数完连着的几次回应，是一步打扫做完：那一步弹出的事件
 * 刚回应完。
 */
function answeredAfterCleaning(view: View): boolean {
  if (view.ended !== null || view.prompts.length > 0) return false;
  let index = view.log.length - 1;
  while (view.log[index]?.outcome.type === 'responded') index -= 1;
  return index < view.log.length - 1 && view.log[index]?.outcome.type === 'cleaned';
}

/**
 * 要回应的事件（View 的 prompts 里的一项）。名字不用引擎的那个类型名：src/ui 里只读 View 的文件不导入它
 * （tests/ui-boundary.test.ts），这里从 View 取同一个类型。
 */
export type PendingPrompt = View['prompts'][number];

/**
 * 回应的做法（文件开头第 9 条）：失物装袋登记（register），贵重的还要打给主管报失物（report），不管它（ignore）；
 * 有人请你开门，请对方用自己的房卡（refuse），帮对方开门（open）。
 */
export type ResponseRole = 'register' | 'report' | 'ignore' | 'refuse' | 'open';

/** 一个选项是哪种做法：按事件的种类和选项的标记分，不看编号怎么写。 */
export function responseRole(prompt: PendingPrompt, option: EventOption): ResponseRole {
  if (prompt.type === 'lostProperty') {
    if (option.violation || option.endsShift) return 'ignore';
    return prompt.valuable ? 'report' : 'register';
  }
  return option.violation || option.endsShift ? 'open' : 'refuse';
}

/** 回应过的一件事：弹出时的样子（还原的），选的选项和做法，几点回应完。 */
export interface EventResponse {
  readonly prompt: PendingPrompt;
  readonly option: EventOption;
  readonly role: ResponseRole;
  /** 回应完的时刻：回应那条日志的 end。 */
  readonly end: Minute;
}

/** 标识是 key 的事件的回应（文件开头第 9 条）；还没回应、日志里找不到它弹出的记录时为 null。 */
export function responseOf(view: View, params: Params, key: EventKey): EventResponse | null {
  const entry = view.log.find((candidate) => candidate.outcome.type === 'responded' && candidate.outcome.event === key);
  return entry === undefined ? null : responseIn(view, params, entry);
}

/** 最后一条日志是回应时，回应的是什么（文件开头第 9 条）；别的都是 null。 */
export function justResponded(view: View, params: Params): EventResponse | null {
  const entry = lastEntry(view);
  return entry === undefined ? null : responseIn(view, params, entry);
}

/** 一条回应的日志回应的是什么；不是回应、还原不出来时为 null。 */
function responseIn(view: View, params: Params, entry: LogEntry): EventResponse | null {
  const { outcome } = entry;
  if (outcome.type !== 'responded') return null;
  const prompt = promptOf(view, params, outcome.event);
  const option = prompt?.options.find((candidate) => candidate.id === outcome.option);
  if (prompt === null || option === undefined) return null;
  return { prompt, option, role: responseRole(prompt, option), end: entry.end };
}

/** 标识是 key 的要回应的事件弹出时的样子：照弹出的那条日志里的记录，用引擎的 eventPrompt 还原；找不到为 null。 */
function promptOf(view: View, params: Params, key: EventKey): PendingPrompt | null {
  for (const entry of view.log) {
    for (const record of entry.events) {
      if (eventKeyOf(record) !== key) continue;
      if (record.type === 'lostProperty') {
        return eventPrompt({ type: 'lostProperty', room: record.room, valuable: record.valuable }, record.at, record.room, params);
      }
      if (record.type === 'impostor') return eventPrompt({ type: 'impostor', at: record.at }, record.at, record.room, params);
    }
  }
  return null;
}

/**
 * 动作栏里上一个动作的结果是哪一句（文件开头第 10 条）。这一步自己的：开门看到、接着做、客人回来请你稍后再来、敲门被拒、
 * 听到淋浴声、布草不够没进门、来不及敲门、打完电话、补完货、休息完、登记完失物、没管失物、请对方用自己的房卡；这一步里的
 * 事件：加送毛巾、客人回来说请继续、前台催房、报修；原来就有的：做完赶上时限的贵宾房，做完最后一间，在门口看到的摘牌。
 */
export type ResultKind =
  | 'opened'
  | 'resumed'
  | 'guestBack'
  | 'refused'
  | 'shower'
  | 'linenShort'
  | 'tooLate'
  | 'called'
  | 'restocked'
  | 'rested'
  | 'registered'
  | 'ignored'
  | 'refusedImpostor'
  | 'towels'
  | 'guestStays'
  | 'rush'
  | 'maintenance'
  | 'vipInTime'
  | 'doneAll'
  | 'noticed';

/**
 * 上一个动作的结果有哪几句，按动作栏里写的先后（文件开头第 10 条）：这一步自己的那一句（客人回来请你稍后再来时，开门看到
 * 后面再接一句），这一步里的事件按时刻先后（日志里就是这个顺序）各一句，再是 vipInTime、doneAll、noticed。每一种至多
 * 一句（一步只做一间房，加送毛巾和催房每班至多一次）。开工时（没有日志）是空的。memory 是同一个 View 的 recall 结果。
 */
export function resultKinds(view: View, params: Params, memory: Recall): ResultKind[] {
  const entry = lastEntry(view);
  if (entry === undefined) return [];
  const own = ownKinds(view, params, entry);
  const events = entry.events.flatMap(eventKinds);
  // 到了门口布草不够、来不及敲门，都是路上加送毛巾耽误的：先写加送毛巾（原因），再写没进门（2026-12-20 审查）。
  const causeFirst = own.includes('linenShort') || own.includes('tooLate');
  const kinds: ResultKind[] = causeFirst ? [...events, ...own] : [...own, ...events];
  if (justVipInTime(view) !== null) kinds.push('vipInTime');
  if (justDoneAll(view, params, memory) !== null) kinds.push('doneAll');
  if (justNoticed(view).length > 0) kinds.push('noticed');
  return kinds;
}

/**
 * 这一步自己的那一句（文件开头第 10 条），按最后一条日志的结果。列全结果的种类，引擎加了一种就过不了类型检查，
 * 提醒想好它写不写一句。
 */
function ownKinds(view: View, params: Params, entry: LogEntry): ResultKind[] {
  const { outcome } = entry;
  switch (outcome.type) {
    case 'cleaned':
      return [openedBefore(view, outcome.room) ? 'resumed' : 'opened'];
    case 'interrupted':
      if (outcome.reason === 'guestReturns') return openedBefore(view, outcome.room) ? ['guestBack'] : ['opened', 'guestBack'];
      return [openedBefore(view, outcome.room) ? 'resumed' : 'opened'];
    case 'knockRefused':
      return ['refused'];
    case 'turnedBack':
      return [turnedBackKind(outcome.reason)];
    case 'called':
      return ['called'];
    case 'restocked':
      return ['restocked'];
    case 'breakTaken':
      return ['rested'];
    case 'responded': {
      const response = justResponded(view, params);
      return response === null ? [] : roleKinds(response.role);
    }
    case 'waited':
    case 'finished':
      return [];
  }
}

/** 到了门口没进去的那一句：听到淋浴声、布草不够、来不及敲门。 */
function turnedBackKind(reason: TurnedBack['reason']): ResultKind {
  switch (reason) {
    case 'showerNoise':
      return 'shower';
    case 'linenShort':
      return 'linenShort';
    case 'hardStop':
      return 'tooLate';
  }
}

/** 回应以后的那一句：登记（连同报失物）、不管、请对方用自己的房卡；帮人开门判负了，没有这一句。 */
function roleKinds(role: ResponseRole): ResultKind[] {
  switch (role) {
    case 'register':
    case 'report':
      return ['registered'];
    case 'ignore':
      return ['ignored'];
    case 'refuse':
      return ['refusedImpostor'];
    case 'open':
      return [];
  }
}

/** 这一步里的一个事件写不写成一句（文件开头第 10 条）。列全事件的种类，引擎加了一种就过不了类型检查。 */
function eventKinds(record: EventRecord): ResultKind[] {
  switch (record.type) {
    case 'extraTowels':
      return ['towels'];
    case 'guestReturns':
      return record.outcome === 'continue' ? ['guestStays'] : [];
    case 'rushRequest':
      return ['rush'];
    case 'maintenance':
      return ['maintenance'];
    // 淋浴声是这一步自己的那一句；要回应的两种写在动作栏的回应里。
    case 'showerNoise':
    case 'lostProperty':
    case 'impostor':
      return [];
  }
}

/** 最后一条日志是打扫做完（不是做到一半停下）时，那一间房；别的都是 null。 */
function justCleaned(view: View): RoomView | null {
  const outcome = lastEntry(view)?.outcome;
  if (outcome?.type !== 'cleaned') return null;
  return roomIn(view, outcome.room);
}

/** 平面图房间方块第二行的说明，见文件开头第 5 条。 */
export function roomTag(info: RoomInfo): RoomTag {
  const { room } = info;
  if (info.status === 'later' && room.knownAvailableFrom !== null) return { code: 'later', at: room.knownAvailableFrom };
  if (room.vipDeadline !== null) return { code: 'vip', deadline: room.vipDeadline };
  if (room.rushDeadline !== null) return { code: 'rush', deadline: room.rushDeadline };
  return { code: 'clue', clue: room.clue };
}
