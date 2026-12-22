/**
 * 把界面的编号写成文字：rooms.ts 的已知信息和方块说明、引擎的非法动作原因、preview.ts 的预览、房间描述的编号、
 * 动作栏里上一个动作的结果、要回应的事件（说明和选项）、CopyLink.tsx 复制链接和复制挑战的结果、赶车的章（bus.ts）、结算页
 * （settlement.ts 的星级、两本账、成绩单、遗憾值、事后看和房里多乱，判负的原因和违规那一句，route.ts 的几边、对手、显示切换、
 * 三种记号和章），本机成绩（records.ts：结算页"你的记录"、首页的上次成绩，含判负和违规）和复制挑战的那段话，按编号从语言包
 * 取文案，时刻用 clock.ts 换成钟点，分钟数从 params 读。回放里说的话（replay.ts）、考勤卡（card.ts）、和上一局比
 * （compare.ts）的句子也在这里拼。
 * 不是组件，不调用 useText，文案表 t 由调用它的组件传进来（组件经 useText() 从 context 取当前语言的表）。每个 switch 都
 * 列全编号，漏写一个就过不了类型检查。
 */

import { isDescriptionId, noteTags, type LinkText, type UiText } from '../content';
import {
  recall,
  toClock,
  type Action,
  type EventOption,
  type IllegalReason,
  type Minute,
  type Params,
  type Recall,
  type RoomId,
  type RoomKind,
  type Tier,
  type View,
} from '../engine';
import type { BusBar, BusResult } from './bus';
import { cardScore, cardVerdict, nextPace, type Card, type Punch } from './card';
import type { CompareDeed, Comparison } from './compare';
import type { CopyKind, CopyNote } from './CopyLink';
import type { Door } from './door';
import type { Deed, Note } from './notes';
import { cleaningRange, clueHints, type EntryKind, type FlagKind, type MessLean, type StayClueHint } from './outline';
import { previewAction, type ActionPlan, type DeadlineCheck, type RespondPlan } from './preview';
import {
  justCalled,
  justDoneAll,
  justEvent,
  justGuestBack,
  justNoticed,
  justOpened,
  justRefused,
  justResponded,
  justRestocked,
  justRested,
  justResumed,
  justShower,
  justTurnedBack,
  justVipInTime,
  linenOf,
  responseRole,
  resultKinds,
  splitHung,
  type PendingPrompt,
  type ResultKind,
  type RoomFact,
  type RoomInfo,
  type RoomTag,
} from './rooms';
import { countsForBest, type BestPlay, type HomeRecord, type PlayOutcome, type PlayResult } from './records';
import { BARELY, doneBy, type Race, type ReplayDeed, type ReplayLine, type ReplayWho } from './replay';
import type { Earliest, SlackParts } from './slack';
import type { CrossCause, CrossMark, KnotMark, Rival, RouteShown, RouteSide, RouteStamp, WaitMark } from './route';
import {
  choiceIn,
  verdictOf,
  type Failure,
  type MessLuck,
  type PenaltyKind,
  type PromptFact,
  type Refusal,
  type ScoreCard,
  type ScoredSettlement,
  type Segment,
  type Settlement,
  type Verdict,
  type Violation,
} from './settlement';

/** 一条已知信息的文字，任务单和平面图的提示文字共用。 */
export function factText(fact: RoomFact, t: UiText): string {
  const text = t.taskSheet;
  switch (fact.code) {
    case 'vip':
      return text.vip(toClock(fact.deadline), fact.overdue);
    case 'rush':
      return text.rush(toClock(fact.deadline), fact.overdue);
    case 'lateCheckout':
      return text.lateCheckout(toClock(fact.at));
    case 'departed':
      return text.departed;
    case 'notDeparted':
      return text.notDeparted;
    case 'comeBack':
      return text.comeBack[fact.cause](toClock(fact.at));
    case 'notKnocked':
      return text.notKnocked;
    case 'stillHung':
      return fact.confirmedAt === null ? text.neverConfirmed : text.stillHung(toClock(fact.confirmedAt));
    case 'hungForGood':
      return text.hungForGood(toClock(fact.confirmedAt));
    case 'lifted':
      return text.lifted;
    case 'mess':
      return text.mess(t.mess[fact.level], fact.minutes);
    case 'workDone':
      return text.workDone(fact.minutes, fact.total);
    case 'done':
      return text.done(toClock(fact.at));
    case 'maintenance':
      return text.maintenance;
    case 'lostRegistered':
      return text.lostRegistered;
    case 'lostIgnored':
      return text.lostIgnored;
  }
}

/** 平面图房间方块第二行房型简称后面的说明。 */
export function tagText(tag: RoomTag, t: UiText): string {
  const text = t.floorPlan;
  switch (tag.code) {
    case 'later':
      return text.laterTag(toClock(tag.at));
    case 'vip':
      return text.vipTag(toClock(tag.deadline));
    case 'rush':
      return text.rushTag(toClock(tag.deadline));
    case 'clue':
      return t.clueShort[tag.clue];
  }
}

/** 一间房的完整说明：房号、房型、线索和全部已知信息，开过门的再加上房间描述，平面图上鼠标停在房间方块上时显示。 */
export function roomSummary(info: RoomInfo, t: UiText): string {
  const { room } = info;
  return t.taskSheet.summary(
    room.id,
    t.kind[room.kind],
    t.clue[room.clue],
    info.facts.map((fact) => factText(fact, t)),
    descriptionText(room.descriptionId, t),
  );
}

/**
 * 房间描述的正文：View 里的编号（开门前是 null）换成语言包里的那一条。null 给 null；描述目录里没有的编号也给 null，
 * 不把编号本身当正文显示。
 */
export function descriptionText(id: string | null, t: UiText): string | null {
  return id !== null && isDescriptionId(id) ? t.descriptions[id].text : null;
}

/**
 * 动作栏没选动作时写的"开门看到"：上一个动作开门打扫了一间有描述的房间（rooms.ts 的 justOpened）时，
 * 写房号和描述；否则为 null。
 */
export function openedText(view: View, t: UiText): string | null {
  const room = justOpened(view);
  if (room === null) return null;
  const description = descriptionText(room.descriptionId, t);
  return description === null ? null : t.preview.opened(room.id, description);
}

/** 动作栏里的一句结果：是哪一句（rooms.ts 的 ResultKind，动作栏画成 data-result，动效照它找这一句）和它的文字。 */
export interface ResultLine {
  readonly kind: ResultKind;
  readonly text: string;
}

/**
 * 动作栏没选动作时写在提示位置上的几句：上一个动作的结果，只看最后一条日志（rooms.ts 文件开头第 6、7、9 条），哪几句、
 * 按什么先后照 rooms.ts 的 resultKinds（文件开头第 10 条）：
 * 1. 这一步自己的那一句：第一次开门打扫了一间有描述的房间写开门看到（openedText，没有描述就不写），打扫到一半客人回来
 *    请你稍后再来的再接一句几点回来、做到第几分钟、几点以后再来；回来接着做的写几点做完（做到 17:00 停下的写还没做完）；
 *    敲门被拒写客人说几点以后再来；到门口听到淋浴声写几点到、几点以后再来；加送毛巾以后没进门写布草不够（要几份、车里
 *    几份）或者来不及在 17:00 前敲门；打给主管写这次新报的已退房间和已摘牌的请勿打扰房，什么都没报也写一句；补完货写几点
 *    补完、车里几份；休息写几点休息完；回应写几点登记完失物（贵重的连同报给主管）、不管失物记了违规、几点请对方用自己的
 *    房卡开门了。等待、收工还车没有这一句。
 * 2. 这一步里发生的事件，按时刻先后（日志里就是这个顺序）各一句：几点在哪个门口被叫住加送毛巾（停了几分钟、车里少了几份，没有就写没给）、
 *    客人回来说请继续、前台催房（几点前做完）、报修（花了几分钟）。分钟数、份数和时限都取自日志里的记录。
 * 3. 刚做完一间贵宾房、赶上了时限（justVipInTime），写比时限早几分钟。
 * 4. 刚做完最后一间能做的房间（justDoneAll），写都做完了；剩下的请勿打扰房分两样列出来，还不知道摘牌的和今天不会摘牌了的
 *    （和收工预览一样按 splitHung 分），后面接收工的样子（backText）。
 * 5. 这一步在门口看到摘了牌的请勿打扰房（justNoticed），有就写一句；哪种动作都可能有。
 * 句数不定（平常一两句），每一句的种类都不同。开工时（没有日志）是空的。班次结束以后动作栏只写班次怎么结束的
 * （ActionBar.tsx），不用这里的结果。
 */
