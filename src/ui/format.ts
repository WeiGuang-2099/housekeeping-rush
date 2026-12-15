/**
 * 把界面的编号写成文字：rooms.ts 的已知信息和方块说明、引擎的非法动作原因、preview.ts 的预览、房间描述的编号、
 * 动作栏里上一个动作的结果、CopyLink.tsx 复制链接和复制挑战的结果、结算页（settlement.ts 的结论、成绩单、遗憾值、事后看
 * 和房里多乱，route.ts 的三边、对手、显示切换和三种记号），本机成绩（records.ts：结算页"你的记录"、首页的上次成绩）和
 * 复制挑战的那段话，按编号从语言包取文案，时刻用 clock.ts 换成钟点，分钟数从 params 读。
 * 不是组件，不调用 useText，文案表 t 由调用它的组件传进来（组件经 useText() 从 context 取当前语言的表）。每个 switch 都
 * 列全编号，漏写一个就过不了类型检查。
 */

import { isDescriptionId, type LinkText, type UiText } from '../content';
import {
  recall,
  toClock,
  type Action,
  type IllegalReason,
  type Minute,
  type Params,
  type Recall,
  type RoomKind,
  type Tier,
  type View,
} from '../engine';
import type { CopyKind, CopyNote } from './CopyLink';
import { cleaningRange, clueHints, type EntryKind, type FlagKind, type MessLean, type StayClueHint } from './outline';
import { previewAction, type ActionPlan, type DeadlineCheck } from './preview';
import {
  justCalled,
  justDoneAll,
  justNoticed,
  justOpened,
  justRefused,
  justRestocked,
  justRested,
  justVipInTime,
  resultKinds,
  splitHung,
  type ResultKind,
  type RoomFact,
  type RoomInfo,
  type RoomTag,
} from './rooms';
import type { BestPlay, HomeRecord, PlayOutcome, PlayResult } from './records';
import type { CrossMark, KnotMark, Rival, RouteShown, Side, WaitMark } from './route';
import { verdictOf, type MessLuck, type PenaltyKind, type Refusal, type ScoreCard, type Segment, type Verdict } from './settlement';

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
      return text.comeBack(toClock(fact.at));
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
 * 动作栏没选动作时写在提示位置上的几句：上一个动作的结果，只看最后一条日志（rooms.ts 文件开头第 6、7 条），哪几句、
 * 按什么先后照 rooms.ts 的 resultKinds：
 * 1. 动作本身的结果，最多一句：开门打扫了一间有描述的房间写开门看到（openedText，没有描述就不写）；敲门被拒写客人说
 *    几点以后再来；打给主管写这次新报的已退房间和已摘牌的请勿打扰房，什么都没报也写一句；补完货写几点补完、车里几份；
 *    休息写几点休息完。等待、收工还车没有这一句。
 * 2. 刚做完一间贵宾房、赶上了时限（justVipInTime），写比时限早几分钟。
 * 3. 刚做完最后一间能做的房间（justDoneAll），写都做完了；剩下的请勿打扰房分两样列出来，还不知道摘牌的和今天不会摘牌了的
 *    （和收工预览一样按 splitHung 分），后面接收工的样子（backText）。
 * 4. 这一步在门口看到摘了牌的请勿打扰房（justNoticed），有就写一句；哪种动作都可能有。看到的房间摘了牌、还没做，
 *    就还有能做的房间，所以第 3、4 句不会一起出现，最多三句。
 * 开工时（没有日志）是空的。班次结束以后动作栏只写几点还完车（ActionBar.tsx），不用这里的结果。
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

/** 预览的标题：要做的是什么动作。 */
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
      // 阶段 0 没有事件，界面上没有回应的控件。
      throw new Error('预览：回应事件要到阶段 2 才有');
  }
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
 * 打电话是几点挂断；等待是等几分钟、到几点。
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