export function resultLines(view: View, params: Params, t: UiText): ResultLine[] {
  const memory = recall(view, params);
  return resultKinds(view, params, memory).flatMap((kind): ResultLine[] => {
    const text = resultText(kind, view, params, memory, t);
    return text === null ? [] : [{ kind, text }];
  });
}

/**
 * resultLines 里一句的文字。kind 来自同一个 View 的 resultKinds，那一句的条件已经成立，所以只有开门的房间没有描述时
 * 是 null（rooms.ts 和这里对不上时也是 null，不写那一句）。
 */
function resultText(kind: ResultKind, view: View, params: Params, memory: Recall, t: UiText): string | null {
  switch (kind) {
    case 'opened':
      return openedText(view, t);
    case 'refused': {
      const refused = justRefused(view);
      return refused === null ? null : t.preview.refused(refused.room, toClock(refused.comeBackAt));
    }
    case 'called': {
      const called = justCalled(view);
      return called === null ? null : t.preview.called(called.departed, called.lifted);
    }
    case 'restocked': {
      const restocked = justRestocked(view);
      return restocked === null ? null : t.preview.restocked(toClock(restocked.at), restocked.cart);
    }
    case 'rested': {
      const rested = justRested(view);
      return rested === null ? null : t.preview.rested(toClock(rested));
    }
    case 'vipInTime': {
      const vip = justVipInTime(view);
      return vip === null ? null : t.preview.vipInTime(vip.room, toClock(vip.deadline), vip.early);
    }
    case 'doneAll': {
      const all = justDoneAll(view, params, memory);
      if (all === null) return null;
      const back = backText(view, params, t, all.unsure.length > 0);
      return t.preview.doneAll(all.total, all.unsure, all.forGood, back);
    }
    case 'noticed': {
      const noticed = justNoticed(view);
      return noticed.length === 0 ? null : t.preview.noticed(noticed);
    }
    case 'resumed': {
      const resumed = justResumed(view);
      if (resumed === null) return null;
      return resumed.doneAt === null
        ? t.events.resumedCut(resumed.room, toClock(params.shift.hardStop))
        : t.events.resumed(resumed.room, toClock(resumed.doneAt));
    }
    case 'guestBack': {
      const back = justGuestBack(view);
      return back === null ? null : t.events.guestBack(back.room, toClock(back.at), back.workDone, toClock(back.comeBackAt));
    }
    case 'shower': {
      const shower = justShower(view);
      return shower === null ? null : t.events.shower(shower.room, toClock(shower.at), toClock(shower.comeBackAt));
    }
    case 'linenShort': {
      const turned = justTurnedBack(view);
      const room = view.rooms.find((candidate) => candidate.id === turned?.room);
      return room === undefined ? null : t.events.linenShort(room.id, linenOf(room.kind, params), view.cart);
    }
    case 'tooLate': {
      const turned = justTurnedBack(view);
      return turned === null ? null : t.events.tooLate(turned.room, toClock(params.shift.hardStop));
    }
    case 'registered': {
      const response = justResponded(view, params);
      if (response === null) return null;
      const clock = toClock(response.end);
      return response.role === 'report' ? t.events.reported(clock) : t.events.registered(clock);
    }
    case 'ignored':
      return justResponded(view, params) === null ? null : t.events.ignored;
    case 'refusedImpostor': {
      const response = justResponded(view, params);
      return response === null ? null : t.events.refusedImpostor(toClock(response.end));
    }
    case 'towels': {
      const towels = justEvent(view, 'extraTowels');
      if (towels === undefined) return null;
      const { floor, door } = towels.place;
      const rooms = view.rooms.filter((room) => room.place.floor === floor && room.place.door === door).map((room) => room.id);
      return t.events.towels(toClock(towels.at), rooms, towels.minutes, towels.linen);
    }
    case 'guestStays': {
      const record = justEvent(view, 'guestReturns');
      return record === undefined ? null : t.events.guestStays(record.room, toClock(record.at));
    }
    case 'rush': {
      const rush = justEvent(view, 'rushRequest');
      if (rush === undefined) return null;
      const deadline = toClock(rush.deadline);
      // 催的时候正在做这一间、这一步做完了：写已经做完了，不叫人去做（2026-12-20 审查）。
      const doneAt = view.rooms.find((room) => room.id === rush.room)?.doneAt ?? null;
      if (doneAt !== null) return t.events.rushDone(rush.room, deadline, toClock(doneAt), doneAt <= rush.deadline);
      // 这一步结束时已经过了时限（时限比一步短时才有）：写已经超时了。
      if (rush.deadline <= view.minute) return t.events.rushPassed(rush.room, deadline);
      return t.events.rush(rush.room, deadline);
    }
    case 'maintenance': {
      const repair = justEvent(view, 'maintenance');
      return repair === undefined ? null : t.events.maintenance(repair.room, repair.minutes);
    }
  }
}

/**
 * resultLines 第 3 句的后半句，按收工还车的预览（preview.ts，和点收工按钮看到的是同一个判定）写：
 * - 17:00 以后只能收工：走回服务间几分钟、几点还完车（backForced），不说"的话"。
 * - 收得了工：剩下的请勿打扰房里有说不准是不是已经摘了牌的（unsure）时不写，写了像在叫人收工，那几间收工时已经摘了牌
 *   却没做的每间要罚（收工预览写了罚多少）；没有就写现在收工的话走回服务间几分钟、几点还完车（backNow）。
 * - 还没休息（breakNotTaken，14:30 起是 mustBreak）：休息过才能收工。别的原因收不了工时（阶段 1 走不到）是 null。
 */
function backText(view: View, params: Params, t: UiText, unsure: boolean): string | null {
  const finish = previewAction(view, params, { type: 'finish' });
  if (!finish.ok) {
    const { code } = finish.reason;
    return code === 'breakNotTaken' || code === 'mustBreak' ? t.preview.breakFirst : null;
  }
  if (finish.plan.type !== 'finish') throw new Error('format: 收工还车的预览不是收工的计划');
  const { walk, end, forced } = finish.plan;
  if (forced) return t.preview.backForced(walk, toClock(end));
  return unsure ? null : t.preview.backNow(walk, toClock(end));
}

/** 非法动作的原因写成一句话：按编号取语言包里的句子，原因里的时刻换成钟点。 */
export function illegalText(reason: IllegalReason, t: UiText): string {
  const text = t.illegal;
  switch (reason.code) {
    case 'ended':
      return text.ended;
    case 'mustRespond':
      return text.mustRespond;
    case 'noSuchOption':
      return text.noSuchOption(reason.option);
    case 'afterHardStop':
      return text.afterHardStop(toClock(reason.hardStop));
    case 'mustBreak':
      return text.mustBreak(toClock(reason.breakLatest));
    case 'restockTooLate':
      return text.restockTooLate(toClock(reason.hardStop));
    case 'callTooLate':
      return text.callTooLate(toClock(reason.hardStop));
    case 'breakAlreadyTaken':
      return text.breakAlreadyTaken;
    case 'breakTooEarly':
      return text.breakTooEarly(toClock(reason.breakEarliest), toClock(reason.arrival));
    case 'badWait':
      return text.badWait(reason.limit);
    case 'noPrompt':
      return text.noPrompt;
    case 'unknownAction':
      return text.unknownAction;
    case 'noSuchRoom':
      return text.noSuchRoom(reason.room);
    case 'roomDone':
      return text.roomDone(reason.room);
    case 'notFlagged':
      return text.notFlagged(reason.room);
    case 'dndNotLifted':
      return text.dndNotLifted(reason.room);
    case 'cannotReachInTime':
      return text.cannotReachInTime(reason.room, toClock(reason.hardStop));
    case 'comeBackLater':
      return text.comeBackLater(reason.room, toClock(reason.comeBackAt), toClock(reason.arrival));
    case 'linenShort':
      return text.linenShort(reason.room, reason.needed, reason.cart);
    case 'breakNotTaken':
      return text.breakNotTaken;
    case 'roomsLeft':
      return text.roomsLeft(reason.rooms);
  }
}

/**
 * 预览里做不了的原因：一般就是 illegalText。只有一处例外：点了今天不会摘牌了的请勿打扰房（rooms.ts 的 hungForGood），
 * 引擎的原因 dndNotLifted 叫人打给主管或者路过去看，这时问不出新消息，换成 cannotForGood 那一句。
 */
export function cannotText(reason: IllegalReason, view: View, params: Params, t: UiText): string {
  if (reason.code === 'dndNotLifted' && splitHung(recall(view, params), params).forGood.includes(reason.room)) {
    return t.preview.cannotForGood(reason.room);
  }
  return illegalText(reason, t);
}

/**
 * 预览的标题：要做的是什么动作。回应只有选项的编号，不知道是哪件事的哪种做法，写一个通用的说法；合法的回应由动作栏
 * 换成选项按钮上的字（previewTitle）。
 */
export function actionTitle(action: Action, t: UiText): string {
  const text = t.preview;
  switch (action.type) {
    case 'service':
      return text.service(action.room);
    case 'restock':
      return text.restock;
    case 'call':
      return text.call;
    case 'break':
      return text.break;
    case 'wait':
      return text.wait;
    case 'finish':
      return text.finish;
    case 'respond':
      return t.events.respondTitle;
  }
}

/** 动作栏里预览的标题：合法的回应写选项按钮上的字（做法和分钟数），别的同 actionTitle。 */
export function previewTitle(action: Action, plan: ActionPlan | null, t: UiText): string {
  return plan?.type === 'respond' ? optionText(plan.prompt, plan.option, t) : actionTitle(action, t);
}

/** 要回应的事件的说明（两三句）：几点做完哪间房，是什么事，按规矩该怎么做。 */
export function promptText(prompt: PendingPrompt, view: View, t: UiText): string {
  // 写做完那间房的时刻：同一步里报修了的话，弹出的时刻比做完晚报修的那几分钟，写弹出的时刻就和上面"几点做完"那一句对不上
  // （2026-12-20 审查）。两种事件都是做完 prompt.room 时弹出的。
  const doneAt = view.rooms.find((room) => room.id === prompt.room)?.doneAt ?? prompt.at;
  const clock = toClock(doneAt);
  switch (prompt.type) {
    case 'lostProperty':
      return prompt.valuable ? t.events.valuableLostProperty(prompt.room, clock) : t.events.lostProperty(prompt.room, clock);
    case 'impostor':
      return t.events.impostor(prompt.room, clock);
  }
}

/**
 * 选项按钮上的字：做法（rooms.ts 的 responseRole，按选项的标记分）和分钟数（选项的 minutes，不写死）。帮人开门判负，
 * 不写分钟数。
 */
export function optionText(prompt: PendingPrompt, option: EventOption, t: UiText): string {
  const text = t.events;
  switch (responseRole(prompt, option)) {
    case 'register':
      return text.register(option.minutes);
    case 'report':
      return text.report(option.minutes);
    case 'ignore':
      return text.ignore(option.minutes);
    case 'refuse':
      return text.refuse(option.minutes);
    case 'open':
      return text.open;
  }
}

/**
 * 选了一个选项以后预览的几句（planLines 的回应那一支）：判负的只写判负（班次立即结束，没有成绩）；别的先写几点做完
 * （登记完；贵重的报完，这通电话只报失物、不问房态；说完），0 分钟的不管它不写钟点；违规的再写记违规。
 */
function respondLines(plan: RespondPlan, t: UiText): string[] {
  const text = t.events;
  if (plan.option.endsShift) return [text.failPlan];
  const clock = toClock(plan.end);
  const lines: string[] = [];
  switch (responseRole(plan.prompt, plan.option)) {
    case 'register':
      lines.push(text.registerPlan(clock));
      break;
    case 'report':
      lines.push(text.reportPlan(clock));
      break;
    case 'refuse':
      lines.push(text.refusePlan(clock));
      break;
    case 'ignore':
    case 'open':
      break;
  }
  if (plan.option.violation) lines.push(text.violationPlan);
  return lines;
}

/** 一条时限判断的文字。 */
function deadlineText(check: DeadlineCheck, t: UiText): string {
  const text = t.preview;
  const kind = check.kind === 'vip' ? text.vip : text.rush;
  const clock = toClock(check.at);
  switch (check.verdict) {
    case 'onTime':
      return text.onTime(kind, clock);
    case 'maybeLate':
      return text.maybeLate(kind, clock);
    case 'late':
      return text.late(kind, clock);
  }
}

/**
 * 合法动作的预览写成几句话，按显示的顺序（preview.ts 的计划）：
 * 打扫是步行、接着做（有的话）、打扫多久、几点做完或者 17:00 前做不完、客人可能在（有的话）、之后只能休息（一定或可能的话）、
 * 布草、这间房的时限；补货是步行和几点补完；休息是步行（已经在服务间时不写："就在这里，几点开始"和下一句的几点开始
 * 休息说的是同一个钟点）、几点开始到几点、休息的规矩；收工还车是步行、几点还完车、
 * 强制下班（17:00 起）、还不知道摘牌的请勿打扰房（名单是 recall 的 stillHung，按 rooms.ts 的 splitHung 分成两句，
 * 有的才写：还说不准会不会摘牌的，罚时是 params.penalties.unfinished；今天不会摘牌了的，不算没做完）；
 * 打电话是几点挂断；等待是等几分钟、到几点；回应见 respondLines（判负、违规由动作栏用醒目的样子写）。
 * 都按不出意外算（preview.ts 开头第 1 条）：路上被叫住、听到淋浴声、客人回来、报修、弹出要回应的事件，预览里都没有。
 */