/** 复制挑战要的：这一班的档、这一次的成绩，和这是第几次玩完这一班（还没记下时为 null，当第一次写）。 */
export interface ChallengeFacts {
  readonly tier: Tier;
  readonly result: PlayResult;
  readonly play: number | null;
}

/** 复制挑战的那段话（docs/DESIGN.md 技术架构的"本机成绩"）：和新手、全知比的两个半句同结算页，链接放在最后。 */
export function challengeText(facts: ChallengeFacts, href: string, t: UiText): string {
  const { result } = facts;
  return t.challenge.text(
    t.tier[facts.tier],
    toClock(result.finish),
    verdictText(verdictOf(result.lead), t),
    regretText(result.regret, t),
    facts.play ?? 1,
    href,
  );
}

/**
 * 结算页"你的记录"那一块的几句（records.ts 的 PlayOutcome）：第一次玩完写这次算数（以前有别的版本的记录时换成改过以后
 * 第一次，那时的成绩不拿来比；stale 只和第一次一起出现）；第几次写练习、算数的第一次，再和这一次以前最好的一次比。
 * 最后那一句小字另由 recordNote 给。
 */
export function recordLines(outcome: PlayOutcome, t: UiText): string[] {
  const text = t.records;
  if (outcome.play === 1) return [outcome.stale ? text.staleFirst : text.firstPlay];
  const lines = [text.practice(outcome.play, toClock(outcome.first.finish))];
  if (outcome.previousBest !== null) lines.push(bestText(outcome.result.finish, outcome.previousBest, t));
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

/** 首页的上次成绩写成一句（records.ts 的 HomeRecord）：这一班你玩过几次，只在旧版本玩过，或者上次玩完的那一班。 */
export function homeRecordText(record: HomeRecord, t: UiText): string {
  switch (record.kind) {
    case 'shift':
      return t.records.homeShift(record.plays, toClock(record.first.finish), toClock(record.best.finish));
    case 'stale':
      return t.records.homeStale;
    case 'last':
      return t.records.homeLast(
        t.tier[record.tier],
        toClock(record.last.finish),
        verdictText(verdictOf(record.last.lead), t),
        regretText(record.last.regret, t),
      );
  }
}

/** 结算页里三边的名字：你、新手、全知。成绩表的列名，对手切换的按钮，图例和提示文字里的"谁"。 */
export function sideName(side: Side, t: UiText): string {
  switch (side) {
    case 'you':
      return t.settlement.you;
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

/** 和新手比的结论写成一句：早几分钟、晚几分钟、一样。 */
export function verdictText(verdict: Verdict, t: UiText): string {
  switch (verdict.code) {
    case 'ahead':
      return t.settlement.ahead(verdict.minutes);
    case 'behind':
      return t.settlement.behind(verdict.minutes);
    case 'even':
      return t.settlement.even;
  }
}

/** 轨迹图显示切换的三个按钮的字：只看对手的那个写对手（新手或全知）的名字。 */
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

/** 轨迹图的无障碍名称，跟着显示哪几条线：两条都看写你和对手，只看你写你，只看对手写对手（新手或全知）的名字。 */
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
 * params.shift.hardStop）、敲门被拒；连着几次等待合成的一段写等到几点（until）。
 */
export function didText(segment: Segment, params: Params, t: UiText): string {
  const did = t.settlement.did;
  const { action } = segment;
  switch (action.type) {
    case 'service':
      if (segment.outcome === 'interrupted') return did.interrupted(action.room, toClock(params.shift.hardStop));
      if (segment.outcome === 'knockRefused') return did.knocked(action.room);
      return did.cleaned(action.room);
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
      return did.respond;
  }
}

/**
 * 事后看列出的一步的第二行：全知在这一步开头那时的打算（settlement.ts 的 Advice）。advice.at 就是这一步开始的时刻时
 * 写"那时会"，晚于它（计划开头先等几次）时写"等到几点再"。打算不是打扫（补货、打电话、休息）时，再写它接着去做的
 * 那一间（advice.next）；打算本身是打扫就不重复房号。
 */
export function adviceText(moment: Segment, t: UiText): string {
  const { action, at, next } = moment.advice;
  const plan = wouldText(action, t);
  const then = action.type === 'service' ? null : next;
  return at > moment.at ? t.settlement.adviceLater(toClock(at), plan, then) : t.settlement.adviceNow(plan, then);
}

/** 全知打算做的事（语言包的 would 那一组）。全知的打算是它计划里第一个不是等待的动作（settlement.ts），是等待就抛错。 */
function wouldText(action: Action, t: UiText): string {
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
    case 'respond':
      return would.respond;
    case 'wait':
      throw new Error('事后看：全知的打算不会是等待');
  }
}

/**
 * 敲门被拒单列的那一句：每一次写几点、敲的哪间、亏几分钟（亏 0 分钟怎么说由语言包定），按传进来的顺序（settlement.ts
 * 已按时刻排好）连成一句。一次都没被拒时为 null。
 */
export function refusalsText(refusals: readonly Refusal[], t: UiText): string | null {
  if (refusals.length === 0) return null;
  return t.settlement.refusals(refusals.map((refusal) => t.settlement.refusal(toClock(refusal.at), refusal.room, refusal.loss)));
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

/** 打扫的结的提示文字：做到 17:00 停下的用 cutTitle，其余用 knotTitle；到门口和结束的时刻换成钟点。 */
export function knotTitle(knot: KnotMark, side: Side, t: UiText): string {
  const who = sideName(side, t);
  const title = knot.cut ? t.settlement.cutTitle : t.settlement.knotTitle;
  return title(who, knot.room, toClock(knot.start), toClock(knot.end));
}

/** 敲门被拒的叉的提示文字：谁、几点到门口、哪间房。 */
export function crossTitle(cross: CrossMark, side: Side, t: UiText): string {
  return t.settlement.crossTitle(sideName(side, t), cross.room, toClock(cross.at));
}

/** 等待圆点的提示文字：谁在这个门位一共等了多少分钟。 */
export function waitTitle(wait: WaitMark, side: Side, t: UiText): string {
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

/** 首页表头的四格，按这个顺序：楼层、房间（一共几间）、接班（开工的钟点）、下班。数字从 params 取。 */
export function homeFacts(params: Params, t: UiText): readonly HomeFact[] {
  const { floors, rooms, clockIn, clockOut } = t.home.facts;
  const layout = params.layout.floors;
  const count = layout.reduce((sum, floor) => sum + floor.rooms.length, 0);
  return [
    { term: floors.term, text: floors.text(layout.map((floor) => floor.floor)), clock: false },
    { term: rooms.term, text: rooms.text(count), clock: false },
    { term: clockIn.term, text: clockIn.text(toClock(0)), clock: true },
    { term: clockOut.term, text: clockOut.text(), clock: false },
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
    case 'targetFinish':
      return t.guide.targetFinish;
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
    case 'targetFinish':
      return t.guide.targetFinish;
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

/** "怎么玩"最后那几行规矩，按语言包里的顺序：打扫、布草、走路、服务间、成绩、操作。 */
export function guideNotes(params: Params, t: UiText): readonly { readonly term: string; readonly text: string }[] {
  const text = t.guide;
  return [
    { term: text.cleaning.term, text: text.cleaning.text() },
    { term: text.linen.term, text: text.linen.text(params.cart.capacity, params.cart.restockMinutes) },
    { term: text.walking.term, text: text.walking.text(params.layout.liftMinutes) },
    { term: text.servicePoint.term, text: text.servicePoint.text(params.layout.servicePoint.floor) },
    { term: text.score.term, text: text.score.text(params.penalties.vipLate, params.penalties.unfinished) },
    { term: text.controls.term, text: text.controls.text() },
  ];
}