export function planLines(plan: ActionPlan, view: View, params: Params, t: UiText): string[] {
  const text = t.preview;
  const hardStop = toClock(params.shift.hardStop);
  switch (plan.type) {
    case 'service': {
      const lines = [text.walk(plan.walk, toClock(plan.arrival))];
      if (plan.resumed > 0) lines.push(text.resume(plan.resumed));
      lines.push(text.cleaning(plan.cleaning.from, plan.cleaning.to));
      if (plan.cut === 'sure') lines.push(text.cutSure(hardStop));
      else lines.push(text.finishAt(toClock(plan.finish.from), toClock(plan.finish.to)));
      if (plan.cut === 'maybe') lines.push(text.cutMaybe(hardStop));
      if (plan.refusedAt !== null) lines.push(text.mayBeRefused(toClock(plan.refusedAt)));
      const breakLatest = toClock(params.shift.breakLatest);
      if (plan.breakNext === 'sure') lines.push(text.breakNextSure(breakLatest));
      if (plan.breakNext === 'maybe') lines.push(text.breakNextMaybe(breakLatest));
      lines.push(plan.linen > 0 ? text.linen(plan.linen, view.cart - plan.linen) : text.noLinen);
      for (const check of plan.deadlines) lines.push(deadlineText(check, t));
      return lines;
    }
    case 'restock':
      return [text.walk(plan.walk, toClock(plan.arrival)), text.restockPlan(toClock(plan.end), params.cart.capacity)];
    case 'call':
      return [text.callPlan(toClock(plan.end))];
    case 'break':
      return [
        ...(plan.walk > 0 ? [text.walk(plan.walk, toClock(plan.start))] : []),
        text.breakPlan(toClock(plan.start), toClock(plan.end)),
        text.breakRule,
      ];
    case 'wait':
      return [text.waitPlan(plan.minutes, toClock(plan.end))];
    case 'finish': {
      const lines = [text.walk(plan.walk, toClock(view.minute + plan.walk)), text.finishPlan(toClock(plan.end))];
      if (plan.forced) lines.push(text.forced(hardStop));
      const hung = splitHung(recall(view, params), params);
      if (hung.unsure.length > 0) lines.push(text.finishHung(hung.unsure, params.penalties.unfinished));
      if (hung.forGood.length > 0) lines.push(text.finishForGood(hung.forGood));
      return lines;
    }
    case 'respond':
      return respondLines(plan, t);
  }
}

/** 复制链接、复制挑战两种按钮各自的那一节文字：按钮的字、复制成功和失败的提示。 */
function copyTexts(kind: CopyKind, t: UiText): LinkText {
  switch (kind) {
    case 'link':
      return t.link;
    case 'challenge':
      return t.challenge;
  }
}

/** 复制按钮上的字：复制链接、复制挑战。 */
export function copyLabel(kind: CopyKind, t: UiText): string {
  return copyTexts(kind, t).copy;
}

/** 复制按钮旁边那一行字：平常为空；复制成功、失败各一句，按上一次点的是哪个按钮取。 */
export function copyNoteText(note: CopyNote, t: UiText): string {
  switch (note.status) {
    case 'idle':
      return '';
    case 'copied':
      return copyTexts(note.kind, t).copied;
    case 'failed':
      return copyTexts(note.kind, t).copyFailed;
  }
}

/** 复制挑战要的：这一班的档、结算、赶没赶上车，和这是第几次玩完这一班（还没记下时为 null，当第一次写）。 */
export interface ChallengeFacts {
  readonly tier: Tier;
  readonly settlement: Settlement;
  readonly bus: BusResult;
  readonly play: number | null;
}

/**
 * 复制挑战的那段话（docs/DESIGN.md 技术架构的"本机成绩"）：赶的是哪班车、赶没赶上（"成败"一节），几颗星（违规的写不计星），
 * 和老手、全知比的两个半句同结算页，链接放在最后；判负的只写判负了（没有成绩可比）。
 */
export function challengeText(facts: ChallengeFacts, href: string, t: UiText): string {
  const { settlement, bus } = facts;
  const tier = t.tier[facts.tier];
  const play = facts.play ?? 1;
  const line = toClock(bus.line);
  const chase = bus.stamp === 'missed' ? t.challenge.bus.missed(line, -(bus.margin ?? 0)) : t.challenge.bus[bus.stamp](line);
  if (settlement.kind === 'failed') return t.challenge.failedText(tier, chase, play, href);
  const { stars } = settlement;
  return t.challenge.text(
    tier,
    chase,
    toClock(settlement.you.score.equivalentFinish),
    stars === null ? t.settlement.noStars : t.settlement.stars[stars.stars],
    versusText(settlement.veteranLead, 'veteran', t),
    regretText(settlement.regret, t),
    play,
    href,
  );
}

/** 一次成绩的说法（接在"算数的是第一次，""第一次""上次"后面）：等效下班时间几点，记了违规的写明；判负了。 */
export function playText(result: PlayResult, t: UiText): string {
  if (result.kind === 'failed') return t.records.playFailed;
  const finish = toClock(result.finish);
  return result.violation ? t.records.playViolation(finish) : t.records.playScored(finish);
}

/**
 * 结算页"你的记录"那一块的几句（records.ts 的 PlayOutcome）。第一次玩完写这次算数（以前有别的版本的记录时换成改过以后
 * 第一次，那时的成绩不拿来比；stale 只和第一次一起出现），第一次就判负的换成这一班的第一次算判负。第几次写练习、算数的
 * 第一次怎么样（playText）。再写这一次：判负了；记了违规，不算最好的一次；都不是就和这一次以前最好的一次比，以前一次都
 * 不算最好的（都判负或者违规）时说这一次是最好的。最后那一句小字另由 recordNote 给。
 */
export function recordLines(outcome: PlayOutcome, t: UiText): string[] {
  const text = t.records;
  const { result } = outcome;
  if (outcome.play === 1) {
    if (result.kind === 'failed') return [outcome.stale ? text.staleFirstFailed : text.firstFailed];
    const first = outcome.stale ? text.staleFirst : text.firstPlay;
    return result.violation ? [first, text.thisViolation] : [first];
  }
  const lines = [text.practice(outcome.play, playText(outcome.first, t))];
  if (result.kind === 'failed') lines.push(text.thisFailed);
  else if (!countsForBest(result)) lines.push(text.thisViolation);
  else lines.push(outcome.previousBest === null ? text.firstBest : bestText(result.finish, outcome.previousBest, t));
  return lines;
}

/** "你的记录"最后那一句小字：成绩只存在这个浏览器里；没存下时换成没能存下。 */
export function recordNote(outcome: PlayOutcome, t: UiText): string {
  return outcome.saved ? t.records.local : t.records.notSaved;
}

/** 练习时这一次（等效下班时间 finish）和以前最好的一次（连同是第几次）比：早了是新的最好，一样，晚了。 */
function bestText(finish: Minute, best: BestPlay, t: UiText): string {
  const text = t.records;
  const clock = toClock(best.finish);
  if (finish < best.finish) return text.newBest(clock, best.play, best.finish - finish);
  if (finish === best.finish) return text.tieBest(clock, best.play);
  return text.belowBest(clock, best.play, finish - best.finish);
}

/**
 * 首页的上次成绩写成一句（records.ts 的 HomeRecord）：这一班你玩过几次（第一次怎么样，最好的一次几点，没有最好的一次时
 * 照实说），只在旧版本玩过，或者上次玩完的那一班（判负的只写判负了）。
 */
export function homeRecordText(record: HomeRecord, t: UiText): string {
  switch (record.kind) {
    case 'shift':
      return t.records.homeShift(
        record.plays,
        playText(record.first, t),
        record.best === null ? null : toClock(record.best.finish),
      );
    case 'stale':
      return t.records.homeStale;
    case 'last': {
      const { last } = record;
      const tier = t.tier[record.tier];
      if (last.kind === 'failed') return t.records.homeLastFailed(tier);
      return t.records.homeLast(tier, playText(last, t), versusText(last.lead, 'novice', t), regretText(last.regret, t));
    }
  }
}

/** 结算页里每一边的名字：你、上一局、老手、新手、全知。成绩表的列名，对手切换的按钮，图例和提示文字里的"谁"。 */
export function sideName(side: RouteSide, t: UiText): string {
  switch (side) {
    case 'you':
      return t.settlement.you;
    case 'last':
      return t.settlement.last;
    case 'veteran':
      return t.settlement.veteran;
    case 'novice':
      return t.settlement.novice;
    case 'oracle':
      return t.settlement.oracle;
  }
}

/** 遗憾值（settlement.ts 的 regret，你的等效下班时间减全知的）写成一句：大于 0 是离全知还差几分钟，0 是一样，小于 0 是比全知还早。 */
export function regretText(regret: Minute, t: UiText): string {
  if (regret > 0) return t.settlement.regretBehind(regret);
  if (regret < 0) return t.settlement.regretAhead(-regret);
  return t.settlement.regretEven;
}

/** 和一个对手比的结论写成一句：早几分钟、晚几分钟、一样。 */
export function verdictText(verdict: Verdict, rival: Rival, t: UiText): string {
  const who = sideName(rival, t);
  switch (verdict.code) {
    case 'ahead':
      return t.settlement.ahead(who, verdict.minutes);
    case 'behind':
      return t.settlement.behind(who, verdict.minutes);
    case 'even':
      return t.settlement.even(who);
  }
}

/** 你比一个对手早 lead 分钟（负数是晚），写成一句。 */
export function versusText(lead: Minute, rival: Rival, t: UiText): string {
  return verdictText(verdictOf(lead), rival, t);
}

/**
 * 星级写成一两句（settlement.ts 的 StarRating）：几颗星，凭什么（三星凭离全知多近，二星凭比老手早，一星凭比新手早，没有星写
 * 和新手比），再早几分钟就多一颗。违规的写不计星。
 */
export function starLines(settlement: ScoredSettlement, params: Params, t: UiText): string[] {
  const text = t.settlement;
  const rating = settlement.stars;
  if (rating === null) return [text.noStars];
  const lines = [text.rating(text.stars[rating.stars], starWhy(settlement, rating.stars, params, t))];
  if (rating.next !== null) lines.push(text.nextStar(rating.next.minutes, text.stars[rating.next.stars]));
  return lines;
}

function starWhy(settlement: ScoredSettlement, stars: 0 | 1 | 2 | 3, params: Params, t: UiText): string {
  switch (stars) {
    case 3:
      return t.settlement.threeStarWhy(params.stars.threeStarRegret);
    case 2:
      return versusText(settlement.veteranLead, 'veteran', t);
    case 1:
    case 0:
      return versusText(settlement.lead, 'novice', t);
  }
}

/** 两本账（docs/DESIGN.md 的"不知情的代价"）：离全知还差多少，老手（也）要差多少，你和老手差多少。 */
export function accountsText(settlement: ScoredSettlement, t: UiText): string {
  const { regret, priceOfNotKnowing, veteranLead } = settlement;
  return t.settlement.accounts(regretText(regret, t), priceOfNotKnowing, versusText(veteranLead, 'veteran', t), {
    also: regret > 0,
    luck: veteranLead > 0,
  });
}

/** 罚过时的班次：几点还完车，罚几分钟，合几点。没罚过为 null。 */
export function penalisedText(card: ScoreCard, t: UiText): string | null {
  const { finishMinute, equivalentFinish } = card.score;
  if (equivalentFinish === finishMinute) return null;
  return t.settlement.penalised(toClock(finishMinute), equivalentFinish - finishMinute, toClock(equivalentFinish));
}

/**
 * 定成败的那扇门揭晓以后动作栏里的一句：哪一档，打扫多久；要是另外两档，今天那班车还有几成把握。真的这一档还有几成写在上面
 * 那一条里（BusBar.tsx），这里不重复：那是这一步做完以后的把握，把路上看到的、做完时出的事也算进去了，和开门那一刻的不一定一样。
 */
export function doorText(door: Door, t: UiText): string | null {
  const found = door.marks[door.found];
  if (found === undefined) return null;
  const others = door.marks.filter((mark) => mark !== found);
  const { told, otherwise } = t.bus.door;
  return told(t.mess[found.mess], found.minutes, others.map(({ mess, tenths }) => otherwise(t.mess[mess], tenths)));
}

/** 章后面跟的一句（bus.ts 的 BusResult）：踩着点、早了几班、车几分钟前开走了、不算赶上；一般的赶上没有，为 null。 */
export function stampNote(bus: BusResult, t: UiText): string | null {
  switch (bus.stamp) {
    case 'caught':
      if (bus.margin === 0) return t.bus.caughtJust;
      return bus.busesEarly > 0 ? t.bus.caughtEarly(bus.busesEarly) : null;
    case 'missed':
      return t.bus.missedBy(-(bus.margin ?? 0));
    case 'violation':
      return t.bus.violationNote;
    case 'failed':
      return t.bus.failedNote;
  }
}

/** 章下面一句：今天要赶的是几点的车，老手赶没赶上。违规、判负的不和老手比，"也"只在赶上、没赶上时用。 */
export function busText(bus: BusResult, t: UiText): string {
  const alike = bus.veteranCaught ? bus.stamp === 'caught' : bus.stamp === 'missed';
  return `${t.bus.line(toClock(bus.line))}${t.bus.veteran(toClock(bus.veteranFinish), bus.veteranCaught, alike)}`;
}

/** 主界面那一条的大字（bus.ts 的 busBar）：说的是哪一班（今天那班还说不准时不写），数前面、数、数后面；没有数的只有 before。 */
export function slackText(bar: BusBar, t: UiText): { which: string; before: string; number: string; after: string } {
  const { spare, exact, short, towards, violation } = t.bus.bar;
  if (bar.today === 'void') return { which: '', before: violation, number: '', after: '' };
  const which = bar.bus === bar.line ? '' : towards(toClock(bar.bus));
  if (bar.slack === 0) return { which, before: exact, number: '', after: '' };
  return { which, ...(bar.slack > 0 ? spare : short), number: String(Math.abs(bar.slack)) };
}

/** 带正负号的分钟数：余量刚才变了多少。 */
export function signed(minutes: Minute): string {
  return `${minutes < 0 ? '\u2212' : '+'}${Math.abs(minutes)}`;
}

/** 主界面那一条的小字：哪一班，十次里有几次赶得上。 */
export function oddsText({ line, today, bus, tenths }: BusBar, t: UiText): string {
  const { open, safe, safeNext, lost } = t.bus.bar;
  const [clock, next] = [toClock(line), toClock(bus)];
  switch (today) {
    case 'void':
      return t.bus.line(clock);
    case 'open':
      return open(clock, tenths);
    case 'safe':
      return bus === line ? safe(clock) : safeNext(clock, next, tenths);
    case 'lost':
      return lost(clock, next, tenths);
  }
}

/** 大字的提示文字："最早"是怎么加出来的（slack.ts），是 0 的几项不写。 */
export function earliestSum(now: Minute, { at, parts }: Earliest, t: UiText): string {
  const { sum, items } = t.bus.bar;
  const { clean, walk, rest, restock, back, wait, fine } = parts;
  const written = (Object.entries({ clean, walk, rest, restock, back, wait, fine }) as [keyof SlackParts, Minute][])
    .filter(([, minutes]) => minutes > 0)
    .map(([part, minutes]) => items[part](minutes));
  return sum(toClock(now), written, toClock(at));
}

/** 留言卡的落款。 */
export function noteFrom({ id, deed }: Note, t: UiText): string {
  const { from } = noteTags(id);
  switch (from) {
    case 'desk':
    case 'engineering':
      return t.note.from[from];
    case 'floor':
      return 'floor' in deed ? t.note.from.floor(deed.floor) : t.note.from.room(deed.room);
    case 'room':
      return 'room' in deed ? t.note.from.room(deed.room) : t.note.from.floor(deed.floor);
  }
}

/** 留言卡下面的一句：为哪件事收到的。 */
export function noteWhy(deed: Deed, t: UiText): string {
  const { why } = t.note;
  switch (deed.kind) {
    case 'towels':
      return why.towels(deed.floor, deed.minutes);
    case 'impostor':
      return why.impostor(deed.minutes);
    case 'askedLater':
    case 'shower':
      return why[deed.kind](deed.room, toClock(deed.doneAt));
    case 'vip':
    case 'rush':
      return why[deed.kind](deed.room, toClock(deed.deadline), toClock(deed.doneAt));
    default:
      return why[deed.kind](deed.room, deed.minutes);
  }
}

/** 轨迹图显示切换的三个按钮的字：只看对手的那个写对手的名字。 */
export function shownText(shown: RouteShown, rival: Rival, t: UiText): string {
  switch (shown) {
    case 'both':
      return t.settlement.shownBoth;
    case 'you':
      return t.settlement.shownYou;
    case 'rival':
      return t.settlement.shownRival(sideName(rival, t));
  }
}

/** 轨迹图的无障碍名称，跟着显示哪几条线：两条都看写你和对手，只看你写你，只看对手写对手的名字。 */
export function routeLabelText(shown: RouteShown, rival: Rival, t: UiText): string {
  const label = t.settlement.routeLabel;
  switch (shown) {
    case 'both':
      return label.both(sideName(rival, t));
    case 'you':
      return label.you;
    case 'rival':
      return label.rival(sideName(rival, t));
  }
}

/** 事后看列出的一步的第一行（settlement.ts 的 KeyMoment）：几点开始、你做了什么（didText）、亏几分钟。 */
export function momentText(moment: Segment, params: Params, t: UiText): string {
  return t.settlement.moment(toClock(moment.at), didText(moment, params, t), moment.loss);
}

/**
 * 你这一步做了什么，按段里第一个动作写（语言包的 did 那一组）：打扫按结果分做完、做到 17:00 停下（钟点是
 * params.shift.hardStop）、做到一半客人回来、敲门被拒、到了门口没进去（听到淋浴声、布草不够、来不及敲门）；连着几次等待
 * 合成的一段写等到几点（until）；回应按事件和选的是哪一种（segment.prompt，settlement.ts 的 PromptFact）。
 */
export function didText(segment: Segment, params: Params, t: UiText): string {
  const did = t.settlement.did;
  const { action } = segment;
  switch (action.type) {
    case 'service':
      return serviceText(action.room, segment, params, t);
    case 'restock':
      return did.restock;
    case 'call':
      return did.call;
    case 'break':
      return did.break;
    case 'wait':
      return did.wait(toClock(segment.until));
    case 'finish':
      return did.finish;
    case 'respond':
      return respondText(promptOf(segment), action.option, t);
  }
}

/**
 * 去打扫 room 的那一段做了什么，按结果（segment.outcome）：做完；做到一半停下，17:00 或者客人回来；敲门被拒；到了门口
 * 没进去的三种原因。打扫的结果只有这几种，别的结果是别的动作的，碰上就抛错。
 */
function serviceText(room: RoomId, segment: Segment, params: Params, t: UiText): string {
  const did = t.settlement.did;
  const { outcome } = segment;
  const hardStop = toClock(params.shift.hardStop);
  if (outcome.type === 'cleaned') return did.cleaned(room);
  if (outcome.type === 'interrupted') {
    return outcome.reason === 'guestReturns' ? did.guestBack(room) : did.interrupted(room, hardStop);
  }
  if (outcome.type === 'knockRefused') return did.knocked(room);
  if (outcome.type !== 'turnedBack') throw new Error(`事后看：打扫 ${room} 的结果不会是 ${outcome.type}`);
  switch (outcome.reason) {
    case 'showerNoise':
      return did.shower(room);
    case 'linenShort':
      return did.linenShort(room);
    case 'hardStop':
      return did.tooLate(room, hardStop);
  }
}

/** 回应的那一段开头待回应的事件；没有就抛错（有待回应的事件才能回应，settlement.ts 开头第 6 条）。 */
function promptOf(segment: Segment): PromptFact {
  if (segment.prompt === null) throw new Error('事后看：回应的那一段没有待回应的事件');
  return segment.prompt;
}

/** 你回应 prompt 时选 option 的说法：失物装袋登记（贵重的还打电话报失）、不管；有人请你开门，请对方用自己的房卡、帮对方开门。 */
function respondText(prompt: PromptFact, option: string, t: UiText): string {
  const did = t.settlement.did;
  const proper = choiceIn(prompt, option) === 'proper';
  switch (prompt.event) {
    case 'lostProperty':
      return proper ? did.lostRegister(prompt.room, prompt.valuable) : did.lostIgnore(prompt.room);
    case 'impostor':
      return proper ? did.impostorRefuse(prompt.room) : did.impostorOpen(prompt.room);
  }
}

/**
 * 事后看列出的一步的第二行：全知在这一步开头那时的打算（settlement.ts 的 Advice）。advice.at 就是这一步开始的时刻时
 * 写"那时会"，晚于它（计划开头先等几次）时写"等到几点再"。打算不是打扫（补货、打电话、休息、回应事件）时，再写它接着
 * 去做的那一间（advice.next）；打算本身是打扫就不重复房号。
 */
export function adviceText(moment: Segment, t: UiText): string {
  const { action, at, next } = moment.advice;
  const plan = wouldText(action, moment, t);
  const then = action.type === 'service' ? null : next;
  return at > moment.at ? t.settlement.adviceLater(toClock(at), plan, then) : t.settlement.adviceNow(plan, then);
}

/**
 * 全知打算做的事（语言包的 would 那一组）。全知的打算是它计划里第一个不是等待的动作（settlement.ts），是等待就抛错；
 * 打算是回应时，回应的是这一段开头待回应的事件（moment.prompt），全知总是按规矩做，不是按规矩的选项就抛错。
 */
function wouldText(action: Action, moment: Segment, t: UiText): string {
  const would = t.settlement.would;
  switch (action.type) {
    case 'service':
      return would.service(action.room);
    case 'restock':
      return would.restock;
    case 'call':
      return would.call;
    case 'break':
      return would.break;
    case 'finish':
      return would.finish;
    case 'respond': {
      const prompt = promptOf(moment);
      if (choiceIn(prompt, action.option) !== 'proper') throw new Error('事后看：全知的打算不会是违规或者判负的回应');
      return prompt.event === 'lostProperty' ? would.lostRegister(prompt.valuable) : would.impostorRefuse;
    }
    case 'wait':
      throw new Error('事后看：全知的打算不会是等待');
  }
}

/**
 * 单列的白跑那一句（settlement.ts 的 Refusal：敲门被拒、听到淋浴声）：每一次写几点、去的哪间、亏几分钟（亏 0 分钟怎么说
 * 由语言包定），按传进来的顺序（settlement.ts 已按时刻排好）连成一句；里面有听到淋浴声的，说法从"敲门被拒"换成"白跑"。
 * 一次都没有时为 null。
 */
export function refusalsText(refusals: readonly Refusal[], t: UiText): string | null {
  if (refusals.length === 0) return null;
  const text = t.settlement;
  const items = refusals.map(({ at, room, loss, cause }) =>
    cause === 'showerNoise' ? text.showerTrip(toClock(at), room, loss) : text.refusal(toClock(at), room, loss),
  );
  return text.refusals(items, refusals.some((refusal) => refusal.cause === 'showerNoise'));
}

/** 违规的班次在结论下面那一句（settlement.ts 的 violations，按时刻）：每一次几点、哪间房、省了几分钟；没违规为 null。 */
export function violationsText(violations: readonly Violation[], t: UiText): string | null {
  if (violations.length === 0) return null;
  const text = t.settlement;
  return text.violations(violations.map(({ at, room, event, saved }) => text.violation[event](toClock(at), room, saved)));
}

/** 判负的班次在结论下面那一句（settlement.ts 的 Failure）：几点、在哪间房做完出门时帮人开了门，班次就此结束。 */
export function failureText(failure: Failure, t: UiText): string {
  return t.settlement.failure(toClock(failure.at), failure.room);
}

/**
 * 房里多乱那一句的界线（分钟）：实际要打扫的分钟数减按线索估的，四舍五入以后比它多才说乱，比它的相反数少才说整洁，
 * 不然说差不多。只管界面上怎么说，不是玩法数值，不放 params。
 */
export const MESS_LUCK_SLACK = 2;

/**
 * 事后看那一块最后一句，这一班房里多乱（settlement.ts 的 MessLuck）：d 是 actual 减 expected 四舍五入（Math.round）；
 * d 大于 MESS_LUCK_SLACK 写多打扫 d 分钟，小于 -MESS_LUCK_SLACK 写少打扫 -d 分钟，否则写差不多。
 */
export function messLuckText(mess: MessLuck, t: UiText): string {
  const d = Math.round(mess.actual - mess.expected);
  if (d > MESS_LUCK_SLACK) return t.settlement.messier(d);
  if (d < -MESS_LUCK_SLACK) return t.settlement.tidier(-d);
  return t.settlement.messAsUsual;
}

/** 成绩表里一类罚时的一格的两行：一共罚多少分钟、罚在哪几间。 */
export interface PenaltyCell {
  readonly total: string;
  readonly rooms: string;
}

/**
 * 成绩表里一类罚时的一格：罚过就给两行，第一行是 score.penalties 的这一类，第二行是房号（score 逐间探测出的
 * penaltyRooms）；没罚过为 null，格子写 noPenalty。
 */
export function penaltyCell(card: ScoreCard, kind: PenaltyKind, t: UiText): PenaltyCell | null {
  const rooms = card.penaltyRooms[kind];
  if (rooms.length === 0) return null;
  return { total: t.settlement.penalty(card.score.penalties[kind]), rooms: t.settlement.penaltyRooms(rooms) };
}

/** 强制下班时还完车那一格后面的说明（钟点是 params.shift.hardStop）；不是强制下班为 null。 */
export function forcedNote(card: ScoreCard, params: Params, t: UiText): string | null {
  return card.forced ? t.settlement.forced(toClock(params.shift.hardStop)) : null;
}

/**
 * 打扫的结的提示文字（route.ts 的 KnotMark）：做完的用 knotTitle，回来接着做完的用 resumedTitle，到下班也没做完的用
 * unfinishedTitle；到门口和做完（停下）的时刻换成钟点。
 */
export function knotTitle(knot: KnotMark, side: RouteSide, t: UiText): string {
  const who = sideName(side, t);
  const from = toClock(knot.start);
  const to = toClock(knot.end);
  if (knot.ending === 'unfinished') return t.settlement.unfinishedTitle(who, knot.room, from, to, knot.resumed);
  return (knot.resumed ? t.settlement.resumedTitle : t.settlement.knotTitle)(who, knot.room, from, to);
}

/** 白跑的叉的提示文字（route.ts 的 CrossMark）：谁、几点到门口、哪间房，按原因各一句；来不及敲门的写 17:00（params）。 */
export function crossTitle(cross: CrossMark, side: RouteSide, params: Params, t: UiText): string {
  const who = sideName(side, t);
  const clock = toClock(cross.at);
  const titles = t.settlement.crossTitle;
  switch (cross.cause) {
    case 'knockRefused':
      return titles.knockRefused(who, cross.room, clock);
    case 'showerNoise':
      return titles.showerNoise(who, cross.room, clock);
    case 'linenShort':
      return titles.linenShort(who, cross.room, clock);
    case 'hardStop':
      return titles.hardStop(who, cross.room, clock, toClock(params.shift.hardStop));
  }
}

/** 白跑的原因在图例里的说法：敲门被拒、听到淋浴声、布草不够、来不及敲门。 */
export function crossCauseText(cause: CrossCause, t: UiText): string {
  return t.settlement.crossCause[cause];
}

/** 轨迹图一角的章：违规、判负。 */
export function stampText(stamp: RouteStamp, t: UiText): string {
  return t.settlement.stamp[stamp];
}

/** 等待圆点的提示文字：谁在这个门位一共等了多少分钟。 */
export function waitTitle(wait: WaitMark, side: RouteSide, t: UiText): string {
  return t.settlement.waitTitle(sideName(side, t), wait.minutes);
}

/** 一档的说明（首页选难度那一组，链接定好的这一班也写）：布草车几份、几间贵宾、客人出门晚几分钟、开工时在房里的是不是更多。 */
export function tierNote(params: Params, t: UiText): string {
  return t.home.tierNote(
    params.cart.capacity,
    params.vipDeadlines.length,
    params.guests.leaveDelay,
    params.guests.inRoomBoost > 0,
  );
}

/** 首页表头的一格：标题、格子里写的，写的是不是钟点（钟点用等宽字）。 */
export interface HomeFact {
  readonly term: string;
  readonly text: string;
  readonly clock: boolean;
}

/** 首页表头的四格，按这个顺序：楼层、房间（一共几间）、接班（开工的钟点）、下班（今天要赶的那班车）。数字从 params 取。 */
export function homeFacts(params: Params, line: Minute, t: UiText): readonly HomeFact[] {
  const { floors, rooms, clockIn, clockOut } = t.home.facts;
  const layout = params.layout.floors;
  const count = layout.reduce((sum, floor) => sum + floor.rooms.length, 0);
  return [
    { term: floors.term, text: floors.text(layout.map((floor) => floor.floor)), clock: false },
    { term: rooms.term, text: rooms.text(count), clock: false },
    { term: clockIn.term, text: clockIn.text(toClock(0)), clock: true },
    { term: clockOut.term, text: clockOut.text(toClock(line)), clock: false },
  ];
}

/** "一班的时间"里小旗上钟点下面的字。 */
export function flagText(kind: FlagKind, t: UiText): string {
  switch (kind) {
    case 'start':
      return t.guide.start;
    case 'lateCheckout':
      return t.guide.lateCheckout;
    case 'vip':
      return t.guide.vip;
    case 'bus':
      return t.guide.bus;
    case 'hardStop':
      return t.guide.hardStop;
  }
}

/** 竖的时间表里一件事的字，钟点写在左边。 */
export function entryText(kind: EntryKind, params: Params, t: UiText): string {
  switch (kind) {
    case 'start':
      return t.guide.start;
    case 'restFrom':
      return t.guide.restFrom(params.shift.breakMinutes);
    case 'liftFrom':
      return t.guide.liftFrom;
    case 'lateCheckout':
      return t.guide.lateCheckoutLong;
    case 'vip':
      return t.guide.vip;
    case 'liftTo':
      return t.guide.liftTo;
    case 'breakLatest':
      return t.guide.breakLatest;
    case 'bus':
      return t.guide.busLong;
    case 'hardStop':
      return t.guide.hardStop;
  }
}

/** "三种房间"里一种房的那一句：怎么进，打扫几分钟，用几份布草。数字都从 params 取。 */
export function guideRoomText(kind: RoomKind, params: Params, t: UiText): string {
  switch (kind) {
    case 'departure': {
      const range = cleaningRange('departure', params);
      return t.guide.departure(
        params.callMinutes,
        toClock(params.checkout.lateCheckout.at),
        range.min,
        range.max,
        params.rooms.departure.linen,
      );
    }
    case 'stayover': {
      const range = cleaningRange('stayover', params);
      return t.guide.stayover(params.knockRefusedMinutes, range.min, range.max, params.rooms.stayover.linen);
    }
    case 'dnd':
      return t.guide.dnd;
  }
}

/** 房里乱不乱四档的词（outline.ts 的 MessLean）。 */
export function messLeanText(lean: MessLean, t: UiText): string {
  switch (lean) {
    case 'tidier':
      return t.guide.messLean.tidier;
    case 'usual':
      return t.guide.messLean.usual;
    case 'messier':
      return t.guide.messLean.messier;
    case 'messy':
      return t.guide.messLean.messy;
  }
}

/**
 * 续住房一种线索的那一句：开工时在房里的百分数，在房里的客人几点出门（时段的头不晚于开工时只说几点以前，传 null），
 * 房里乱不乱。
 */
export function stayClueText(hint: StayClueHint, t: UiText): string {
  const from = hint.leave.from <= 0 ? null : toClock(hint.leave.from);
  return t.guide.stayClue(hint.inRoom, from, toClock(hint.leave.to), messLeanText(hint.mess, t));
}

/**
 * "三种房间"里一种房那句话下面的客人类型，一种一行，按 outline.ts 的 clueHints 的顺序：term 是线索的名字（任务单上的写法），
 * text 是那一句。退房房只说乱不乱；续住房还说开工时在不在、几点出门（stayClueText）；请勿打扰房没有（它写一句同续住房）。
 */
export function clueLines(
  kind: RoomKind,
  params: Params,
  t: UiText,
): readonly { readonly term: string; readonly text: string }[] {
  const hints = clueHints(params);
  switch (kind) {
    case 'departure':
      return hints.departure.map((hint) => ({
        term: t.clue[hint.clue],
        text: t.guide.departureClue(messLeanText(hint.mess, t)),
      }));
    case 'stayover':
      return hints.stay.map((hint) => ({ term: t.clue[hint.clue], text: stayClueText(hint, t) }));
    case 'dnd':
      return [];
  }
}

/**
 * "怎么玩"最后那几行规矩，按语言包里的顺序：赶车、余量、打扫、布草、走路、服务间、意外（发生了才知道，要你选的两种抢快的记违规、
 * 判负）、成绩（三类罚时）、预览（按不出意外算）、操作。
 */
export function guideNotes(params: Params, t: UiText): readonly { readonly term: string; readonly text: string }[] {
  const text = t.guide;
  const { vipLate, rushLate, unfinished } = params.penalties;
  const { every, card } = params.bus;
  return [
    { term: text.catching.term, text: text.catching.text(every, card.rounds, card.need) },
    { term: text.spare.term, text: text.spare.text() },
    { term: text.cleaning.term, text: text.cleaning.text() },
    { term: text.linen.term, text: text.linen.text(params.cart.capacity, params.cart.restockMinutes) },
    { term: text.walking.term, text: text.walking.text(params.layout.liftMinutes) },
    { term: text.servicePoint.term, text: text.servicePoint.text(params.layout.servicePoint.floor) },
    { term: text.events.term, text: text.events.text() },
    { term: text.score.term, text: text.score.text(vipLate, rushLate, unfinished) },
    { term: text.previews.term, text: text.previews.text() },
    { term: text.controls.term, text: text.controls.text() },
  ];
}

/** 回放里的"谁"：你、对手的名字、两边都。 */
function replayWho(who: ReplayWho, rival: Rival, t: UiText): string {
  if (who === 'both') return t.replay.both;
  return sideName(who === 'you' ? 'you' : rival, t);
}

/** 一步做什么，接在"先""上一局"这些后面。 */
function deedText(deed: ReplayDeed, t: UiText): string {
  return deed.type === 'service' ? t.replay.deed.service(deed.room) : t.replay.deed[deed.type];
}

/** 回放里说的一句话（replay.ts 的 ReplayLine），不带钟点。 */
export function replayLineText(line: ReplayLine, rival: Rival, t: UiText): string {
  const text = t.replay.line;
  switch (line.kind) {
    case 'start':
      return text.start(deedText(line.you, t), sideName(rival, t), line.rival === null ? null : deedText(line.rival, t));
    case 'split':
      return text.split(deedText(line.you, t), sideName(rival, t), deedText(line.rival, t));
    case 'onTime':
      return text.onTime(replayWho(line.who, rival, t), line.room, line.deadline, line.spare, line.spare <= BARELY);
    case 'late':
      return text.late(replayWho(line.who, rival, t), line.room, line.deadline, line.minutes);
    case 'ahead':
      return text.ahead(replayWho(line.who, rival, t));
    case 'level':
      return text.level(replayWho(line.who, rival, t));
    case 'bus':
      return text.bus(toClock(line.line), line.spare, line.left);
    case 'gone':
      return text.gone;
    case 'wasted':
      return text.wasted[line.cause](replayWho(line.who, rival, t), line.room);
    case 'waited':
      return text.waited(replayWho(line.who, rival, t), line.minutes);
    case 'last':
      return line.who === 'both' ? text.lastTogether : text.last(replayWho(line.who, rival, t), line.also);
  }
}

/** 回放走到 minute 时两边比的那一句：同时开工、多做几间少做几间、谁先下班了。放完以后由结算页写早晚。 */
export function raceText(race: Race, minute: number, rival: Rival, t: UiText): string {
  const name = sideName(rival, t);
  if (minute <= 0) return t.replay.together;
  if (minute >= race.you.back && minute < race.rival.back) return t.replay.youBack(name);
  if (minute >= race.rival.back && minute < race.you.back) return t.replay.rivalBack(name);
  const gap = doneBy(race.you, minute) - doneBy(race.rival, minute);
  if (gap === 0) return t.replay.level;
  return gap > 0 ? t.replay.ahead(name, gap) : t.replay.behind(name, -gap);
}

/** 考勤卡一格的结果：赶上（早一班以上的写早几班）、差几分钟、违规、判负。 */
export function punchText(punch: Punch, params: Params, t: UiText): string {
  const { line, stamp, finish } = punch;
  switch (stamp) {
    case 'caught': {
      const early = Math.floor((line - (finish ?? line)) / params.bus.every);
      return early > 0 ? t.card.early(early) : t.card.caught;
    }
    case 'missed':
      return t.card.missedBy((finish ?? line) - line);
    case 'violation':
      return t.card.violation;
    case 'failed':
      return t.card.failed;
  }
}

/** 考勤卡表下那一句：几比几，差几班；过了、没过的写下一张紧一点、松一点还是照旧。一格都没打时为 null。 */
export function tallyText(card: Card, params: Params, t: UiText): string | null {
  if (card.punches.length === 0) return null;
  const { caught, missed } = cardScore(card);
  const verdict = cardVerdict(card, params);
  if (verdict === 'open') return t.card.tally(caught, missed, params.bus.card.need);
  const same = nextPace(card, params) === card.pace;
  return verdict === 'passed'
    ? t.card.passed(caught, missed, same ? 'same' : 'tighter')
    : t.card.lost(caught, missed, same ? 'same' : 'looser');
}

/** 考勤卡的规则那一句。 */
export function cardRule(card: Card, params: Params, t: UiText): string {
  const { rounds, need } = params.bus.card;
  return t.card.rule(rounds, need, Math.round(params.bus.share[card.pace] * 10));
}

/** 和上一局比的几句（compare.ts）：早晚，差在哪几项，从哪一步起不一样；一步都没变时只有一句。 */
export function compareLines(comparison: Comparison, t: UiText): string[] {
  const { diff, parts, split } = comparison;
  if (split === null) return [t.compare.same];
  const lines = [diff === 0 ? t.compare.even : t.compare.versus(diff < 0, Math.abs(diff))];
  if (parts.length > 0) {
    lines.push(
      t.compare.parts(
        parts.map(({ part, minutes }) =>
          minutes > 0 ? t.compare.more(t.compare.part[part], minutes) : t.compare.less(t.compare.part[part], -minutes),
        ),
      ),
    );
  }
  lines.push(t.compare.split(split.step, toClock(split.at), compareDeedText(split.last, t), compareDeedText(split.now, t)));
  return lines;
}

function compareDeedText(deed: CompareDeed, t: UiText): string {
  if (deed.type === 'respond') return t.compare.respond(deed.proper);
  return deed.type === 'wait' ? t.compare.waited(deed.minutes) : deedText(deed, t);
}
