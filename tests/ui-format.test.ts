/**
 * 编号写成文字（src/ui/format.ts）的单元测试：每个编号取的是语言包里对应的那一句，数据原样传进去，时刻换成钟点。
 *
 * 1. 主界面：已知信息、方块说明、非法动作的 21 个原因、预览的标题和几句代价（含之后只能休息、休息的规矩、已经在服务间时休息
 *    不写步行、收工时还不知道摘牌的请勿打扰房）、房间描述和动作栏里上一个动作的结果（开门看到、敲门被拒、主管报了什么、补完货、
 *    休息完，以及跟在后面的在门口看到的摘牌）。
 * 2. 复制：两种按钮的字和提示；复制挑战的那段话：赶的是哪班车、赶没赶上（四种章各一句），几颗星和违规，和老手、全知比的几种
 *    说法，第一次和练习，判负，链接放在最后。
 * 3. 本机成绩：结算页"你的记录"的几句（第一次、练习时和以前最好的一次比的三种、旧版本、存没存下）和首页的上次成绩。
 * 4. 结算页：五边的名字、和对手比的结论、遗憾值、几颗星凭什么和再早几分钟、两本账、罚过时的说明、章后面和下面的句子、显示切换
 *    （只看对手的那个跟着对手换）、罚时的格子、强制下班的说明、三种记号的提示文字、事后看（每一步的两行，敲门被拒那一句）和房里
 *    多乱那一句（MESS_LUCK_SLACK 两侧和四舍五入的边界）；回放里说的话和两边比的那一句；和上一局比的几句。
 * 5. 首页和"怎么玩"用的几个函数，这里只查取的是哪一条、数从参数读；中文的样子在 tests/ui-home.test.tsx。
 *
 * 考勤卡和留言卡的句子在 tests/ui-cards-render.test.tsx，主界面贴顶那一条的句子在 BusBar 的测试里，要回应的事件在
 * tests/ui-events.test.tsx。语言包用中文的表（src/content/zh/ui.ts），预期的文字也从表里取，不在测试里另写一份句子（只有几处
 * 钉住中文的样子）。最后用测试语言包（tests/helpers/language.tsx）再调一遍：文字全都取自传进来的表，结果里没有中文。
 */

import { describe, expect, it } from 'vitest';
import type { UiText } from '../src/content';
import { zhUi as t } from '../src/content/zh/ui';
import {
  initial,
  observe,
  PARAMS,
  recall,
  toClock,
  type Action,
  type Clue,
  type IllegalReason,
  type IllegalReasonCode,
  type Params,
  type RoomId,
  type State,
  type View,
  type World,
} from '../src/engine';
import type { BusResult } from '../src/ui/bus';
import { FIRST_CARD } from '../src/ui/card';
import { COMPARE_PARTS, type CompareDeed, type Comparison } from '../src/ui/compare';
import {
  accountsText,
  actionTitle,
  adviceText,
  busText,
  cannotText,
  challengeText,
  clueLines,
  compareLines,
  copyLabel,
  copyNoteText,
  crossCauseText,
  crossTitle,
  descriptionText,
  didText,
  entryText,
  factText,
  failureText,
  flagText,
  forcedNote,
  guideNotes,
  guideRoomText,
  homeFacts,
  homeRecordText,
  illegalText,
  knotTitle,
  MESS_LUCK_SLACK,
  messLeanText,
  messLuckText,
  momentText,
  openedText,
  penalisedText,
  penaltyCell,
  planLines,
  playText,
  previewTitle,
  raceText,
  recordLines,
  recordNote,
  refusalsText,
  regretText,
  replayLineText,
  resultLines,
  roomSummary,
  routeLabelText,
  shownText,
  sideName,
  stampNote,
  stampText,
  starLines,
  stayClueText,
  tagText,
  tierNote,
  verdictText,
  versusText,
  violationsText,
  waitTitle,
} from '../src/ui/format';
import { ENTRY_ORDER } from '../src/ui/outline';
import { previewAction, type ActionPlan } from '../src/ui/preview';
import type { BestPlay, PlayOutcome, PlayResult, ScoredPlay } from '../src/ui/records';
import type { Race, ReplayDeed, ReplayLine, ReplaySide } from '../src/ui/replay';
import { roomInfos, type RoomFact, type RoomInfo, type RoomTag } from '../src/ui/rooms';
import { RIVALS, type Rival } from '../src/ui/route';
import type { FailedSettlement, MessLuck, PromptFact, ScoreCard, ScoredSettlement, Segment, StarRating } from '../src/ui/settlement';
import { act, errorOf, last, play, waitUntil } from './helpers/drive';
import { TEST_UI } from './helpers/language';
import { ODD_PARAMS } from './helpers/params';
import { chineseIn } from './helpers/source';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover } from './helpers/world';

const CLUES: readonly Clue[] = ['business', 'tourist', 'family', 'longStay', 'oneNight', 'threeNightsPlus', 'partyOrFamily'];

/** resultLines 每一句的文字，按先后。每一句是哪一句（kind）另在"resultLines：每一句是哪一句"里查。 */
function resultTexts(view: View, params: Params, ui: UiText): string[] {
  return resultLines(view, params, ui).map((line) => line.text);
}

describe('factText', () => {
  it('每个编号取对应的那一句', () => {
    const cases: readonly (readonly [RoomFact, string])[] = [
      [{ code: 'vip', deadline: 270, overdue: false }, t.taskSheet.vip('13:00', false)],
      [{ code: 'vip', deadline: 270, overdue: true }, t.taskSheet.vip('13:00', true)],
      [{ code: 'rush', deadline: 315, overdue: false }, t.taskSheet.rush('13:45', false)],
      [{ code: 'rush', deadline: 315, overdue: true }, t.taskSheet.rush('13:45', true)],
      [{ code: 'lateCheckout', at: 210 }, t.taskSheet.lateCheckout('12:00')],
      [{ code: 'lateCheckout', at: 240 }, t.taskSheet.lateCheckout('12:30')],
      [{ code: 'departed' }, t.taskSheet.departed],
      [{ code: 'notDeparted' }, t.taskSheet.notDeparted],
      [{ code: 'comeBack', at: 165, cause: 'refused' }, t.taskSheet.comeBack.refused('11:15')],
      [{ code: 'comeBack', at: 165, cause: 'shower' }, t.taskSheet.comeBack.shower('11:15')],
      [{ code: 'comeBack', at: 165, cause: 'guestBack' }, t.taskSheet.comeBack.guestBack('11:15')],
      [{ code: 'notKnocked' }, t.taskSheet.notKnocked],
      [{ code: 'stillHung', confirmedAt: 317 }, t.taskSheet.stillHung('13:47')],
      [{ code: 'stillHung', confirmedAt: null }, t.taskSheet.neverConfirmed],
      [{ code: 'hungForGood', confirmedAt: 329 }, t.taskSheet.hungForGood('13:59')],
      [{ code: 'lifted' }, t.taskSheet.lifted],
      [{ code: 'mess', level: 'tidy', minutes: 12 }, t.taskSheet.mess(t.mess.tidy, 12)],
      [{ code: 'mess', level: 'normal', minutes: 30 }, t.taskSheet.mess(t.mess.normal, 30)],
      [{ code: 'mess', level: 'disaster', minutes: 48 }, t.taskSheet.mess(t.mess.disaster, 48)],
      [{ code: 'workDone', minutes: 39, total: 48 }, t.taskSheet.workDone(39, 48)],
      [{ code: 'done', at: 132 }, t.taskSheet.done('10:42')],
      [{ code: 'maintenance' }, t.taskSheet.maintenance],
      [{ code: 'lostRegistered' }, t.taskSheet.lostRegistered],
      [{ code: 'lostIgnored' }, t.taskSheet.lostIgnored],
    ];
    for (const [fact, expected] of cases) expect(factText(fact, t), JSON.stringify(fact)).toBe(expected);
    // 回来时间的三种原因说法各不相同，钉住中文的样子（2026-12-19 事件的界面第 3 条）。
    expect(t.taskSheet.comeBack.refused('09:32')).toBe('客人说 09:32 以后再来');
    expect(t.taskSheet.comeBack.shower('09:32')).toBe('听到淋浴声，09:32 以后再来');
    expect(t.taskSheet.comeBack.guestBack('09:32')).toBe('客人回来了，说 09:32 以后再来');
    expect([t.taskSheet.maintenance, t.taskSheet.lostRegistered, t.taskSheet.lostIgnored]).toEqual([
      '报修了',
      '登记了失物',
      '没管失物（违规）',
    ]);
    // 几对容易取反的句子确实不同，上面的对照才有意义。
    expect(t.taskSheet.vip('13:00', true)).not.toBe(t.taskSheet.vip('13:00', false));
    expect(t.taskSheet.departed).not.toBe(t.taskSheet.notDeparted);
    expect(t.taskSheet.hungForGood('13:59')).not.toBe(t.taskSheet.stillHung('13:59'));
    // 钉住中文的样子：确认的钟点写进去，说明今天不会摘牌了。
    expect(t.taskSheet.hungForGood('13:59')).toBe('13:59 确认仍挂牌，今天不会摘牌了');
    // 延迟退房写上客人几点走，钟点取自这条已知信息（不同的钟点写出不同的句子）。
    expect(t.taskSheet.lateCheckout('12:00')).toBe('延迟退房，12:00 退');
    expect(t.taskSheet.lateCheckout('12:30')).not.toBe(t.taskSheet.lateCheckout('12:00'));
    expect(factText({ code: 'lateCheckout', at: 210 }, TEST_UI)).toBe('[taskSheet.lateCheckout 12:00]');
    expect(t.taskSheet.workDone(39, 48)).not.toBe(t.taskSheet.workDone(48, 39));
    expect(new Set(Object.values(t.mess)).size).toBe(3);
  });
});

describe('tagText', () => {
  it('回来时间、贵宾时限、催房时限和每种线索各取对应的那一句', () => {
    const cases: readonly (readonly [RoomTag, string])[] = [
      [{ code: 'later', at: 165 }, t.floorPlan.laterTag('11:15')],
      [{ code: 'vip', deadline: 270 }, t.floorPlan.vipTag('13:00')],
      [{ code: 'rush', deadline: 315 }, t.floorPlan.rushTag('13:45')],
      ...CLUES.map((clue): readonly [RoomTag, string] => [{ code: 'clue', clue }, t.clueShort[clue]]),
    ];
    for (const [tag, expected] of cases) expect(tagText(tag, t), JSON.stringify(tag)).toBe(expected);
    expect(new Set([t.floorPlan.laterTag('11:15'), t.floorPlan.vipTag('11:15'), t.floorPlan.rushTag('11:15')]).size).toBe(3);
    expect(new Set(CLUES.map((clue) => t.clueShort[clue])).size).toBe(CLUES.length);
  });
});

/** world 这一刻某间房的 RoomInfo，和界面一样从 View 推。 */
function infoAt(world: World, state: State, id: RoomId): RoomInfo {
  const view = observe(world, state);
  const info = roomInfos(view, world.params, recall(view, world.params)).find((candidate) => candidate.room.id === id);
  if (info === undefined) throw new Error(`没有 ${id}`);
  return info;
}

describe('roomSummary', () => {
  it('房号、房型全称、线索全称，加上按顺序写成文字的已知信息；没开过门时描述是 null', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270, clue: 'threeNightsPlus' }) });
    const facts = [t.taskSheet.vip(toClock(270), false), t.taskSheet.notDeparted];
    const summary = roomSummary(infoAt(world, initial(world), 1202), t);
    expect(summary).toBe(t.taskSheet.summary(1202, t.kind.departure, t.clue.threeNightsPlus, facts, null));
    // 期望值和被测的是同一个函数，所以另查 null 那一支：没有描述时不换行，也不把 null 写出来。
    expect(summary).not.toContain('\n');
    expect(summary).not.toContain('null');
    // 有描述时就是没有描述的那一句接一个换行再接正文。
    expect(t.taskSheet.summary(1202, t.kind.departure, t.clue.threeNightsPlus, facts, 'X')).toBe(`${summary}\nX`);
  });

  it('开过门以后最后一个参数是这间房的描述；中文在已知信息后面换一行接上它', () => {
    const world = controlledWorld({ 1207: stayover({ descriptionId: 'stayover.business.normal.1' }) });
    const text = t.descriptions['stayover.business.normal.1'].text;
    expect(roomSummary(infoAt(world, initial(world), 1207), t)).not.toContain(text);
    const done = play(world, initial(world), act.service(1207));
    const info = infoAt(world, done, 1207);
    const facts = info.facts.map((fact) => factText(fact, t));
    expect(roomSummary(info, t)).toBe(t.taskSheet.summary(1207, t.kind.stayover, t.clue.business, facts, text));
    expect(roomSummary(info, t).endsWith(`\n${text}`)).toBe(true);
  });
});

describe('descriptionText', () => {
  it('null 给 null；目录里的编号给语言包里的正文；目录里没有的编号（含原型链上的名字）给 null，不把编号当正文', () => {
    expect(descriptionText(null, t)).toBeNull();
    expect(descriptionText('stayover.family.disaster.2', t)).toBe(t.descriptions['stayover.family.disaster.2'].text);
    expect(descriptionText('departure.oneNight.tidy.1', t)).toBe(t.descriptions['departure.oneNight.tidy.1'].text);
    expect(descriptionText('desc-1201', t)).toBeNull();
    expect(descriptionText('toString', t)).toBeNull();
    expect(descriptionText('', t)).toBeNull();
  });
});

describe('openedText', () => {
  const world = controlledWorld({
    1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    1203: stayover({ availableFrom: 100, descriptionId: 'stayover.business.normal.2' }),
    1205: stayover(),
  });
  const viewOf = (state: State) => observe(world, state);

  it('开工、敲门被拒、打电话之后都是 null', () => {
    const start = initial(world);
    expect(openedText(viewOf(start), t)).toBeNull();
    const refused = play(world, start, act.service(1203));
    expect(openedText(viewOf(refused), t)).toBeNull();
    expect(openedText(viewOf(play(world, start, act.call())), t)).toBeNull();
  });

  it('打扫完有描述的房间是"房号 开门看到"加描述；做了下一个动作就没有了；打扫完没有描述的房间也是 null', () => {
    const cleaned = play(world, initial(world), act.service(1207));
    const text = t.descriptions['stayover.business.normal.1'].text;
    const sentence = openedText(viewOf(cleaned), t);
    expect(sentence).toBe(t.preview.opened(1207, text));
    // 房号和正文直接查：句子的模板丢了它们时，上面的期望值也会跟着丢。
    expect(sentence).toContain('1207');
    expect(sentence).toContain(text);
    expect(openedText(viewOf(play(world, cleaned, act.wait(1))), t)).toBeNull();
    expect(openedText(viewOf(play(world, cleaned, act.service(1205))), t)).toBeNull();
  });
});

describe('resultLines：动作栏里上一个动作的结果', () => {
  // 1201 开工前已退，1202 在 50 退房；1305 在 1 摘牌；1203 的客人 100 才出门；1207 有描述。没写到的房间整班不摘牌。
  // 下面这些动作都没走到 13 楼，路上看不到 1305 摘牌，这一步在门口看到的摘牌都是空的，只有动作本身的那一句。
  const world = controlledWorld({
    1201: departure(),
    1202: departure({ availableFrom: 50 }),
    1203: stayover({ availableFrom: 100 }),
    1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    1305: dnd({ dndLiftsAt: 1 }),
  });
  const viewOf = (state: State) => observe(world, state);
  const start = initial(world);

  it('开工（没有日志）、等待之后都是空的', () => {
    expect(resultTexts(viewOf(start), world.params, t)).toEqual([]);
    const waited = play(world, start, act.wait(1));
    expect(last(waited).noticedLifted).toEqual([]);
    expect(resultTexts(viewOf(waited), world.params, t)).toEqual([]);
  });

  it('开门打扫完有描述的房间：就是 openedText 的开门看到', () => {
    const cleaned = play(world, start, act.service(1207));
    expect(last(cleaned).noticedLifted).toEqual([]);
    const opened = openedText(viewOf(cleaned), t);
    if (opened === null) throw new Error('打扫完 1207 应当有开门看到');
    expect(resultTexts(viewOf(cleaned), world.params, t)).toEqual([opened]);
  });

  it('敲门被拒：房号和客人说的回来时间换成钟点；做了下一个动作就没有了', () => {
    const refused = play(world, start, act.service(1203));
    expect(last(refused).outcome).toEqual({ type: 'knockRefused', room: 1203, comeBackAt: 105 });
    expect(resultTexts(viewOf(refused), world.params, t)).toEqual([t.preview.refused(1203, '10:15')]);
    expect(resultTexts(viewOf(play(world, refused, act.wait(1))), world.params, t)).toEqual([]);
  });

  it('打电话：主管这次新报的已退房间和摘牌的请勿打扰房；马上再打一次，没有新的；50 以后再打，只报 1202 已退', () => {
    const first = play(world, start, act.call());
    expect(resultTexts(viewOf(first), world.params, t)).toEqual([t.preview.called([1201], [1305])]);
    const again = play(world, first, act.call());
    expect(resultTexts(viewOf(again), world.params, t)).toEqual([t.preview.called([], [])]);
    const later = play(world, waitUntil(world, again, 50), act.call());
    expect(resultTexts(viewOf(later), world.params, t)).toEqual([t.preview.called([1202], [])]);
    expect(resultTexts(viewOf(play(world, later, act.wait(1))), world.params, t)).toEqual([]);
  });

  it('补货：几点补完（那条日志的 end）、车里几份（View 的 cart）；做了下一个动作就没有了', () => {
    // 开工去 1207（门位 4）：4 到门口，19 做完，车里剩 7 份；走回服务间 4 分钟，补货 5 分钟，28（08:58）补完，车里 8 份。
    const restocked = play(world, start, act.service(1207), act.restock());
    expect(last(restocked)).toMatchObject({ end: 28, outcome: { type: 'restocked' }, noticedLifted: [] });
    expect(resultTexts(viewOf(restocked), world.params, t)).toEqual([t.preview.restocked('08:58', 8)]);
    expect(world.params.cart.capacity).toBe(8);
    expect(resultTexts(viewOf(play(world, restocked, act.wait(1))), world.params, t)).toEqual([]);
    // 份数取的是 View 的 cart：紧档的车装 6 份。
    const tight = controlledWorld({}, { tier: 'tight' });
    expect(resultTexts(observe(tight, play(tight, initial(tight), act.restock())), tight.params, t)).toEqual([
      t.preview.restocked(toClock(tight.params.cart.restockMinutes), 6),
    ]);
  });

  it('休息：几点休息完（那条日志的 end）；做了下一个动作就没有了', () => {
    const rested = play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break());
    expect(resultTexts(viewOf(rested), world.params, t)).toEqual([t.preview.rested('11:00')]);
    expect(resultTexts(viewOf(play(world, rested, act.wait(1))), world.params, t)).toEqual([]);
  });

  it('钉住中文的样子：敲门被拒写客人在房里；主管报的已退和摘牌各一段，房号用顿号连；什么都没报也写一句', () => {
    expect(t.preview.refused(1203, '10:15')).toBe('1203 客人在房里，说 10:15 以后再来');
    expect(t.preview.called([1303, 1206], [1305])).toBe('主管报：1303、1206 已退，1305 已摘牌');
    expect(t.preview.called([1303], [])).toBe('主管报：1303 已退');
    expect(t.preview.called([], [1305])).toBe('主管报：1305 已摘牌');
    expect(t.preview.called([], [])).toBe('主管报：没有新的已退房间，也没有新摘牌的请勿打扰房');
  });

  it('钉住中文的样子：补完货写钟点和车里几份；休息完写钟点；在门口看到的摘牌，房号用顿号连', () => {
    expect(t.preview.restocked('10:39', 8)).toBe('10:39 补完货，车里 8 份');
    expect(t.preview.restocked('10:39', 6)).toBe('10:39 补完货，车里 6 份');
    expect(t.preview.rested('11:04')).toBe('11:04 休息完');
    expect(t.preview.noticed([1207])).toBe('在门口看到 1207 摘牌了');
    expect(t.preview.noticed([1203, 1305])).toBe('在门口看到 1203、1305 摘牌了');
  });
});

describe('resultLines：做完贵宾房赶上时限、做完最后一间能做的房间', () => {
  it('贵宾房赶上了时限：写在开门看到后面，时限换成钟点；晚了不写', () => {
    // 1201 是贵宾退房房，13:00 的时限，开工前已退；1203 留着，做完 1201 还不是最后一间。
    // 开工打电话（2），走到门位 1（3），打扫 30 分钟，33（09:03）做完，比 13:00 早 237 分钟。
    const world = controlledWorld({
      1201: departure({ vipDeadline: 270, descriptionId: 'departure.oneNight.normal.1' }),
      1203: stayover(),
    });
    const view = observe(world, play(world, initial(world), act.call(), act.service(1201)));
    const opened = openedText(view, t);
    if (opened === null) throw new Error('打扫完 1201 应当有开门看到');
    expect(resultTexts(view, world.params, t)).toEqual([opened, t.preview.vipInTime(1201, '13:00', 237)]);
    const late = controlledWorld({ 1201: departure({ vipDeadline: 32 }), 1203: stayover() });
    expect(resultTexts(observe(late, play(late, initial(late), act.call(), act.service(1201))), late.params, t)).toEqual([]);
  });

  it('做完最后一间、还没休息：都做完了，后面接休息过才能收工；14:30 起收工的原因是只能休息，也写这一句', () => {
    const world = controlledWorld({ 1207: stayover() });
    const hung = world.rooms.map((room) => room.id).filter((id) => id !== 1207);
    const early = observe(world, play(world, initial(world), act.service(1207)));
    const earlyFinish = previewAction(early, world.params, act.finish());
    expect(earlyFinish.ok ? null : earlyFinish.reason.code).toBe('breakNotTaken');
    // 08:49 做完，没打过电话，路上看到 12 楼那几间也在 13:59 以前：剩下的都说不准。
    expect(resultTexts(early, world.params, t)).toEqual([t.preview.doneAll(15, hung, [], t.preview.breakFirst)]);
    // 14:30 前 5 分钟才去做 1207：4 分钟到门口，打扫 15 分钟，14:44 做完，已经过了 14:30。路上和门口看到 12 楼那几间时
    // 已过 13:59，今天不会摘牌了；13 楼的没看过，说不准。
    const { breakLatest } = world.params.shift;
    const late = observe(world, play(world, waitUntil(world, initial(world), breakLatest - 5), act.service(1207)));
    expect(late.minute).toBe(breakLatest + 14);
    const lateFinish = previewAction(late, world.params, act.finish());
    expect(lateFinish.ok ? null : lateFinish.reason.code).toBe('mustBreak');
    const floor12 = hung.filter((id) => id < 1300);
    const floor13 = hung.filter((id) => id > 1300);
    expect(resultTexts(late, world.params, t)).toEqual([t.preview.doneAll(15, floor13, floor12, t.preview.breakFirst)]);
  });

  it('休息过了，剩下的都今天不会摘牌了：后面接现在收工的话走回服务间几分钟、几点还完车，和收工还车的预览一样', () => {
    const world = controlledWorld({ 1207: stayover() });
    const hung = world.rooms.map((room) => room.id).filter((id) => id !== 1207);
    const { breakEarliest, returnCartMinutes } = world.params.shift;
    const confirmed = world.params.dnd.liftTo - 1;
    // 10:30 休息，11:00 休息完；等到电话正好 13:59 挂断，剩下的都确认仍挂牌，今天不会摘牌了。
    // 走到门位 4（14:03），打扫 15 分钟，14:18 做完；走回服务间 4 分钟，再还车。
    const rested = play(world, waitUntil(world, initial(world), breakEarliest), act.break());
    const called = play(world, waitUntil(world, rested, confirmed - world.params.callMinutes), act.call());
    expect(called.minute).toBe(confirmed);
    const view = observe(world, play(world, called, act.service(1207)));
    expect(view.minute).toBe(confirmed + 4 + 15);
    const end = view.minute + 4 + returnCartMinutes;
    const finish = previewAction(view, world.params, act.finish());
    expect(finish.ok ? finish.plan : null).toEqual({ type: 'finish', walk: 4, end, forced: false });
    expect(resultTexts(view, world.params, t)).toEqual([t.preview.doneAll(15, [], hung, t.preview.backNow(4, toClock(end)))]);
  });

  it('休息过了，还有说不准摘没摘牌的：不接现在收工的样子（收工时已经摘了牌却没做的要罚，收工预览写着）', () => {
    const world = controlledWorld({ 1207: stayover() });
    const hung = world.rooms.map((room) => room.id).filter((id) => id !== 1207);
    const { breakEarliest } = world.params.shift;
    const view = observe(world, play(world, waitUntil(world, initial(world), breakEarliest), act.break(), act.service(1207)));
    expect(previewAction(view, world.params, act.finish()).ok).toBe(true);
    expect(resultTexts(view, world.params, t)).toEqual([t.preview.doneAll(15, hung, [], null)]);
  });

  it('正好 17:00 做完：只能收工，后面接走回服务间几分钟、几点还完车，不说"的话"；说不准的照样列出来', () => {
    const world = controlledWorld({ 1207: stayover() });
    const hung = world.rooms.map((room) => room.id).filter((id) => id !== 1207);
    const { breakEarliest, hardStop, returnCartMinutes } = world.params.shift;
    // 休息过，16:41 去做 1207：4 分钟到门口，打扫 15 分钟，正好 17:00 做完（做完了，不是做到 17:00 停下）。
    const rested = play(world, waitUntil(world, initial(world), breakEarliest), act.break());
    const state = play(world, waitUntil(world, rested, hardStop - 19), act.service(1207));
    expect(last(state).outcome).toMatchObject({ type: 'cleaned', room: 1207 });
    const view = observe(world, state);
    expect(view.minute).toBe(hardStop);
    const end = hardStop + 4 + returnCartMinutes;
    const finish = previewAction(view, world.params, act.finish());
    expect(finish.ok ? finish.plan : null).toEqual({ type: 'finish', walk: 4, end, forced: true });
    const floor12 = hung.filter((id) => id < 1300);
    const floor13 = hung.filter((id) => id > 1300);
    expect(resultTexts(view, world.params, t)).toEqual([
      t.preview.doneAll(15, floor13, floor12, t.preview.backForced(4, toClock(end))),
    ]);
  });

  it('贵宾房正好是最后一间能做的：开门看到、贵宾那一句、都做完了，按这个顺序', () => {
    // 只写一间 1201（贵宾退房房，13:00 的时限，开工前已退），别的都是整班不摘牌的请勿打扰房。
    const world = controlledWorld({ 1201: departure({ vipDeadline: 270, descriptionId: 'departure.oneNight.normal.1' }) });
    const hung = world.rooms.map((room) => room.id).filter((id) => id !== 1201);
    const view = observe(world, play(world, initial(world), act.call(), act.service(1201)));
    const opened = openedText(view, t);
    if (opened === null) throw new Error('打扫完 1201 应当有开门看到');
    expect(resultTexts(view, world.params, t)).toEqual([
      opened,
      t.preview.vipInTime(1201, '13:00', 237),
      t.preview.doneAll(15, hung, [], t.preview.breakFirst),
    ]);
  });

  it('钉住中文的样子', () => {
    expect(t.preview.vipInTime(1201, '13:00', 25)).toBe('贵宾房 1201 做完了，比 13:00 的时限早 25 分钟');
    expect(t.preview.vipInTime(1201, '13:00', 0)).toBe('贵宾房 1201 做完了，正好赶上 13:00 的时限');
    expect(t.preview.doneAll(15, [], [], t.preview.backNow(4, '15:42'))).toBe(
      '15 间都做完了；现在收工的话，走回服务间 4 分钟，15:42 还完车',
    );
    expect(t.preview.doneAll(15, [1205, 1305], [], t.preview.breakFirst)).toBe(
      '能做的都做完了，1205、1305 还不知道摘牌；还没休息，休息过才能收工',
    );
    expect(t.preview.doneAll(15, [], [1205], t.preview.backNow(4, '14:27'))).toBe(
      '能做的都做完了，1205 今天不会摘牌了；现在收工的话，走回服务间 4 分钟，14:27 还完车',
    );
    expect(t.preview.doneAll(15, [1305], [1205], t.preview.backForced(4, '17:09'))).toBe(
      '能做的都做完了，1305 还不知道摘牌，1205 今天不会摘牌了；走回服务间 4 分钟，17:09 还完车',
    );
    expect(t.preview.doneAll(15, [1205], [], null)).toBe('能做的都做完了，1205 还不知道摘牌');
    expect(t.preview.doneAll(15, [], [], null)).toBe('15 间都做完了');
  });
});

describe('resultLines：在门口看到的摘牌跟在动作本身的结果后面', () => {
  // 1205（门位 3）在 150 摘牌。没写到的房间整班不摘牌。
  const opened1207 = t.preview.opened(1207, t.descriptions['stayover.business.normal.1'].text);

  it('开门看到加一间：150 从服务间去 1207，153 经过 1205 的门位 3 看到它摘牌了；先写开门看到，再写在门口看到', () => {
    const world = controlledWorld({
      1205: dnd({ dndLiftsAt: 150 }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const state = play(world, waitUntil(world, initial(world), 150), act.service(1207));
    expect(last(state).noticedLifted).toEqual([1205]);
    expect(resultTexts(observe(world, state), world.params, t)).toEqual([opened1207, t.preview.noticed([1205])]);
    expect(resultTexts(observe(world, play(world, state, act.wait(1))), world.params, t)).toEqual([]);
  });

  it('补完货加几间：房号按 view.rooms 的顺序，不按看到的先后', () => {
    // 同 rules.service.test.ts：1201（门位 1）和 1205（门位 3）都在 170 摘牌。150 去 1208，169 做完，等 1 分钟到 170；
    // 回服务间补货：171 经过门位 3 看到 1205，173 经过门位 1 看到 1201，174 到服务间，179（11:29）补完。
    const world = controlledWorld({ 1201: dnd({ dndLiftsAt: 170 }), 1205: dnd({ dndLiftsAt: 170 }), 1208: stayover() });
    const state = play(world, waitUntil(world, initial(world), 150), act.service(1208), act.wait(1), act.restock());
    expect(resultTexts(observe(world, state), world.params, t)).toEqual([t.preview.restocked('11:29', 8), t.preview.noticed([1201, 1205])]);
  });

  it('敲门被拒、休息也会顺带看到：被拒、休息完那一句在前', () => {
    // 1207 的客人 300 才出门：150 出发，153 经过门位 3 看到 1205，154 到门口被拒，客人说 13:30 以后再来。
    const knock = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1207: stayover({ availableFrom: 300 }) });
    const refused = play(knock, waitUntil(knock, initial(knock), 150), act.service(1207));
    expect(resultTexts(observe(knock, refused), knock.params, t)).toEqual([t.preview.refused(1207, '13:30'), t.preview.noticed([1205])]);
    // 开工打扫 1207，19 做完，在门口等到 150 再去休息：151 经过门位 3 看到 1205，154 到服务间，184（11:34）休息完。
    const rest = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1207: stayover() });
    const atDoor = waitUntil(rest, play(rest, initial(rest), act.service(1207)), 150);
    const rested = play(rest, atDoor, act.break());
    expect(resultTexts(observe(rest, rested), rest.params, t)).toEqual([t.preview.rested('11:34'), t.preview.noticed([1205])]);
  });

  it('只有在门口看到的那一句：在 1206 门口等到 1205 摘牌；开门的房间没有描述时也只有这一句', () => {
    // 开工去 1206（门位 3），18 做完，原地等到 150，最后一次等待结束时看到 1205。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1206: stayover(), 1207: stayover() });
    const waited = waitUntil(world, play(world, initial(world), act.service(1206)), 150);
    expect(resultTexts(observe(world, waited), world.params, t)).toEqual([t.preview.noticed([1205])]);
    // 1207 没有描述，没有开门看到；路上看到 1205 照写。
    const cleaned = play(world, waitUntil(world, initial(world), 150), act.service(1207));
    expect(last(cleaned).outcome).toMatchObject({ type: 'cleaned', room: 1207 });
    expect(resultTexts(observe(world, cleaned), world.params, t)).toEqual([t.preview.noticed([1205])]);
  });

  it('打电话报的摘牌只写在主管报的那一句里，没有在门口看到那一句', () => {
    // 在服务间等到 148 打电话，150 挂断，1205 由电话报摘牌。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }) });
    const called = play(world, waitUntil(world, initial(world), 148), act.call());
    expect(resultTexts(observe(world, called), world.params, t)).toEqual([t.preview.called([], [1205])]);
  });

  it('收工还车的路上看到的也照样推出来：只看最后一条日志（班次结束以后动作栏不写它，见 ActionBar.tsx）', () => {
    // 10:30 在服务间休息到 11:00，去 1207 打扫，169 做完，在门口等到 200（1205 在 200 摘牌）；
    // 收工还车：201 经过门位 3 看到 1205，204 到服务间，209 还完车。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 200 }), 1207: stayover() });
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const atDoor = waitUntil(world, play(world, rested, act.service(1207)), 200);
    const ended = play(world, atDoor, act.finish());
    expect(ended.ended).toBe('returned');
    expect(last(ended)).toMatchObject({ end: 209, outcome: { type: 'finished' }, noticedLifted: [1205] });
    expect(resultTexts(observe(world, ended), world.params, t)).toEqual([t.preview.noticed([1205])]);
  });
});

describe('resultLines：每一句是哪一句（动作栏画成 data-result，动效照它找这一句）', () => {
  /** 每一句的 kind，按先后。 */
  const kindsOf = (view: View, params: Params): string[] => resultLines(view, params, t).map((line) => line.kind);

  it('动作本身的结果：开门看到、敲门被拒、打完电话（没报什么也是）、补完货、休息完各是自己那一种；等待没有', () => {
    const world = controlledWorld({
      1201: departure(),
      1203: stayover({ availableFrom: 100 }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const start = initial(world);
    const viewOf = (...actions: Action[]): View => observe(world, play(world, start, ...actions));
    expect(kindsOf(viewOf(act.service(1207)), world.params)).toEqual(['opened']);
    expect(kindsOf(viewOf(act.service(1203)), world.params)).toEqual(['refused']);
    expect(kindsOf(viewOf(act.call()), world.params)).toEqual(['called']);
    expect(kindsOf(viewOf(act.call(), act.call()), world.params)).toEqual(['called']);
    expect(kindsOf(viewOf(act.restock()), world.params)).toEqual(['restocked']);
    expect(kindsOf(observe(world, play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break())), world.params)).toEqual(['rested']);
    expect(kindsOf(viewOf(act.wait(1)), world.params)).toEqual([]);
  });

  it('贵宾赶上时限跟在开门看到后面；做完最后一间、在门口看到摘牌各是自己那一种', () => {
    const vip = controlledWorld({
      1201: departure({ vipDeadline: 270, descriptionId: 'departure.oneNight.normal.1' }),
      1203: stayover(),
    });
    const vipView = observe(vip, play(vip, initial(vip), act.call(), act.service(1201)));
    expect(kindsOf(vipView, vip.params)).toEqual(['opened', 'vipInTime']);
    const last1207 = controlledWorld({ 1207: stayover() });
    expect(kindsOf(observe(last1207, play(last1207, initial(last1207), act.service(1207))), last1207.params)).toEqual(['doneAll']);
    const lift = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1207: stayover({ descriptionId: 'stayover.business.normal.1' }) });
    const seen = play(lift, waitUntil(lift, initial(lift), 150), act.service(1207));
    expect(kindsOf(observe(lift, seen), lift.params)).toEqual(['opened', 'noticed']);
  });

  it('开门的房间没有描述时不写开门看到，也就没有那一种；别的照写', () => {
    const world = controlledWorld({ 1201: departure({ vipDeadline: 270 }), 1203: stayover() });
    const view = observe(world, play(world, initial(world), act.call(), act.service(1201)));
    expect(resultLines(view, world.params, t)).toEqual([{ kind: 'vipInTime', text: t.preview.vipInTime(1201, '13:00', 237) }]);
  });
});

describe('illegalText', () => {
  it('21 个编号各取对应的那一句，时刻换成钟点；编号表少一个就过不了类型检查', () => {
    const cases: { readonly [K in IllegalReasonCode]: readonly [Extract<IllegalReason, { code: K }>, string] } = {
      ended: [{ code: 'ended' }, t.illegal.ended],
      mustRespond: [{ code: 'mustRespond' }, t.illegal.mustRespond],
      noSuchOption: [{ code: 'noSuchOption', option: 'b' }, t.illegal.noSuchOption('b')],
      afterHardStop: [{ code: 'afterHardStop', hardStop: 510 }, t.illegal.afterHardStop('17:00')],
      mustBreak: [{ code: 'mustBreak', breakLatest: 360 }, t.illegal.mustBreak('14:30')],
      restockTooLate: [{ code: 'restockTooLate', hardStop: 510 }, t.illegal.restockTooLate('17:00')],
      callTooLate: [{ code: 'callTooLate', hardStop: 480 }, t.illegal.callTooLate('16:30')],
      breakAlreadyTaken: [{ code: 'breakAlreadyTaken' }, t.illegal.breakAlreadyTaken],
      breakTooEarly: [{ code: 'breakTooEarly', breakEarliest: 120, arrival: 95 }, t.illegal.breakTooEarly('10:30', '10:05')],
      badWait: [{ code: 'badWait', limit: 4 }, t.illegal.badWait(4)],
      noPrompt: [{ code: 'noPrompt' }, t.illegal.noPrompt],
      unknownAction: [{ code: 'unknownAction' }, t.illegal.unknownAction],
      noSuchRoom: [{ code: 'noSuchRoom', room: 999 }, t.illegal.noSuchRoom(999)],
      roomDone: [{ code: 'roomDone', room: 1204 }, t.illegal.roomDone(1204)],
      notFlagged: [{ code: 'notFlagged', room: 1201 }, t.illegal.notFlagged(1201)],
      dndNotLifted: [{ code: 'dndNotLifted', room: 1305 }, t.illegal.dndNotLifted(1305)],
      cannotReachInTime: [{ code: 'cannotReachInTime', room: 1307, hardStop: 510 }, t.illegal.cannotReachInTime(1307, '17:00')],
      comeBackLater: [
        { code: 'comeBackLater', room: 1207, comeBackAt: 165, arrival: 150 },
        t.illegal.comeBackLater(1207, '11:15', '11:00'),
      ],
      linenShort: [{ code: 'linenShort', room: 1202, needed: 2, cart: 1 }, t.illegal.linenShort(1202, 2, 1)],
      breakNotTaken: [{ code: 'breakNotTaken' }, t.illegal.breakNotTaken],
      roomsLeft: [{ code: 'roomsLeft', rooms: [1201, 1305] }, t.illegal.roomsLeft([1201, 1305])],
    };
    for (const [reason, expected] of Object.values(cases)) expect(illegalText(reason, t), reason.code).toBe(expected);
    // 带两个数的句子，先后确实看得出来，上面的对照才有意义。
    expect(t.illegal.comeBackLater(1207, '11:15', '11:00')).not.toBe(t.illegal.comeBackLater(1207, '11:00', '11:15'));
    // 回来时间可能是客人说的、听到淋浴声或者客人回来以后定的，这一句不说是谁说的（2026-12-19 事件的界面第 3 条）。
    expect(t.illegal.comeBackLater(1207, '11:15', '11:00')).toBe('1207 要 11:15 以后才能进，现在出发 11:00 就到了');
    expect(t.illegal.breakTooEarly('10:30', '10:05')).not.toBe(t.illegal.breakTooEarly('10:05', '10:30'));
    expect(t.illegal.linenShort(1202, 2, 1)).not.toBe(t.illegal.linenShort(1202, 1, 2));
  });
});

describe('actionTitle', () => {
  it('每种动作取对应的标题；回应只有选项的编号，是通用的"回应事件"（动作栏换成选项按钮上的字，见 ui-events.test.tsx）', () => {
    const cases: readonly (readonly [Action, string])[] = [
      [{ type: 'service', room: 1204 }, t.preview.service(1204)],
      [{ type: 'restock' }, t.preview.restock],
      [{ type: 'call' }, t.preview.call],
      [{ type: 'break' }, t.preview.break],
      [{ type: 'wait', minutes: 3 }, t.preview.wait],
      [{ type: 'finish' }, t.preview.finish],
    ];
    for (const [action, expected] of cases) expect(actionTitle(action, t)).toBe(expected);
    expect(actionTitle({ type: 'respond', option: 'a' }, t)).toBe(t.events.respondTitle);
  });

  it('previewTitle：合法的回应写选项按钮上的字（做法和分钟数）；别的动作、做不了的回应同 actionTitle', () => {
    const world = controlledWorld({ 1201: departure() }, { events: [{ type: 'lostProperty', room: 1201, valuable: false }] });
    const start = initial(world);
    const titleOf = (state: State, action: Action): string => {
      const preview = previewAction(observe(world, state), world.params, action);
      return previewTitle(action, preview.ok ? preview.plan : null, t);
    };
    const asked = play(world, start, act.call(), act.service(1201));
    expect(titleOf(asked, act.respond('register'))).toBe('装袋登记，3 分钟');
    expect(titleOf(asked, act.respond('ignore'))).toBe('不管它，0 分钟');
    // 没有这个选项；有事件要回应时别的都做不了。
    expect(titleOf(asked, act.respond('nothing'))).toBe(t.events.respondTitle);
    expect(titleOf(asked, act.call())).toBe(t.preview.call);
    // 平常的动作，做得了的。
    expect(titleOf(start, act.call())).toBe(t.preview.call);
    expect(titleOf(start, act.wait(3))).toBe(t.preview.wait);
  });
});

describe('planLines', () => {
  const params = HAND_PARAMS.standard;
  const world = controlledWorld({});
  const view = observe(world, initial(world));

  it('打扫：步行、打扫多久、几点做完、客人可能在、布草、时限，按这个顺序', () => {
    const plan: ActionPlan = {
      type: 'service',
      room: 1204,
      walk: 2,
      arrival: 2,
      cleaning: { from: 24, to: 48 },
      finish: { from: 26, to: 50 },
      cut: 'none',
      refusedAt: 3,
      breakNext: 'none',
      linen: 2,
      resumed: 0,
      deadlines: [
        { kind: 'vip', at: 270, verdict: 'onTime' },
        { kind: 'rush', at: 40, verdict: 'maybeLate' },
      ],
    };
    expect(planLines(plan, view, params, t)).toEqual([
      t.preview.walk(2, '08:32'),
      t.preview.cleaning(24, 48),
      t.preview.finishAt('08:56', '09:20'),
      t.preview.mayBeRefused('08:33'),
      t.preview.linen(2, view.cart - 2),
      t.preview.onTime(t.preview.vip, '13:00'),
      t.preview.maybeLate(t.preview.rush, '09:10'),
    ]);
  });

  it('打扫：接着做的写已做的分钟数、不用布草；可能做不完、一定做不完；赶不上', () => {
    const base = {
      type: 'service',
      room: 1201,
      walk: 1,
      arrival: 470,
      cleaning: { from: 20, to: 20 },
      refusedAt: null,
      breakNext: 'none',
      linen: 0,
      resumed: 10,
    } as const;
    const maybe: ActionPlan = {
      ...base,
      finish: { from: 490, to: 510 },
      cut: 'maybe',
      deadlines: [{ kind: 'vip', at: 480, verdict: 'late' }],
    };
    expect(planLines(maybe, view, params, t)).toEqual([
      t.preview.walk(1, toClock(470)),
      t.preview.resume(10),
      t.preview.cleaning(20, 20),
      t.preview.finishAt('16:40', '17:00'),
      t.preview.cutMaybe('17:00'),
      t.preview.noLinen,
      t.preview.late(t.preview.vip, '16:30'),
    ]);
    const sure: ActionPlan = { ...base, finish: { from: 510, to: 510 }, cut: 'sure', deadlines: [] };
    expect(planLines(sure, view, params, t)).toEqual([
      t.preview.walk(1, toClock(470)),
      t.preview.resume(10),
      t.preview.cleaning(20, 20),
      t.preview.cutSure('17:00'),
      t.preview.noLinen,
    ]);
  });

  it('打扫：之后一定、可能只能休息时，在客人可能在的后面、布草的前面写一句，钟点是参数的 breakLatest', () => {
    const maybe: ActionPlan = {
      type: 'service',
      room: 1204,
      walk: 2,
      arrival: 340,
      cleaning: { from: 12, to: 24 },
      finish: { from: 352, to: 364 },
      cut: 'none',
      refusedAt: 341,
      breakNext: 'maybe',
      linen: 1,
      resumed: 0,
      deadlines: [{ kind: 'vip', at: 360, verdict: 'maybeLate' }],
    };
    expect(planLines(maybe, view, params, t)).toEqual([
      t.preview.walk(2, '14:10'),
      t.preview.cleaning(12, 24),
      t.preview.finishAt('14:22', '14:34'),
      t.preview.mayBeRefused('14:11'),
      t.preview.breakNextMaybe('14:30'),
      t.preview.linen(1, view.cart - 1),
      t.preview.maybeLate(t.preview.vip, '14:30'),
    ]);
    const sure: ActionPlan = { ...maybe, refusedAt: null, breakNext: 'sure' };
    expect(planLines(sure, view, params, t)).toEqual([
      t.preview.walk(2, '14:10'),
      t.preview.cleaning(12, 24),
      t.preview.finishAt('14:22', '14:34'),
      t.preview.breakNextSure('14:30'),
      t.preview.linen(1, view.cart - 1),
      t.preview.maybeLate(t.preview.vip, '14:30'),
    ]);
    // 钟点从参数读：ODD_PARAMS 的 breakLatest 是 300（13:30）。
    expect(toClock(ODD_PARAMS.shift.breakLatest)).toBe('13:30');
    expect(planLines(sure, view, ODD_PARAMS, t)).toContain(t.preview.breakNextSure('13:30'));
    expect(planLines(maybe, view, ODD_PARAMS, t)).toContain(t.preview.breakNextMaybe('13:30'));
    // 一定和可能是两句不同的话，钟点确实写进去了。
    expect(t.preview.breakNextSure('14:30')).not.toBe(t.preview.breakNextMaybe('14:30'));
    expect(t.preview.breakNextSure('14:30')).toContain('14:30');
    expect(t.preview.breakNextMaybe('14:30')).toContain('14:30');
  });

  it('补货、打电话、休息（加休息的规矩）、等待', () => {
    expect(planLines({ type: 'restock', walk: 3, arrival: 33, end: 38, refill: 4 }, view, params, t)).toEqual([
      t.preview.walk(3, '09:03'),
      t.preview.restockPlan('09:08', params.cart.capacity),
    ]);
    expect(planLines({ type: 'call', end: 2 }, view, params, t)).toEqual([t.preview.callPlan('08:32')]);
    expect(planLines({ type: 'break', walk: 2, start: 120, end: 150 }, view, params, t)).toEqual([
      t.preview.walk(2, '10:30'),
      t.preview.breakPlan('10:30', '11:00'),
      t.preview.breakRule,
    ]);
    expect(planLines({ type: 'wait', minutes: 4, end: 4 }, view, params, t)).toEqual([t.preview.waitPlan(4, '08:34')]);
  });

  it('休息：已经在服务间（walk 为 0）时不写"就在这里，几点开始"，下一句就写了几点开始；补货、收工还车照写', () => {
    expect(planLines({ type: 'break', walk: 0, start: 124, end: 154 }, view, params, t)).toEqual([
      t.preview.breakPlan('10:34', '11:04'),
      t.preview.breakRule,
    ]);
    // 走 1 分钟也写步行：只有 0 不写。
    expect(planLines({ type: 'break', walk: 1, start: 124, end: 154 }, view, params, t)).toEqual([
      t.preview.walk(1, '10:34'),
      t.preview.breakPlan('10:34', '11:04'),
      t.preview.breakRule,
    ]);
    // 补货和收工还车的"就在这里"后面写的是几点补完、几点还完车，不重复，照写。
    expect(planLines({ type: 'restock', walk: 0, arrival: 124, end: 129, refill: 2 }, view, params, t)).toEqual([
      t.preview.walk(0, '10:34'),
      t.preview.restockPlan('10:39', params.cart.capacity),
    ]);
    const known: View = { ...view, rooms: view.rooms.map((room) => ({ ...room, dndLifted: true })) };
    expect(planLines({ type: 'finish', walk: 0, end: 129, forced: false }, { ...known, minute: 124 }, params, t)).toEqual([
      t.preview.walk(0, '10:34'),
      t.preview.finishPlan('10:39'),
    ]);
    // 钉住中文的样子：原来两句是"就在这里，10:34 开始"和"10:34 开始休息，11:04 休息完"，说的是同一个钟点。
    expect(t.preview.walk(0, '10:34')).toBe('就在这里，10:34 开始');
    expect(t.preview.breakPlan('10:34', '11:04')).toBe('10:34 开始休息，11:04 休息完');
  });

  it('收工还车（含强制下班）：没有还不知道摘牌的请勿打扰房时只写步行、还车和强制下班', () => {
    // 把每间请勿打扰房都改成已知摘牌，recall 的 stillHung 就是空的。
    const known: View = { ...view, rooms: view.rooms.map((room) => ({ ...room, dndLifted: true })) };
    expect(recall(known, params).stillHung).toEqual([]);
    expect(planLines({ type: 'finish', walk: 4, end: 9, forced: false }, known, params, t)).toEqual([
      t.preview.walk(4, '08:34'),
      t.preview.finishPlan('08:39'),
    ]);
    expect(planLines({ type: 'finish', walk: 4, end: 9, forced: true }, known, params, t)).toEqual([
      t.preview.walk(4, '08:34'),
      t.preview.finishPlan('08:39'),
      t.preview.forced('17:00'),
    ]);
  });

  it('收工还车：还不知道摘牌的请勿打扰房（recall 的 stillHung）写在最后，不挡收工，每间罚多少从参数读；电话报了摘牌的不在里面', () => {
    // 1305 在 1 摘牌，开工打电话得知；没写到的 14 间整班不摘牌，一直不知道。
    const world = controlledWorld({ 1305: dnd({ dndLiftsAt: 1 }) });
    const called = observe(world, play(world, initial(world), act.call()));
    const hung = called.rooms.filter((room) => room.id !== 1305).map((room) => room.id);
    expect(recall(called, params).stillHung.map((dnd) => dnd.room)).toEqual(hung);
    expect(planLines({ type: 'finish', walk: 0, end: 7, forced: false }, called, params, t)).toEqual([
      t.preview.walk(0, '08:32'),
      t.preview.finishPlan('08:37'),
      t.preview.finishHung(hung, params.penalties.unfinished),
    ]);
    expect(planLines({ type: 'finish', walk: 0, end: 7, forced: true }, called, params, t)).toEqual([
      t.preview.walk(0, '08:32'),
      t.preview.finishPlan('08:37'),
      t.preview.forced('17:00'),
      t.preview.finishHung(hung, params.penalties.unfinished),
    ]);
    // 罚时从参数读：ODD_PARAMS 每间没做完罚 50 分钟（标准档 45）。
    const odd = controlledWorld({}, { params: ODD_PARAMS });
    const oddView = observe(odd, initial(odd));
    const oddLines = planLines({ type: 'finish', walk: 0, end: 7, forced: false }, oddView, ODD_PARAMS, t);
    expect(oddLines.at(-1)).toBe(t.preview.finishHung(oddView.rooms.map((room) => room.id), 50));
    expect(ODD_PARAMS.penalties.unfinished).toBe(50);
    // 钉住中文的样子：房号用顿号连，罚时的分钟数写进去。
    expect(t.preview.finishHung([1203, 1305], 45)).toBe(
      '1203、1305 还不知道摘牌：不挡收工；收工时已经摘牌却没做的，每间罚 45 分钟',
    );
  });

  it('收工还车：今天不会摘牌了的请勿打扰房另写一句（不算没做完），写在还说不准的那一句后面，两句的房号各按原来的顺序', () => {
    // 没写到的房间都是整班不摘牌的请勿打扰房。326 从服务间去 1207（门位 4）：327、328 路过门位 1、2（还说不准），
    // 329 路过门位 3（1205、1206），345 做完时看门位 4（1208），这三间今天不会摘牌了；13 楼的没确认过。
    const world = controlledWorld({ 1207: stayover() });
    const state = play(world, waitUntil(world, initial(world), 326), act.service(1207));
    const mixed = observe(world, state);
    const unsure = [1201, 1202, 1203, 1204, 1301, 1302, 1303, 1304, 1305, 1306, 1307];
    expect(planLines({ type: 'finish', walk: 4, end: 354, forced: false }, mixed, params, t)).toEqual([
      t.preview.walk(4, toClock(349)),
      t.preview.finishPlan(toClock(354)),
      t.preview.finishHung(unsure, params.penalties.unfinished),
      t.preview.finishForGood([1205, 1206, 1208]),
    ]);
    // 13:59 挂断的电话确认了每一间：只剩今天不会摘牌了那一句，没有罚时的那一句。
    const called = observe(world, play(world, waitUntil(world, initial(world), 327), act.call()));
    const all = called.rooms.filter((room) => room.id !== 1207).map((room) => room.id);
    expect(planLines({ type: 'finish', walk: 0, end: 336, forced: false }, called, params, t)).toEqual([
      t.preview.walk(0, toClock(329)),
      t.preview.finishPlan(toClock(336)),
      t.preview.finishForGood(all),
    ]);
    // 钉住中文的样子。
    expect(t.preview.finishForGood([1205, 1206])).toBe('1205、1206 今天不会摘牌了：不挡收工，也不算没做完');
  });
});

describe('cannotText', () => {
  const params = HAND_PARAMS.standard;
  // 同上一条：1205、1206、1208 今天不会摘牌了，1201 到 1204 和 13 楼的还说不准。
  const world = controlledWorld({ 1207: stayover() });
  const view = observe(world, play(world, waitUntil(world, initial(world), 326), act.service(1207)));

  it('今天不会摘牌了的请勿打扰房：换成 cannotForGood，不叫人打电话或路过去看', () => {
    for (const room of [1205, 1206, 1208]) {
      expect(cannotText({ code: 'dndNotLifted', room }, view, params, t)).toBe(t.preview.cannotForGood(room));
    }
    expect(t.preview.cannotForGood(1205)).toBe('1205 挂着请勿打扰，今天不会摘牌了');
    expect(t.preview.cannotForGood(1205)).not.toBe(t.illegal.dndNotLifted(1205));
  });

  it('还说不准的请勿打扰房和别的原因：就是 illegalText', () => {
    for (const room of [1201, 1204, 1301]) {
      expect(cannotText({ code: 'dndNotLifted', room }, view, params, t)).toBe(t.illegal.dndNotLifted(room));
    }
    const others: readonly IllegalReason[] = [
      { code: 'notFlagged', room: 1205 },
      { code: 'roomDone', room: 1207 },
      { code: 'mustBreak', breakLatest: 360 },
    ];
    for (const reason of others) expect(cannotText(reason, view, params, t)).toBe(illegalText(reason, t));
  });
});

describe('copyNoteText、copyLabel', () => {
  it('平常是空串（不管上一次点的是哪个按钮）；已复制、失败按按钮各取语言包里对应的那一句', () => {
    expect(copyNoteText({ kind: 'link', status: 'idle' }, t)).toBe('');
    expect(copyNoteText({ kind: 'challenge', status: 'idle' }, t)).toBe('');
    expect(copyNoteText({ kind: 'link', status: 'copied' }, t)).toBe(t.link.copied);
    expect(copyNoteText({ kind: 'link', status: 'failed' }, t)).toBe(t.link.copyFailed);
    expect(copyNoteText({ kind: 'challenge', status: 'copied' }, t)).toBe(t.challenge.copied);
    expect(copyNoteText({ kind: 'challenge', status: 'failed' }, t)).toBe(t.challenge.copyFailed);
    expect(new Set([t.link.copied, t.link.copyFailed, t.challenge.copied, t.challenge.copyFailed]).size).toBe(4);
  });

  it('按钮上的字：复制链接、复制挑战', () => {
    expect(copyLabel('link', t)).toBe(t.link.copy);
    expect(copyLabel('challenge', t)).toBe(t.challenge.copy);
    expect(t.link.copy).not.toBe(t.challenge.copy);
  });
});

/** 有成绩的一次（本机成绩，records.ts 的 ScoredPlay），默认没违规。 */
function scored(finish: number, lead: number, regret: number, violation = false): ScoredPlay {
  return { kind: 'scored', finish, lead, regret, violation };
}

/** 判负的一次。 */
const FAILED: PlayResult = { kind: 'failed' };

/** result 这一次当最好的一次（第 play 次）。 */
function bestPlay(result: ScoredPlay, play: number): BestPlay {
  return { finish: result.finish, lead: result.lead, regret: result.regret, play };
}

/**
 * 一张成绩单：对写成文字有用的只有 penaltyRooms、score.penalties、forced，和几点还完车、等效下班时间（finishes），其余照样填上
 * （hungAtQuit 由结算页直接写）。
 */
function cardWith(
  penaltyRooms: Partial<ScoreCard['penaltyRooms']>,
  penalties: Partial<ScoreCard['score']['penalties']> = {},
  forced = false,
  finishes: { readonly finishMinute: number; readonly equivalentFinish: number } = { finishMinute: 300, equivalentFinish: 300 },
): ScoreCard {
  return {
    score: {
      ...finishes,
      penalties: { vipLate: 0, rushLate: 0, unfinished: 0, ...penalties },
      roomsDone: 0,
      walkedMinutes: 0,
      violation: false,
      failed: false,
    },
    penaltyRooms: { vipLate: [], rushLate: [], unfinished: [], ...penaltyRooms },
    hungAtQuit: [],
    forced,
    log: [],
  };
}

/** 一班的结算：等效下班时间 finish（几点还完车 returned，默认没罚过），比新手、老手早几分钟，离全知还差几分钟。 */
interface Told {
  readonly finish: number;
  readonly returned?: number;
  readonly lead?: number;
  readonly veteranLead?: number;
  readonly regret?: number;
  readonly stars?: StarRating | null;
}

/** 有成绩的结算。三个对手几点下班照早晚推；几颗星由调用的地方给，不在这里算。 */
function scoredShift(told: Told): ScoredSettlement {
  const { finish, returned = finish, lead = 0, veteranLead = 0, regret = 0, stars = { stars: 0, next: null } } = told;
  const at = (minute: number): ScoreCard => cardWith({}, {}, false, { finishMinute: minute, equivalentFinish: minute });
  return {
    kind: 'scored',
    you: cardWith({}, {}, false, { finishMinute: returned, equivalentFinish: finish }),
    veteran: at(finish + veteranLead),
    novice: at(finish + lead),
    oracle: at(finish - regret),
    lead,
    veteranLead,
    regret,
    priceOfNotKnowing: veteranLead + regret,
    stars,
    mess: { rooms: 12, actual: 300, expected: 300 },
    violations: stars === null ? [{ at: 113, room: 1207, event: 'lostProperty', saved: 3 }] : [],
    vips: [],
  };
}

/** 判负的结算。 */
function failedShift(): FailedSettlement {
  const { veteran, novice, oracle } = scoredShift({ finish: 455 });
  return { kind: 'failed', you: { walkedMinutes: 30, log: [] }, veteran, novice, oracle, failure: { at: 335, room: 1207 } };
}

/** 赶车的结果：默认赶上了 16:20（470）的车，16:05（455）下班，老手 16:08（458）也赶上了。 */
function busOf(changes: Partial<BusResult> = {}): BusResult {
  return { line: 470, stamp: 'caught', finish: 455, margin: 15, busesEarly: 0, veteranFinish: 458, veteranCaught: true, ...changes };
}

describe('challengeText：复制挑战的那段话', () => {
  const href = 'https://example.test/housekeeping-rush/?seed=k7m2qx&tier=weekend';
  const { stars, noStars } = t.settlement;
  const twoStars = scoredShift({ finish: 455, veteranLead: 3, regret: 12, stars: { stars: 2, next: null } });

  it('第一次：档名、赶的哪班车和赶没赶上、等效下班时间、几颗星、比老手早几分钟、离全知还差几分钟，链接放在最后，不写练习', () => {
    const text = challengeText({ tier: 'weekend', settlement: twoStars, bus: busOf(), play: 1 }, href, t);
    expect(text).toBe(
      t.challenge.text(
        t.tier.weekend,
        t.challenge.bus.caught('16:20'),
        '16:05',
        stars[2],
        t.settlement.ahead(t.settlement.veteran, 3),
        t.settlement.regretBehind(12),
        1,
        href,
      ),
    );
    expect(text).toBe(
      `客房冲刺，周末档：我赶 16:20 的车，赶上了。等效下班时间 16:05，二星，比老手早 3 分钟，离全知还差 12 分钟。老手和你看到的一样多，全知事先知道一切。同一班，你来试试：${href}`,
    );
  });

  it.each<readonly [Partial<BusResult>, string]>([
    [{}, '赶 16:20 的车，赶上了'],
    // 没赶上写差几分钟，是正数；早了几班不写。
    [{ stamp: 'missed', finish: 477, margin: -7 }, '赶 16:20 的车，差 7 分钟没赶上'],
    [{ stamp: 'missed', finish: 471, margin: -1 }, '赶 16:20 的车，差 1 分钟没赶上'],
    [{ busesEarly: 2, finish: 425, margin: 45 }, '赶 16:20 的车，赶上了'],
    // 违规的到得再早也不算。
    [{ stamp: 'violation', finish: 425, margin: 45 }, '赶 16:20 的车，违规了，不算赶上'],
  ])('赶车的半句，%o：%s', (changes, chase) => {
    const text = challengeText({ tier: 'standard', settlement: twoStars, bus: busOf(changes), play: 1 }, href, t);
    expect(text.startsWith(`客房冲刺，标准档：我${chase}。等效下班时间 16:05，`)).toBe(true);
  });

  it('写的是要赶的那班车，不是几点下班，也不是老手几点到', () => {
    const text = challengeText({ tier: 'standard', settlement: twoStars, bus: busOf({ line: 490, margin: 35, busesEarly: 1 }), play: 1 }, href, t);
    expect(text).toContain('赶 16:40 的车');
    expect(text).not.toContain('16:20');
    // 16:08 是老手的等效下班时间：和老手比只写早晚。
    expect(text).not.toContain('16:08');
  });

  it('还没记下（play 为 null）当第一次写', () => {
    const facts = { tier: 'standard', settlement: twoStars, bus: busOf() } as const;
    expect(challengeText({ ...facts, play: null }, href, t)).toBe(challengeText({ ...facts, play: 1 }, href, t));
    // 中文的表里第 0 次和第 1 次写出来一样，测试语言照原样带上参数，才看得出交进去的是 1。
    expect(challengeText({ ...facts, play: null }, href, TEST_UI)).toBe(challengeText({ ...facts, play: 1 }, href, TEST_UI));
  });

  it('练习：写明是第几次、练习', () => {
    const facts = { tier: 'tight', settlement: twoStars, bus: busOf() } as const;
    const text = challengeText({ ...facts, play: 3 }, href, t);
    expect(text.startsWith('客房冲刺，紧档：我第 3 次玩这一班（练习），赶 16:20 的车，赶上了。等效下班时间 16:05，')).toBe(true);
    expect(text.endsWith(href)).toBe(true);
    // 第 2 次就是练习（第一次以后都是），第 1 次不写。
    expect(challengeText({ ...facts, play: 2 }, href, t)).toContain('我第 2 次玩这一班（练习），赶 16:20 的车');
    expect(challengeText({ ...facts, play: 1 }, href, t)).not.toContain('练习');
  });

  it('和老手、全知比的两个半句同结算页：晚、一样、比全知还早；和新手比的不写', () => {
    const told = (settlement: ScoredSettlement): string => challengeText({ tier: 'standard', settlement, bus: busOf(), play: 1 }, href, t);
    const behind = told(scoredShift({ finish: 500, veteranLead: -7, regret: -3, lead: 44 }));
    expect(behind).toContain('比老手晚 7 分钟，比全知还早 3 分钟');
    expect(behind).not.toContain('44');
    expect(behind).not.toContain('新手');
    expect(told(scoredShift({ finish: 500, veteranLead: 0, regret: 0, lead: 44 }))).toContain('和老手一样，和全知一样');
  });

  it('四种星级各写各的', () => {
    const texts = ([0, 1, 2, 3] as const).map((count) =>
      challengeText({ tier: 'standard', settlement: scoredShift({ finish: 455, stars: { stars: count, next: null } }), bus: busOf(), play: 1 }, href, t),
    );
    expect(texts.map((text) => /16:05，([^，]+)，/.exec(text)?.[1])).toEqual(['没有星', '一星', '二星', '三星']);
  });

  it('写等效下班时间，不写几点还完车；过了 24 点也照 toClock 写', () => {
    const fined = challengeText({ tier: 'standard', settlement: scoredShift({ finish: 455, returned: 410 }), bus: busOf(), play: 1 }, href, t);
    expect(fined).toContain('等效下班时间 16:05');
    expect(fined).not.toContain(toClock(410));
    const late = challengeText(
      { tier: 'standard', settlement: scoredShift({ finish: 1250 }), bus: busOf({ stamp: 'missed', finish: 1250, margin: -780 }), play: 1 },
      href,
      t,
    );
    expect(late).toContain(`等效下班时间 ${toClock(1250)}`);
  });

  it('记了违规：不算赶上，几颗星那里写违规、不计星，别的照写（第一次、练习都是）', () => {
    const settlement = scoredShift({ finish: 455, veteranLead: 12, regret: 30, stars: null });
    const bus = busOf({ stamp: 'violation' });
    const text = challengeText({ tier: 'weekend', settlement, bus, play: 1 }, href, t);
    expect(text).toContain(noStars);
    expect(text).toBe(
      `客房冲刺，周末档：我赶 16:20 的车，违规了，不算赶上。等效下班时间 16:05，违规，不计星，比老手早 12 分钟，离全知还差 30 分钟。老手和你看到的一样多，全知事先知道一切。同一班，你来试试：${href}`,
    );
    expect(challengeText({ tier: 'weekend', settlement, bus, play: 2 }, href, t)).toContain(
      '我第 2 次玩这一班（练习），赶 16:20 的车，违规了，不算赶上。等效下班时间 16:05，违规，不计星',
    );
  });

  it('判负：写赶哪班车、判负了，没有成绩可比，链接照放在最后；练习写第几次', () => {
    const facts = { tier: 'tight', settlement: failedShift(), bus: busOf({ stamp: 'failed', finish: null, margin: null }) } as const;
    const text = challengeText({ ...facts, play: 1 }, href, t);
    expect(text).toBe(t.challenge.failedText(t.tier.tight, t.challenge.bus.failed('16:20'), 1, href));
    expect(text).toBe(`客房冲刺，紧档：我赶 16:20 的车，判负了。同一班，你来试试：${href}`);
    expect(challengeText({ ...facts, play: null }, href, t)).toBe(text);
    expect(challengeText({ ...facts, play: 3 }, href, t)).toBe(
      `客房冲刺，紧档：我第 3 次玩这一班（练习），赶 16:20 的车，判负了。同一班，你来试试：${href}`,
    );
  });
});

/** "你的记录"那几句只看的几样；考勤卡、上一次的走法、留言卡是别的几块的事（CardBlock、CompareBlock、NoteBlock）。 */
type RecordFacts = Omit<PlayOutcome, 'card' | 'previousMoves' | 'note'>;

function outcomeOf(facts: RecordFacts): PlayOutcome {
  return { ...facts, card: FIRST_CARD, previousMoves: null, note: null };
}

/** "你的记录"那几句。 */
function recordLinesOf(facts: RecordFacts, ui: UiText): string[] {
  return recordLines(outcomeOf(facts), ui);
}

/** "你的记录"最后那一句小字。 */
function recordNoteOf(facts: RecordFacts, ui: UiText): string {
  return recordNote(outcomeOf(facts), ui);
}

describe('recordLines、recordNote：结算页"你的记录"', () => {
  const result = scored(455, 12, 30);

  it('第一次：一句，这次算数、再玩算练习；存下了写成绩只存在这个浏览器里，没存下写没能存下', () => {
    const first = { play: 1, result, first: result, previousBest: null, stale: false, saved: true };
    expect(recordLinesOf(first, t)).toEqual([t.records.firstPlay]);
    expect(recordNoteOf(first, t)).toBe(t.records.local);
    expect(recordNoteOf({ ...first, saved: false }, t)).toBe(t.records.notSaved);
    expect(t.records.local).toContain('只存在这个浏览器里');
  });

  it('以前有别的版本的记录：只一句，换成改过以后第一次、那时的成绩不拿来比（不说"第一次玩完这一班"）', () => {
    const first = { play: 1, result, first: result, previousBest: null, stale: true, saved: true };
    expect(recordLinesOf(first, t)).toEqual([t.records.staleFirst]);
    expect(t.records.staleFirst).toContain('那时的成绩不拿来比');
    expect(t.records.staleFirst).not.toContain(t.records.firstPlay);
  });

  it('练习：第几次、算数的第一次的等效下班时间；再和以前最好的一次比，早了是新的最好', () => {
    const outcome = {
      play: 3,
      result,
      first: scored(480, 0, 50),
      previousBest: { finish: 461, lead: 6, regret: 36, play: 2 },
      stale: false,
      saved: true,
    };
    expect(recordLinesOf(outcome, t)).toEqual([
      t.records.practice(3, t.records.playScored('16:30')),
      t.records.newBest('16:11', 2, 6),
    ]);
    expect(recordLinesOf(outcome, t)[0]).toBe('这是你第 3 次玩完这一班，算练习；算数的是第一次，等效下班时间 16:30。');
    expect(recordLinesOf(outcome, t)[1]).toBe('你在这一班原来最好的是第 2 次，16:11；这次早 6 分钟，是新的最好。');
  });

  it('练习：和以前最好的一次一样、比它晚（写它是第几次）', () => {
    const base = { play: 2, result, first: result, stale: false, saved: true };
    expect(recordLinesOf({ ...base, previousBest: bestPlay(result, 1) }, t)).toEqual([
      t.records.practice(2, t.records.playScored('16:05')),
      t.records.tieBest('16:05', 1),
    ]);
    expect(t.records.tieBest('16:05', 1)).toBe('你在这一班最好的是第 1 次，16:05；这次一样早。');
    // 最好的一次是练习的那一次时写它是第几次。
    expect(recordLinesOf({ ...base, play: 4, previousBest: bestPlay(result, 3) }, t)).toEqual([
      t.records.practice(4, t.records.playScored('16:05')),
      t.records.tieBest('16:05', 3),
    ]);
    expect(recordLinesOf({ ...base, previousBest: { finish: 440, lead: 27, regret: 15, play: 1 } }, t)).toEqual([
      t.records.practice(2, t.records.playScored('16:05')),
      t.records.belowBest('15:50', 1, 15),
    ]);
  });

  it('第一次判负：一句，这一班的第一次算判负（旧版本玩过的换成改过以后的那一句）；第一次违规：这次算数，再加一句记了违规、不算最好的一次', () => {
    const failed = { play: 1, result: FAILED, first: FAILED, previousBest: null, stale: false, saved: true };
    expect(recordLinesOf(failed, t)).toEqual([t.records.firstFailed]);
    expect(t.records.firstFailed).toContain('第一次就判负了，这一班的第一次算判负');
    expect(recordLinesOf({ ...failed, stale: true }, t)).toEqual([t.records.staleFirstFailed]);
    expect(t.records.staleFirstFailed).toContain('那时的成绩不拿来比');
    const violation = scored(440, 27, 15, true);
    const first = { play: 1, result: violation, first: violation, previousBest: null, stale: false, saved: true };
    expect(recordLinesOf(first, t)).toEqual([t.records.firstPlay, t.records.thisViolation]);
    expect(recordLinesOf({ ...first, stale: true }, t)).toEqual([t.records.staleFirst, t.records.thisViolation]);
    expect(t.records.thisViolation).toBe('这一次记了违规，不算最好的一次。');
  });

  it('练习：算数的第一次是判负、违规的照实写；这一次判负、违规的不和最好的一次比；以前一次都不算最好的，这一次是最好的', () => {
    const base = { play: 3, result, first: FAILED, previousBest: null, stale: false, saved: true };
    expect(recordLinesOf(base, t)).toEqual([t.records.practice(3, t.records.playFailed), t.records.firstBest]);
    expect(recordLinesOf(base, t)[0]).toBe('这是你第 3 次玩完这一班，算练习；算数的是第一次，判负了。');
    const firstViolation = scored(480, 0, 50, true);
    expect(recordLinesOf({ ...base, first: firstViolation, previousBest: bestPlay(scored(470, 10, 40), 2) }, t)).toEqual([
      t.records.practice(3, t.records.playViolation('16:30')),
      t.records.newBest('16:20', 2, 15),
    ]);
    expect(t.records.practice(3, t.records.playViolation('16:30'))).toBe(
      '这是你第 3 次玩完这一班，算练习；算数的是第一次，等效下班时间 16:30（记了违规）。',
    );
    // 这一次判负：不比（没有成绩）；这一次违规：比最好的还早也不比，写不算最好的一次。
    const previousBest = bestPlay(scored(470, 10, 40), 2);
    expect(recordLinesOf({ ...base, first: result, result: FAILED, previousBest }, t)).toEqual([
      t.records.practice(3, t.records.playScored('16:05')),
      t.records.thisFailed,
    ]);
    expect(recordLinesOf({ ...base, first: result, result: scored(440, 27, 15, true), previousBest }, t)).toEqual([
      t.records.practice(3, t.records.playScored('16:05')),
      t.records.thisViolation,
    ]);
    expect(t.records.thisFailed).toBe('这一次判负。');
  });
});

describe('playText：一次成绩的说法', () => {
  it('有成绩的写等效下班时间，记了违规的写明，判负的只写判负了', () => {
    expect(playText(scored(455, 12, 30), t)).toBe('等效下班时间 16:05');
    expect(playText(scored(455, 12, 30, true), t)).toBe('等效下班时间 16:05（记了违规）');
    expect(playText(FAILED, t)).toBe('判负了');
  });
});

describe('homeRecordText：首页的上次成绩', () => {
  it('这一班玩过一次：只写那一次的等效下班时间；几次：第一次和最好的一次', () => {
    const first = scored(480, 0, 50);
    const best = { finish: 455, lead: 25, regret: 25, play: 3 };
    expect(homeRecordText({ kind: 'shift', plays: 1, first, best: bestPlay(first, 1) }, t)).toBe(
      t.records.homeShift(1, t.records.playScored('16:30'), '16:30'),
    );
    expect(homeRecordText({ kind: 'shift', plays: 1, first, best: bestPlay(first, 1) }, t)).toBe(
      '你玩过这一班，等效下班时间 16:30；再玩算练习。',
    );
    expect(homeRecordText({ kind: 'shift', plays: 3, first, best }, t)).toBe(
      t.records.homeShift(3, t.records.playScored('16:30'), '16:05'),
    );
    expect(homeRecordText({ kind: 'shift', plays: 3, first, best }, t)).toBe(
      '你玩过这一班 3 次：第一次等效下班时间 16:30，最好的一次 16:05；再玩算练习。',
    );
  });

  it('这一班只在旧版本玩过：说那时的成绩不拿来比，不写那时的成绩', () => {
    expect(homeRecordText({ kind: 'stale' }, t)).toBe(t.records.homeStale);
    expect(t.records.homeStale).toContain('那时的成绩不拿来比');
  });

  it('没玩过这一班：上次玩完的那一班的档、等效下班时间、和新手、全知比的两个半句', () => {
    expect(homeRecordText({ kind: 'last', tier: 'tight', last: scored(455, -5, 0) }, t)).toBe(
      t.records.homeLast(t.tier.tight, t.records.playScored('16:05'), t.settlement.behind(t.settlement.novice, 5), t.settlement.regretEven),
    );
    expect(homeRecordText({ kind: 'last', tier: 'tight', last: scored(455, -5, 0) }, t)).toBe(
      '上次（紧档）：等效下班时间 16:05，比新手晚 5 分钟，和全知一样。',
    );
  });

  it('判负、违规：第一次判负、违规的照实写；没有最好的一次时照实说；上次判负的只写判负了，违规的写明', () => {
    expect(homeRecordText({ kind: 'shift', plays: 1, first: FAILED, best: null }, t)).toBe('你玩过这一班，判负了；再玩算练习。');
    expect(homeRecordText({ kind: 'shift', plays: 2, first: scored(455, 12, 30, true), best: null }, t)).toBe(
      '你玩过这一班 2 次：第一次等效下班时间 16:05（记了违规），还没有一次没违规也没判负；再玩算练习。',
    );
    expect(homeRecordText({ kind: 'shift', plays: 3, first: FAILED, best: { finish: 470, lead: 0, regret: 9, play: 2 } }, t)).toBe(
      '你玩过这一班 3 次：第一次判负了，最好的一次 16:20；再玩算练习。',
    );
    expect(homeRecordText({ kind: 'last', tier: 'weekend', last: FAILED }, t)).toBe(t.records.homeLastFailed(t.tier.weekend));
    expect(homeRecordText({ kind: 'last', tier: 'weekend', last: FAILED }, t)).toBe('上次（周末档）：判负了。');
    expect(homeRecordText({ kind: 'last', tier: 'tight', last: scored(455, -5, 0, true) }, t)).toBe(
      '上次（紧档）：等效下班时间 16:05（记了违规），比新手晚 5 分钟，和全知一样。',
    );
  });
});

/** 事后看的一段：默认 10:05（95）开始打给主管、97 挂断，亏 5 分钟，全知那时会去做 1305（next 也是 1305）。 */
function segment(overrides: Partial<Segment> = {}): Segment {
  return {
    at: 95,
    until: 97,
    action: { type: 'call' },
    outcome: { type: 'called', newlyDeparted: [], newlyLifted: [] },
    prompt: null,
    loss: 5,
    advice: { action: { type: 'service', room: 1305 }, at: 95, next: 1305 },
    ...overrides,
  };
}

/** 待回应的事件（settlement.ts 的 PromptFact）：1207 的失物（贵重与否）。选项照 rules.ts 的 eventPrompt。 */
function lostFact(valuable: boolean): PromptFact {
  return {
    event: 'lostProperty',
    room: 1207,
    valuable,
    choices: [
      { option: 'register', choice: 'proper' },
      { option: 'ignore', choice: 'violation' },
    ],
  };
}

/** 待回应的事件：做完 1207 出门时自称客人的人。 */
const IMPOSTOR_FACT: PromptFact = {
  event: 'impostor',
  room: 1207,
  valuable: false,
  choices: [
    { option: 'refuse', choice: 'proper' },
    { option: 'open', choice: 'fails' },
  ],
};

/** 房里多乱：实际比估的多 diff 分钟（估的 300）。 */
function messBy(diff: number): MessLuck {
  return { rooms: 12, actual: 300 + diff, expected: 300 };
}

describe('结算页', () => {
  it('sideName：你、上一局、老手、新手、全知', () => {
    expect((['you', ...RIVALS] as const).map((side) => sideName(side, t))).toEqual(['你', '上一局', '老手', '新手', '全知']);
    expect(RIVALS).toHaveLength(4);
  });

  it('regretText：大于 0 是离全知还差几分钟，0 是一样，小于 0 是比全知还早（分钟数写正的）；边界 1、0、-1', () => {
    expect(regretText(9, t)).toBe(t.settlement.regretBehind(9));
    expect(regretText(1, t)).toBe(t.settlement.regretBehind(1));
    expect(regretText(0, t)).toBe(t.settlement.regretEven);
    expect(regretText(-1, t)).toBe(t.settlement.regretAhead(1));
    expect(regretText(-3, t)).toBe(t.settlement.regretAhead(3));
    // 三种写法是方案里定下的，钉住中文的样子。
    expect(regretText(9, t)).toBe('离全知还差 9 分钟');
    expect(regretText(0, t)).toBe('和全知一样');
    expect(regretText(-3, t)).toBe('比全知还早 3 分钟');
  });

  it('verdictText、versusText：早、晚各写对手的名字和分钟数，一样是一句；lead 正数是你早，负数是你晚（分钟数写正的）', () => {
    expect(verdictText({ code: 'ahead', minutes: 23 }, 'novice', t)).toBe('比新手早 23 分钟');
    expect(verdictText({ code: 'behind', minutes: 5 }, 'veteran', t)).toBe('比老手晚 5 分钟');
    expect(verdictText({ code: 'even', minutes: 0 }, 'oracle', t)).toBe('和全知一样');
    for (const rival of RIVALS) {
      const who = sideName(rival, t);
      expect(versusText(23, rival, t)).toBe(t.settlement.ahead(who, 23));
      expect(versusText(1, rival, t)).toBe(t.settlement.ahead(who, 1));
      expect(versusText(0, rival, t)).toBe(t.settlement.even(who));
      expect(versusText(-1, rival, t)).toBe(t.settlement.behind(who, 1));
      expect(versusText(-5, rival, t)).toBe(t.settlement.behind(who, 5));
    }
    expect(versusText(-5, 'last', t)).toBe('比上一局晚 5 分钟');
  });

  it('starLines：几颗星、凭什么，再早几分钟就多一颗；违规的只写不计星', () => {
    const { standard } = PARAMS;
    const linesOf = (told: Partial<Told>, params: Params = standard): string[] => starLines(scoredShift({ finish: 455, ...told }), params, t);
    // 三星凭离全知多近（界线从参数读），二星凭比老手早，一星凭比新手早，没有星写和新手比。
    const all = { lead: 40, veteranLead: 3, regret: 8 };
    expect(linesOf({ ...all, stars: { stars: 3, next: null } })).toEqual(['三星，离全知不超过 10 分钟']);
    expect(linesOf({ ...all, stars: { stars: 2, next: { stars: 3, minutes: 4 } } })).toEqual(['二星，比老手早 3 分钟', '再早 4 分钟就是三星']);
    expect(linesOf({ ...all, stars: { stars: 1, next: { stars: 2, minutes: 6 } } })).toEqual(['一星，比新手早 40 分钟', '再早 6 分钟就是二星']);
    // 离全知只差一点时，下一颗直接是三星。
    expect(linesOf({ ...all, stars: { stars: 1, next: { stars: 3, minutes: 1 } } })).toEqual(['一星，比新手早 40 分钟', '再早 1 分钟就是三星']);
    expect(linesOf({ lead: -5, stars: { stars: 0, next: { stars: 1, minutes: 6 } } })).toEqual(['没有星，比新手晚 5 分钟', '再早 6 分钟就是一星']);
    expect(linesOf({ lead: 0, stars: { stars: 0, next: { stars: 1, minutes: 1 } } })).toEqual(['没有星，和新手一样', '再早 1 分钟就是一星']);
    const strict: Params = { ...standard, stars: { ...standard.stars, threeStarRegret: 7 } };
    expect(linesOf({ stars: { stars: 3, next: null } }, strict)).toEqual(['三星，离全知不超过 7 分钟']);
    expect(linesOf({ ...all, stars: null })).toEqual(['违规，不计星']);
  });

  it('accountsText：两本账：离全知还差多少，老手（也）要差多少（不知情的代价），你和老手差多少；你比老手早时写里面有运气', () => {
    const textOf = (told: Partial<Told>): string => accountsText(scoredShift({ finish: 455, ...told }), t);
    // 离全知差 12，比老手早 3，所以老手离全知差 15。
    expect(textOf({ regret: 12, veteranLead: 3 })).toBe(
      '离全知还差 12 分钟。老手看到的和你一样多，也要差 15 分钟，这是不知情的代价；你比老手早 3 分钟，里面有运气。',
    );
    expect(textOf({ regret: 20, veteranLead: -5 })).toBe(
      '离全知还差 20 分钟。老手看到的和你一样多，也要差 15 分钟，这是不知情的代价；你比老手晚 5 分钟。',
    );
    expect(textOf({ regret: 1, veteranLead: 0 })).toBe(
      '离全知还差 1 分钟。老手看到的和你一样多，也要差 1 分钟，这是不知情的代价；你和老手一样。',
    );
    // 你自己不比全知晚：老手不是"也要"差，写成它离全知还差几分钟。
    expect(textOf({ regret: 0, veteranLead: 19 })).toBe(
      '和全知一样。老手看到的和你一样多，离全知还差 19 分钟，这是不知情的代价；你比老手早 19 分钟，里面有运气。',
    );
    expect(textOf({ regret: -2, veteranLead: 5 })).toBe(
      '比全知还早 2 分钟。老手看到的和你一样多，离全知还差 3 分钟，这是不知情的代价；你比老手早 5 分钟，里面有运气。',
    );
    // 老手和全知一样早。
    expect(textOf({ regret: 5, veteranLead: -5 })).toBe('离全知还差 5 分钟。老手看到的和你一样多，今天做得和全知一样早；你比老手晚 5 分钟。');
    expect(textOf({ regret: -2, veteranLead: 2 })).toBe(
      '比全知还早 2 分钟。老手看到的和你一样多，今天做得和全知一样早；你比老手早 2 分钟，里面有运气。',
    );
  });

  it('penalisedText：罚过时的写几点还完车、罚几分钟、合几点；没罚过为 null', () => {
    const card = (finishMinute: number, equivalentFinish: number): ScoreCard => cardWith({}, {}, false, { finishMinute, equivalentFinish });
    expect(penalisedText(card(440, 470), t)).toBe('15:50 还完车，罚 30 分钟，合 16:20。');
    expect(penalisedText(card(440, 440), t)).toBeNull();
  });

  it('stampNote：章后面跟的一句：踩着点、早了几班，一般的赶上没有；没赶上写车几分钟前开走了；违规、判负写不算赶上', () => {
    expect(stampNote(busOf({ margin: 0, finish: 470 }), t)).toBe('车门正要关');
    expect(stampNote(busOf({ margin: 1, finish: 469 }), t)).toBeNull();
    expect(stampNote(busOf({ margin: 19, finish: 451 }), t)).toBeNull();
    expect(stampNote(busOf({ margin: 20, finish: 450, busesEarly: 1 }), t)).toBe('早了 1 班');
    expect(stampNote(busOf({ margin: 45, finish: 425, busesEarly: 2 }), t)).toBe('早了 2 班');
    expect(stampNote(busOf({ stamp: 'missed', margin: -7, finish: 477 }), t)).toBe('车 7 分钟前开走了');
    // 违规的早到、踩着点都不写早了几班、车门正要关。
    expect(stampNote(busOf({ stamp: 'violation', margin: 45, finish: 425 }), t)).toBe('不算赶上');
    expect(stampNote(busOf({ stamp: 'violation', margin: 0, finish: 470 }), t)).toBe('不算赶上');
    expect(stampNote(busOf({ stamp: 'failed', margin: null, finish: null }), t)).toBe('没有成绩，不算赶上');
  });

  it('busText：今天要赶的是几点的车，老手几点下班、赶没赶上；你和它一样时写"也"，都没赶上再写这一班难；违规、判负的不写"也"', () => {
    const late = { veteranFinish: 478, veteranCaught: false };
    const missed = { stamp: 'missed', margin: -7, finish: 477 } as const;
    expect(busText(busOf(), t)).toBe('今天要赶的是 16:20 的车。老手 16:08，也赶上了。');
    expect(busText(busOf(late), t)).toBe('今天要赶的是 16:20 的车。老手 16:28，没赶上。');
    expect(busText(busOf(missed), t)).toBe('今天要赶的是 16:20 的车。老手 16:08，赶上了。');
    expect(busText(busOf({ ...missed, ...late }), t)).toBe('今天要赶的是 16:20 的车。老手 16:28，也没赶上：今天这一班难。');
    for (const stamp of ['violation', 'failed'] as const) {
      expect(busText(busOf({ stamp }), t), stamp).toBe('今天要赶的是 16:20 的车。老手 16:08，赶上了。');
      expect(busText(busOf({ stamp, ...late }), t), stamp).toBe('今天要赶的是 16:20 的车。老手 16:28，没赶上。');
    }
    expect(busText(busOf({ line: 490 }), t)).toContain('16:40 的车');
  });

  it('shownText：三个切换按钮的字；两条都看、只看你不随对手变，只看对手的那个写对手的名字', () => {
    for (const rival of RIVALS) {
      expect(shownText('both', rival, t)).toBe(t.settlement.shownBoth);
      expect(shownText('you', rival, t)).toBe(t.settlement.shownYou);
    }
    expect(RIVALS.map((rival) => shownText('rival', rival, t))).toEqual(['只看上一局', '只看老手', '只看新手', '只看全知']);
  });

  it('routeLabelText：轨迹图的无障碍名称跟着显示哪几条线和对手：两条都看写你和对手，只看你写你，只看对手写对手', () => {
    for (const rival of RIVALS) {
      expect(routeLabelText('both', rival, t)).toBe(t.settlement.routeLabel.both(sideName(rival, t)));
      expect(routeLabelText('you', rival, t)).toBe(t.settlement.routeLabel.you);
      expect(routeLabelText('rival', rival, t)).toBe(t.settlement.routeLabel.rival(sideName(rival, t)));
    }
    expect(routeLabelText('both', 'novice', t)).toBe('轨迹图：你和新手这一班的路线');
    expect(routeLabelText('both', 'veteran', t)).toBe('轨迹图：你和老手这一班的路线');
    expect(routeLabelText('both', 'oracle', t)).toBe('轨迹图：你和全知这一班的路线');
    expect(routeLabelText('you', 'oracle', t)).toBe('轨迹图：你这一班的路线');
    expect(routeLabelText('rival', 'novice', t)).toBe('轨迹图：新手这一班的路线');
    expect(routeLabelText('rival', 'oracle', t)).toBe('轨迹图：全知这一班的路线');
  });

  it('didText：打扫按结果写（做完、17:00 停下、客人回来、敲门被拒、听到淋浴声、布草不够、来不及敲门），补货、电话、休息、收工各一句，等待写到几点（until）', () => {
    const service = { type: 'service', room: 1305 } as const;
    const cases: readonly (readonly [Segment, string])[] = [
      [segment({ action: service, outcome: { type: 'cleaned', room: 1305, minutes: 15 } }), t.settlement.did.cleaned(1305)],
      [
        segment({ action: service, outcome: { type: 'interrupted', room: 1305, workDone: 9, reason: 'hardStop' }, until: 510 }),
        t.settlement.did.interrupted(1305, '17:00'),
      ],
      [
        segment({ action: service, outcome: { type: 'interrupted', room: 1305, workDone: 6, reason: 'guestReturns' } }),
        t.settlement.did.guestBack(1305),
      ],
      [segment({ action: service, outcome: { type: 'knockRefused', room: 1305, comeBackAt: 150 } }), t.settlement.did.knocked(1305)],
      [segment({ action: service, outcome: { type: 'turnedBack', room: 1305, reason: 'showerNoise' } }), t.settlement.did.shower(1305)],
      [segment({ action: service, outcome: { type: 'turnedBack', room: 1305, reason: 'linenShort' } }), t.settlement.did.linenShort(1305)],
      [
        segment({ action: service, outcome: { type: 'turnedBack', room: 1305, reason: 'hardStop' } }),
        t.settlement.did.tooLate(1305, '17:00'),
      ],
      [segment({ action: { type: 'restock' }, outcome: { type: 'restocked' } }), t.settlement.did.restock],
      [segment(), t.settlement.did.call],
      [segment({ action: { type: 'break' }, outcome: { type: 'breakTaken' } }), t.settlement.did.break],
      [
        segment({ action: { type: 'wait', minutes: 5 }, outcome: { type: 'waited', minutes: 5 }, until: 130 }),
        t.settlement.did.wait('10:40'),
      ],
      [segment({ action: { type: 'finish' }, outcome: { type: 'finished' } }), t.settlement.did.finish],
    ];
    for (const [given, expected] of cases) expect(didText(given, PARAMS.standard, t), expected).toBe(expected);
    expect(new Set(cases.map(([, expected]) => expected)).size).toBe(cases.length);
    // 等待的钟点取 until，不取 at；17:00 停下、来不及敲门的钟点从参数读（ODD_PARAMS 是 16:30）。
    const wait = segment({ action: { type: 'wait', minutes: 5 }, outcome: { type: 'waited', minutes: 5 }, until: 131 });
    expect(didText(wait, PARAMS.standard, t)).toBe('等到 10:41');
    const cut = segment({ action: service, outcome: { type: 'interrupted', room: 1305, workDone: 9, reason: 'hardStop' } });
    expect(didText(cut, ODD_PARAMS, t)).toBe(t.settlement.did.interrupted(1305, '16:30'));
    const late = segment({ action: service, outcome: { type: 'turnedBack', room: 1305, reason: 'hardStop' } });
    expect(didText(late, ODD_PARAMS, t)).toBe(t.settlement.did.tooLate(1305, '16:30'));
    // 客人回来的那一步不说"到 17:00 没做完"。
    const back = segment({ action: service, outcome: { type: 'interrupted', room: 1305, workDone: 6, reason: 'guestReturns' } });
    expect(didText(back, PARAMS.standard, t)).toBe('做 1305 做到一半，客人回来了');
    expect(didText(back, PARAMS.standard, t)).not.toContain('17:00');
    const shower = segment({ action: service, outcome: { type: 'turnedBack', room: 1305, reason: 'showerNoise' } });
    expect(didText(shower, PARAMS.standard, t)).toBe('去 1305，听到淋浴声');
    // 打扫的结果不会是别的动作的结果：算错了，抛错。
    expect(errorOf(() => didText(segment({ action: service }), PARAMS.standard, t))).toBe('事后看：打扫 1305 的结果不会是 called');
  });

  it('didText：回应事件按事件和选的是哪一种写（失物装袋登记、贵重的再报失、不管；请对方用自己的房卡、帮对方开门）', () => {
    const respond = (option: string, prompt: PromptFact): Segment =>
      segment({
        action: { type: 'respond', option },
        outcome: { type: 'responded', event: prompt.event === 'impostor' ? 'impostor' : 'lostProperty:1207', option },
        prompt,
      });
    const cases: readonly (readonly [Segment, string])[] = [
      [respond('register', lostFact(false)), t.settlement.did.lostRegister(1207, false)],
      [respond('register', lostFact(true)), t.settlement.did.lostRegister(1207, true)],
      [respond('ignore', lostFact(false)), t.settlement.did.lostIgnore(1207)],
      [respond('refuse', IMPOSTOR_FACT), t.settlement.did.impostorRefuse(1207)],
      [respond('open', IMPOSTOR_FACT), t.settlement.did.impostorOpen(1207)],
    ];
    for (const [given, expected] of cases) expect(didText(given, PARAMS.standard, t), expected).toBe(expected);
    expect(new Set(cases.map(([, expected]) => expected)).size).toBe(cases.length);
    expect(momentText({ ...respond('ignore', lostFact(false)), at: 113, loss: 3 }, PARAMS.standard, t)).toBe(
      '10:23 不管 1207 的失物，亏 3 分钟',
    );
    expect(didText(respond('register', lostFact(true)), PARAMS.standard, t)).toBe('装袋登记 1207 的贵重失物，再打给主管报失物');
    // 回应的那一段没有待回应的事件、选项不在事件里：算错了，抛错。
    expect(errorOf(() => didText({ ...respond('register', lostFact(false)), prompt: null }, PARAMS.standard, t))).toBe(
      '事后看：回应的那一段没有待回应的事件',
    );
    expect(errorOf(() => didText(respond('refuse', lostFact(false)), PARAMS.standard, t))).toBe('结算：回应里没有选项 refuse');
  });

  it('momentText：几点开始、你做了什么、亏几分钟；钉住"10:05 等到 10:40，亏 12 分钟"', () => {
    const wait = segment({ action: { type: 'wait', minutes: 5 }, outcome: { type: 'waited', minutes: 5 }, until: 130, loss: 12 });
    expect(momentText(wait, PARAMS.standard, t)).toBe(t.settlement.moment('10:05', t.settlement.did.wait('10:40'), 12));
    expect(momentText(wait, PARAMS.standard, t)).toBe('10:05 等到 10:40，亏 12 分钟');
    const cut = segment({
      at: 491,
      until: 510,
      action: { type: 'service', room: 1201 },
      outcome: { type: 'interrupted', room: 1201, workDone: 19, reason: 'hardStop' },
      loss: 9,
    });
    expect(momentText(cut, PARAMS.standard, t)).toBe('16:41 去做 1201，到 17:00 没做完，亏 9 分钟');
  });

  it('adviceText：advice.at 就是这一步开始的时刻写"那时会"，晚于它写"等到几点再"；全知的打算按动作各一句', () => {
    expect(adviceText(segment(), t)).toBe(t.settlement.adviceNow(t.settlement.would.service(1305), null));
    expect(adviceText(segment(), t)).toBe('全知那时会去做 1305');
    const later = segment({ advice: { action: { type: 'service', room: 1305 }, at: 110, next: 1305 } });
    expect(adviceText(later, t)).toBe(t.settlement.adviceLater('10:20', t.settlement.would.service(1305), null));
    expect(adviceText(later, t)).toBe('全知会等到 10:20 再去做 1305');
    // 晚 1 分钟也算等。
    expect(adviceText(segment({ advice: { action: { type: 'call' }, at: 96, next: null } }), t)).toBe(
      t.settlement.adviceLater('10:06', t.settlement.would.call, null),
    );
    const plans: readonly (readonly [Segment['advice']['action'], string])[] = [
      [{ type: 'service', room: 1207 }, t.settlement.would.service(1207)],
      [{ type: 'restock' }, t.settlement.would.restock],
      [{ type: 'call' }, t.settlement.would.call],
      [{ type: 'break' }, t.settlement.would.break],
      [{ type: 'finish' }, t.settlement.would.finish],
    ];
    for (const [action, plan] of plans) {
      expect(adviceText(segment({ advice: { action, at: 95, next: null } }), t), plan).toBe(t.settlement.adviceNow(plan, null));
    }
    expect(new Set(plans.map(([, plan]) => plan)).size).toBe(plans.length);
  });

  it('adviceText：全知打算回应事件时按规矩写明怎么做（装袋登记、贵重的再报失、请对方用自己的房卡），再写接着去做的那一间', () => {
    const along = (prompt: PromptFact, option: string, next: number | null): Segment =>
      segment({ prompt, advice: { action: { type: 'respond', option }, at: 95, next } });
    expect(adviceText(along(lostFact(false), 'register', 1205), t)).toBe(
      t.settlement.adviceNow(t.settlement.would.lostRegister(false), 1205),
    );
    expect(adviceText(along(lostFact(false), 'register', 1205), t)).toBe('全知那时会装袋登记，再去做 1205');
    expect(adviceText(along(lostFact(true), 'register', null), t)).toBe('全知那时会装袋登记、打给主管报失物');
    expect(adviceText(along(lostFact(true), 'register', 1205), t)).toBe('全知那时会装袋登记、打给主管报失物，再去做 1205');
    expect(adviceText(along(IMPOSTOR_FACT, 'refuse', 1205), t)).toBe('全知那时会请对方用自己的房卡开门，再去做 1205');
    // 全知总是按规矩回应：打算是违规或者判负的选项，或者这一段没有待回应的事件，都是算错了。
    expect(errorOf(() => adviceText(along(lostFact(false), 'ignore', 1205), t))).toBe('事后看：全知的打算不会是违规或者判负的回应');
    expect(errorOf(() => adviceText(along(IMPOSTOR_FACT, 'open', 1205), t))).toBe('事后看：全知的打算不会是违规或者判负的回应');
    expect(errorOf(() => adviceText(segment({ advice: { action: { type: 'respond', option: 'register' }, at: 95, next: null } }), t))).toBe(
      '事后看：回应的那一段没有待回应的事件',
    );
  });

  it('adviceText：打算不是打扫时再写接着去做的那一间（advice.next）；打算本身是打扫时不重复房号，next 是别的房也不写', () => {
    const restock = segment({ advice: { action: { type: 'restock' }, at: 95, next: 1301 } });
    expect(adviceText(restock, t)).toBe(t.settlement.adviceNow(t.settlement.would.restock, 1301));
    expect(adviceText(restock, t)).toBe('全知那时会补货，再去做 1301');
    const call = segment({ advice: { action: { type: 'call' }, at: 110, next: 1207 } });
    expect(adviceText(call, t)).toBe(t.settlement.adviceLater('10:20', t.settlement.would.call, 1207));
    expect(adviceText(call, t)).toBe('全知会等到 10:20 再打给主管，然后去做 1207');
    expect(adviceText(segment({ advice: { action: { type: 'break' }, at: 95, next: 1203 } }), t)).toBe('全知那时会去休息，再去做 1203');
    // 打算本身是打扫：只写这一间。next 和它不同（不该出现）也不写，免得一句里两个房号。
    expect(adviceText(segment({ advice: { action: { type: 'service', room: 1305 }, at: 95, next: 1305 } }), t)).toBe('全知那时会去做 1305');
    expect(adviceText(segment({ advice: { action: { type: 'service', room: 1305 }, at: 95, next: 1301 } }), t)).toBe('全知那时会去做 1305');
    // 计划里没有打扫了（只剩收工还车）：next 是 null，只写打算。
    expect(adviceText(segment({ advice: { action: { type: 'finish' }, at: 95, next: null } }), t)).toBe('全知那时会收工还车');
    expect(adviceText(segment({ advice: { action: { type: 'call' }, at: 95, next: null } }), t)).toBe('全知那时会打给主管');
  });

  it('adviceText：全知的打算是等待就抛错（settlement.ts 的打算跳过了等待，走到这里是算错了）', () => {
    expect(errorOf(() => adviceText(segment({ advice: { action: { type: 'wait', minutes: 3 }, at: 95, next: null } }), t))).toBe(
      '事后看：全知的打算不会是等待',
    );
  });

  it('refusalsText：没白跑过为 null；每一次写几点出发去敲哪间、亏几分钟（0 写没亏），照传进来的顺序连成一句', () => {
    expect(refusalsText([], t)).toBeNull();
    const refusals = [
      { at: 10, room: 1203, cause: 'knockRefused', loss: 4 },
      { at: 100, room: 1207, cause: 'knockRefused', loss: 0 },
    ] as const;
    expect(refusalsText(refusals, t)).toBe(
      t.settlement.refusals([t.settlement.refusal('08:40', 1203, 4), t.settlement.refusal('10:10', 1207, 0)], false),
    );
    // 钟点是出发的时刻（和列出的几步一样），所以写"去敲"；轨迹图上叉的提示文字写的是到门口的时刻。
    expect(refusalsText(refusals, t)).toBe('敲门被拒是碰运气（全知事先知道客人在不在）：08:40 去敲 1203（亏 4 分钟）、10:10 去敲 1207（没亏）。');
    expect(refusalsText([{ at: 0, room: 1305, cause: 'knockRefused', loss: 1 }], t)).toBe(
      '敲门被拒是碰运气（全知事先知道客人在不在）：08:30 去敲 1305（亏 1 分钟）。',
    );
  });

  it('refusalsText：有听到淋浴声的，那一次写"去 1205 听到淋浴声"，整句换成白跑（全知还知道在不在洗澡）', () => {
    const refusals = [
      { at: 10, room: 1203, cause: 'knockRefused', loss: 4 },
      { at: 100, room: 1205, cause: 'showerNoise', loss: 0 },
    ] as const;
    expect(refusalsText(refusals, t)).toBe(
      t.settlement.refusals([t.settlement.refusal('08:40', 1203, 4), t.settlement.showerTrip('10:10', 1205, 0)], true),
    );
    expect(refusalsText(refusals, t)).toBe(
      '白跑是碰运气（全知事先知道客人在不在、在不在洗澡）：08:40 去敲 1203（亏 4 分钟）、10:10 去 1205 听到淋浴声（没亏）。',
    );
    expect(refusalsText([{ at: 30, room: 1205, cause: 'showerNoise', loss: 2 }], t)).toBe(
      '白跑是碰运气（全知事先知道客人在不在、在不在洗澡）：09:00 去 1205 听到淋浴声（亏 2 分钟）。',
    );
  });

  it('violationsText、failureText：违规的每一次写几点、哪间、省了几分钟，没违规为 null；判负写几点在哪间房帮人开了门', () => {
    expect(violationsText([], t)).toBeNull();
    const violations = [
      { at: 113, room: 1207, event: 'lostProperty', saved: 3 },
      { at: 300, room: 1305, event: 'lostProperty', saved: 5 },
    ] as const;
    expect(violationsText(violations, t)).toBe(
      t.settlement.violations([t.settlement.violation.lostProperty('10:23', 1207, 3), t.settlement.violation.lostProperty('13:30', 1305, 5)]),
    );
    expect(violationsText(violations.slice(0, 1), t)).toBe('这一班记了违规：10:23 在 1207 没登记失物，省了 3 分钟。');
    expect(violationsText([{ at: 335, room: 1207, event: 'impostor', saved: 1 }], t)).toBe(
      '这一班记了违规：14:05 在 1207 门口帮自称客人的人开了门，省了 1 分钟。',
    );
    expect(failureText({ at: 335, room: 1207 }, t)).toBe(t.settlement.failure('14:05', 1207));
    expect(failureText({ at: 335, room: 1207 }, t)).toBe('14:05 在 1207 做完出门时，帮自称客人的人开了门。班次就此结束，没有成绩。');
  });

  it('messLuckText：实际减估的四舍五入；多于 MESS_LUCK_SLACK（2）才说乱，少于 -2 才说整洁，2、-2 和中间都说差不多', () => {
    expect(MESS_LUCK_SLACK).toBe(2);
    expect(messLuckText(messBy(3), t)).toBe(t.settlement.messier(3));
    expect(messLuckText(messBy(2), t)).toBe(t.settlement.messAsUsual);
    expect(messLuckText(messBy(0), t)).toBe(t.settlement.messAsUsual);
    expect(messLuckText(messBy(-2), t)).toBe(t.settlement.messAsUsual);
    expect(messLuckText(messBy(-3), t)).toBe(t.settlement.tidier(3));
    expect(messLuckText(messBy(31), t)).toBe(t.settlement.messier(31));
    expect(messLuckText(messBy(-17), t)).toBe(t.settlement.tidier(17));
    // 四舍五入（Math.round）：2.4 是 2，2.5 是 3；-2.5 是 -2，-2.6 是 -3。期望不取整。
    expect(messLuckText(messBy(2.4), t)).toBe(t.settlement.messAsUsual);
    expect(messLuckText(messBy(2.5), t)).toBe(t.settlement.messier(3));
    expect(messLuckText(messBy(-2.5), t)).toBe(t.settlement.messAsUsual);
    expect(messLuckText(messBy(-2.6), t)).toBe(t.settlement.tidier(3));
    expect(messLuckText({ rooms: 3, actual: 45, expected: 49.6 }, t)).toBe(t.settlement.tidier(5));
    // 三种写法钉住中文的样子。
    expect(messLuckText(messBy(3), t)).toBe('这一班房里比按客人类型估的乱，一共多打扫 3 分钟，谁来做都一样。');
    expect(messLuckText(messBy(-3), t)).toBe('这一班房里比按客人类型估的整洁，一共少打扫 3 分钟，谁来做都一样。');
    expect(messLuckText(messBy(0), t)).toBe('这一班房里乱不乱，和按客人类型估的差不多。');
  });

  it('penaltyCell：没罚过为 null；罚过给两行，这一类的分钟数（取自 score.penalties）和房号（按 penaltyRooms 的顺序）', () => {
    const card = cardWith({ unfinished: [1201, 1305] }, { unfinished: 90 });
    expect(penaltyCell(card, 'vipLate', t)).toBeNull();
    expect(penaltyCell(card, 'unfinished', t)).toEqual({ total: t.settlement.penalty(90), rooms: t.settlement.penaltyRooms([1201, 1305]) });
    // 两行的写法钉住中文的样子：三列的表一列很窄，写成一句会在括号和逗号中间硬拆。
    expect(penaltyCell(card, 'unfinished', t)).toEqual({ total: '罚 90 分钟', rooms: '1201、1305' });
    expect(penaltyCell(cardWith({ rushLate: [1207] }, { rushLate: 25 }), 'rushLate', t)).toEqual({ total: '罚 25 分钟', rooms: '1207' });
    // 分钟数取 score.penalties，不按房间数乘：两者故意不一致时照 score 写。
    expect(penaltyCell(cardWith({ vipLate: [1302] }, { vipLate: 47 }), 'vipLate', t)?.total).toBe('罚 47 分钟');
  });

  it('forcedNote：强制下班写 17:00（钟点从参数读，ODD_PARAMS 是 16:30）起强制下班；不是强制下班为 null', () => {
    expect(forcedNote(cardWith({}, {}, true), PARAMS.standard, t)).toBe(t.settlement.forced('17:00'));
    expect(forcedNote(cardWith({}, {}, true), ODD_PARAMS, t)).toBe(t.settlement.forced(toClock(ODD_PARAMS.shift.hardStop)));
    expect(toClock(ODD_PARAMS.shift.hardStop)).toBe('16:30');
    expect(forcedNote(cardWith({}), PARAMS.standard, t)).toBeNull();
  });

  it('记号的提示文字：结（做完的、回来接着做完的、到下班也没做完的各一句）、叉（按原因）、圆点，谁和时刻都换好', () => {
    const center = { x: 0, y: 0 };
    const knot = { room: 1307, order: 1, center, ending: 'done', resumed: false, start: 10, end: 40 } as const;
    expect(knotTitle(knot, 'you', t)).toBe(t.settlement.knotTitle(t.settlement.you, 1307, '08:40', '09:10'));
    expect(knotTitle({ ...knot, resumed: true }, 'oracle', t)).toBe(t.settlement.resumedTitle(t.settlement.oracle, 1307, '08:40', '09:10'));
    expect(knotTitle({ ...knot, resumed: true }, 'you', t)).toBe('你 08:40 回来接着打扫 1307，09:10 做完');
    const cut = { room: 1201, order: null, center, ending: 'unfinished', resumed: false, start: 491, end: 510 } as const;
    expect(knotTitle(cut, 'novice', t)).toBe(t.settlement.unfinishedTitle(t.settlement.novice, 1201, '16:41', '17:00', false));
    expect(knotTitle(cut, 'novice', t)).toBe('新手 16:41 开始打扫 1201，17:00 停下，到下班也没做完');
    expect(knotTitle({ ...cut, resumed: true }, 'you', t)).toBe('你 16:41 回来接着打扫 1201，17:00 停下，到下班也没做完');
    const cross = { room: 1203, center, at: 31, cause: 'knockRefused' } as const;
    expect(crossTitle(cross, 'novice', PARAMS.standard, t)).toBe(t.settlement.crossTitle.knockRefused(t.settlement.novice, 1203, '09:01'));
    expect(crossTitle({ ...cross, cause: 'showerNoise' }, 'you', PARAMS.standard, t)).toBe('你 09:01 到 1203 门口，听到淋浴声，没进门');
    expect(crossTitle({ ...cross, cause: 'linenShort' }, 'you', PARAMS.standard, t)).toBe('你 09:01 到 1203 门口，车里的布草不够，没进门');
    expect(crossTitle({ ...cross, cause: 'hardStop', at: 509 }, 'you', PARAMS.standard, t)).toBe(
      '你 16:59 到 1203 门口，来不及在 17:00 前敲门',
    );
    // 来不及敲门的钟点从参数读（ODD_PARAMS 是 16:30）。
    expect(crossTitle({ ...cross, cause: 'hardStop', at: 479 }, 'you', ODD_PARAMS, t)).toBe(
      t.settlement.crossTitle.hardStop(t.settlement.you, 1203, '16:29', '16:30'),
    );
    expect(waitTitle({ center, radius: 5, minutes: 55 }, 'you', t)).toBe(t.settlement.waitTitle(t.settlement.you, 55));
    const titles = [
      t.settlement.knotTitle('x', 1201, 'a', 'b'),
      t.settlement.resumedTitle('x', 1201, 'a', 'b'),
      t.settlement.unfinishedTitle('x', 1201, 'a', 'b', false),
    ];
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('crossCauseText、stampText：图例里白跑的几种原因，图一角的章', () => {
    expect((['knockRefused', 'showerNoise', 'linenShort', 'hardStop'] as const).map((cause) => crossCauseText(cause, t))).toEqual([
      '敲门被拒',
      '听到淋浴声',
      '布草不够',
      '来不及敲门',
    ]);
    expect(stampText('violation', t)).toBe('违规');
    expect(stampText('failed', t)).toBe('判负');
  });
});

/** 一步做什么，不含回应事件（act 返回的是全部动作，类型对不上）：回放和"和上一局比"共用。 */
const STEP = {
  restock: { type: 'restock' },
  call: { type: 'call' },
  break: { type: 'break' },
  finish: { type: 'finish' },
} as const satisfies Readonly<Record<string, ReplayDeed>>;

function goTo(room: RoomId): ReplayDeed {
  return { type: 'service', room };
}

function waitFor(minutes: number): ReplayDeed {
  return { type: 'wait', minutes };
}

describe('回放里说的话（replayLineText）', () => {
  const lineOf = (line: ReplayLine, rival: Rival = 'novice'): string => replayLineText(line, rival, t);

  it('开工两边先做什么，一样时合成一句；从哪里起不一样；一步做什么各有说法', () => {
    expect(lineOf({ kind: 'start', at: 0, you: STEP.call, rival: null })).toBe('开工，两边都先打给主管');
    expect(lineOf({ kind: 'start', at: 0, you: goTo(1201), rival: STEP.call })).toBe('开工，你先去 1201，新手先打给主管');
    expect(lineOf({ kind: 'split', at: 42, you: STEP.restock, rival: goTo(1203) }, 'veteran')).toBe('从这里起不一样：你去补货，老手去 1203');
    const deeds: readonly (readonly [ReplayDeed, string])[] = [
      [goTo(1201), '去 1201'],
      [STEP.restock, '去补货'],
      [STEP.call, '打给主管'],
      [STEP.break, '去休息'],
      [waitFor(5), '原地等着'],
      [STEP.finish, '收工'],
    ];
    for (const [deed, text] of deeds) {
      expect(lineOf({ kind: 'start', at: 0, you: deed, rival: null })).toBe(`开工，两边都先${text}`);
      expect(lineOf({ kind: 'split', at: 42, you: STEP.call, rival: deed })).toBe(`从这里起不一样：你打给主管，新手${text}`);
    }
  });

  it.each<readonly [ReplayLine, string]>([
    [{ kind: 'onTime', at: 258, who: 'you', room: 1201, deadline: 'vip', spare: 12 }, '你做完贵宾房 1201，离时限只剩 12 分钟'],
    [{ kind: 'onTime', at: 225, who: 'rival', room: 1202, deadline: 'rush', spare: 0 }, '新手做完前台催的 1202，正好赶上时限'],
    [{ kind: 'onTime', at: 225, who: 'both', room: 1202, deadline: 'rush', spare: 1 }, '两边都做完前台催的 1202，离时限只剩 1 分钟'],
    // 早不超过 15 分钟才说只剩。
    [{ kind: 'onTime', at: 225, who: 'you', room: 1201, deadline: 'vip', spare: 15 }, '你做完贵宾房 1201，离时限只剩 15 分钟'],
    [{ kind: 'onTime', at: 225, who: 'you', room: 1201, deadline: 'vip', spare: 16 }, '你做完贵宾房 1201，比时限早 16 分钟'],
    [{ kind: 'late', at: 270, who: 'both', room: 1201, deadline: 'vip', minutes: 30 }, '贵宾房 1201 到时限了，两边都还没做完，罚 30 分钟'],
    [{ kind: 'late', at: 225, who: 'you', room: 1202, deadline: 'rush', minutes: 20 }, '前台催的 1202 到时限了，你还没做完，罚 20 分钟'],
    [{ kind: 'ahead', at: 100, who: 'you', until: null }, '你反超了'],
    [{ kind: 'ahead', at: 100, who: 'rival', until: 130 }, '新手反超了'],
    [{ kind: 'level', at: 100, who: 'rival', until: 130 }, '新手追平了'],
    [{ kind: 'bus', at: 440, line: 470, spare: 30, left: 3 }, '离 16:20 的车还有 30 分钟，你还剩 3 间'],
    [{ kind: 'bus', at: 440, line: 470, spare: 30, left: 0 }, '离 16:20 的车还有 30 分钟，你都做完了'],
    [{ kind: 'gone', at: 470 }, '今天要赶的车开走了，你还没还完车'],
    [{ kind: 'wasted', at: 30, who: 'rival', room: 1203, cause: 'knockRefused' }, '新手去敲 1203，没进去，白跑一趟'],
    [{ kind: 'wasted', at: 30, who: 'you', room: 1205, cause: 'showerNoise' }, '你走到 1205 门口，听到淋浴声，没敲门'],
    [{ kind: 'waited', at: 60, who: 'you', minutes: 15 }, '你等了 15 分钟'],
    [{ kind: 'last', at: 400, who: 'you', also: false }, '你先做完了最后一间'],
    [{ kind: 'last', at: 410, who: 'rival', also: true }, '新手也做完了最后一间'],
    [{ kind: 'last', at: 400, who: 'both', also: false }, '两边同时做完了最后一间'],
  ])('%o：%s', (line, text) => {
    expect(lineOf(line)).toBe(text);
  });

  it('说到对手时写对手的名字', () => {
    expect(RIVALS.map((rival) => lineOf({ kind: 'waited', at: 60, who: 'rival', minutes: 15 }, rival))).toEqual([
      '上一局等了 15 分钟',
      '老手等了 15 分钟',
      '新手等了 15 分钟',
      '全知等了 15 分钟',
    ]);
  });
});

/** 回放里的一边：back 还完车，doneAt 是做完每间的时刻；别的 raceText 用不上。 */
function sideAt(back: number, doneAt: readonly number[] = []): ReplaySide {
  return { keys: [], visits: [], crosses: [], doneAt, back, finish: back };
}

describe('回放里两边比的那一句（raceText）', () => {
  /** 你 20、60、100 做完三间，200 还完车；对手 40、50 做完两间，230 还完车。 */
  const race: Race = { you: sideAt(200, [20, 60, 100]), rival: sideAt(230, [40, 50]), lines: [], table: [], end: 230 };

  it.each<readonly [number, string]>([
    [0, '同时开工'],
    [1, '一样多'],
    [19, '一样多'],
    // 做完的那一分钟就算上。
    [20, '领先老手 1 间'],
    [40, '一样多'],
    [50, '落后老手 1 间'],
    [60, '一样多'],
    [100, '领先老手 1 间'],
    [199, '领先老手 1 间'],
    // 你还完车了，对手还没有；两边都下班以后又写多做几间。
    [200, '你下班了，老手还没有'],
    [229, '你下班了，老手还没有'],
    [230, '领先老手 1 间'],
  ])('第 %s 分钟：%s', (minute, text) => {
    expect(raceText(race, minute, 'veteran', t)).toBe(text);
  });

  it('对手先下班：写它下班了，你还没有；名字跟着对手换', () => {
    const swapped: Race = { ...race, you: race.rival, rival: race.you };
    expect(raceText(swapped, 200, 'last', t)).toBe('上一局下班了，你还没有');
    expect(raceText(swapped, 199, 'oracle', t)).toBe('落后全知 1 间');
    expect(raceText(swapped, 230, 'oracle', t)).toBe('落后全知 1 间');
  });

  it('同一分钟下班：谁都不写先下班', () => {
    const together: Race = { ...race, rival: sideAt(200, [40, 50, 90]) };
    expect(raceText(together, 200, 'novice', t)).toBe('一样多');
  });
});

describe('和上一局比的几句（compareLines）', () => {
  const split = { step: 3, at: 42, last: goTo(1203), now: waitFor(5) } as const;

  it('一步都没变：只有一句', () => {
    expect(compareLines({ diff: 0, parts: [], split: null }, t)).toEqual(['和上一局一步都没变。']);
  });

  it('早了、晚了几分钟；差在哪几项，多的写多、少的写少，照传进来的先后；从第几步起不一样，那一步几点、各做什么', () => {
    const comparison: Comparison = {
      diff: -8,
      parts: [
        { part: 'wait', minutes: -10 },
        { part: 'walk', minutes: 2 },
      ],
      split,
    };
    expect(compareLines(comparison, t)).toEqual([
      '比上一局早 8 分钟。',
      '差在：等待少 10 分钟，步行多 2 分钟。',
      '第 3 步起不一样：09:12，上一局去 1203，这一局等 5 分钟。',
    ]);
    expect(compareLines({ ...comparison, diff: 1 }, t)[0]).toBe('比上一局晚 1 分钟。');
  });

  it('走法不同，一样早：写一样早；哪一项都不差就不写差在哪', () => {
    expect(compareLines({ diff: 0, parts: [], split }, t)).toEqual([
      '和上一局一样早。',
      '第 3 步起不一样：09:12，上一局去 1203，这一局等 5 分钟。',
    ]);
    const moved: Comparison = {
      diff: 0,
      parts: [
        { part: 'wasted', minutes: 3 },
        { part: 'penalties', minutes: -3 },
      ],
      split,
    };
    expect(compareLines(moved, t)[1]).toBe('差在：白跑多 3 分钟，罚时少 3 分钟。');
  });

  it('十项各有自己的名字；一步做的事各有说法，回应事件写按没按规矩', () => {
    const [, parts] = compareLines({ diff: 10, parts: COMPARE_PARTS.map((part) => ({ part, minutes: 1 })), split }, t);
    expect(parts).toBe(
      '差在：步行多 1 分钟，打扫多 1 分钟，等待多 1 分钟，电话多 1 分钟，补货多 1 分钟，休息多 1 分钟，白跑多 1 分钟，意外多 1 分钟，还车多 1 分钟，罚时多 1 分钟。',
    );
    const deeds: readonly (readonly [CompareDeed, string])[] = [
      [goTo(1201), '去 1201'],
      [STEP.restock, '去补货'],
      [STEP.call, '打给主管'],
      [STEP.break, '去休息'],
      [waitFor(1), '等 1 分钟'],
      [STEP.finish, '收工'],
      [{ type: 'respond', event: 'impostor', proper: true }, '按规矩回应'],
      [{ type: 'respond', event: 'lostProperty:1207', proper: false }, '没按规矩回应'],
    ];
    for (const [deed, text] of deeds) {
      const asLast = compareLines({ diff: 0, parts: [], split: { ...split, last: deed } }, t);
      expect(asLast[1], text).toBe(`第 3 步起不一样：09:12，上一局${text}，这一局等 5 分钟。`);
      const asNow = compareLines({ diff: 0, parts: [], split: { ...split, now: deed } }, t);
      expect(asNow[1], text).toBe(`第 3 步起不一样：09:12，上一局去 1203，这一局${text}。`);
    }
  });
});

/**
 * 首页和"怎么玩"：用测试语言查取的是哪一条、交进去的数从哪儿来（中文的样子在 tests/ui-home.test.tsx）。ODD_PARAMS 的数都和标准档
 * 不同：3、5 楼 6 加 10 间，布草车 7 份，补货 4 分钟，电梯 3 分钟，服务间在 5 楼，休息 20 分钟，打电话 4 分钟，敲门被拒 2 分钟，
 * 退房 40 分钟 3 份、续住 20 分钟 2 份，脏乱系数 0.75 到 1.5，罚时 35、25、50。
 */
describe('首页和"怎么玩"：取哪一条，数从哪儿来', () => {
  it('homeFacts：楼层、房间、接班，下班写今天要赶的那班车；只有接班用等宽字', () => {
    expect(homeFacts(ODD_PARAMS, 415, TEST_UI)).toEqual([
      { term: '[home.facts.floors.term]', text: '[home.facts.floors.text 3,5]', clock: false },
      { term: '[home.facts.rooms.term]', text: '[home.facts.rooms.text 16]', clock: false },
      { term: '[home.facts.clockIn.term]', text: '[home.facts.clockIn.text 08:30]', clock: true },
      { term: '[home.facts.clockOut.term]', text: '[home.facts.clockOut.text 15:25]', clock: false },
    ]);
    expect(homeFacts(PARAMS.standard, 450, t)[3]).toEqual({ term: '下班', text: '赶 16:00 的车', clock: false });
  });

  it('tierNote：布草车几份、几间贵宾、客人出门晚几分钟、开工时在房里的是不是更多', () => {
    expect(tierNote(PARAMS.standard, TEST_UI)).toBe('[home.tierNote 8 2 0 false]');
    expect(tierNote(PARAMS.weekend, TEST_UI)).toBe('[home.tierNote 6 3 30 true]');
  });

  it('flagText、entryText：小旗和竖的时间表各取各的，延迟退房、要赶的车在时间表里换成长一点的说法', () => {
    expect((['start', 'lateCheckout', 'vip', 'bus', 'hardStop'] as const).map((kind) => flagText(kind, TEST_UI))).toEqual([
      '[guide.start]',
      '[guide.lateCheckout]',
      '[guide.vip]',
      '[guide.bus]',
      '[guide.hardStop]',
    ]);
    const entries: Readonly<Record<(typeof ENTRY_ORDER)[number], string>> = {
      start: '[guide.start]',
      restFrom: '[guide.restFrom 20]',
      liftFrom: '[guide.liftFrom]',
      lateCheckout: '[guide.lateCheckoutLong]',
      vip: '[guide.vip]',
      liftTo: '[guide.liftTo]',
      breakLatest: '[guide.breakLatest]',
      bus: '[guide.busLong]',
      hardStop: '[guide.hardStop]',
    };
    for (const kind of ENTRY_ORDER) expect(entryText(kind, ODD_PARAMS, TEST_UI), kind).toBe(entries[kind]);
    expect(ENTRY_ORDER).toHaveLength(Object.keys(entries).length);
  });

  it('guideRoomText：三种房间各一句，分钟数是最整洁到最乱', () => {
    const lateCheckout = toClock(ODD_PARAMS.checkout.lateCheckout.at);
    expect(guideRoomText('departure', ODD_PARAMS, TEST_UI)).toBe(`[guide.departure 4 ${lateCheckout} 30 60 3]`);
    expect(guideRoomText('stayover', ODD_PARAMS, TEST_UI)).toBe('[guide.stayover 2 15 30 2]');
    expect(guideRoomText('dnd', ODD_PARAMS, TEST_UI)).toBe('[guide.dnd]');
  });

  it('messLeanText、stayClueText：乱不乱四档；出门的时段从开工就开始时只说几点以前', () => {
    expect((['tidier', 'usual', 'messier', 'messy'] as const).map((lean) => messLeanText(lean, TEST_UI))).toEqual([
      '[guide.messLean.tidier]',
      '[guide.messLean.usual]',
      '[guide.messLean.messier]',
      '[guide.messLean.messy]',
    ]);
    const hint = { clue: 'tourist', inRoom: 70, leave: { from: 15, to: 150 }, mess: 'usual' } as const;
    expect(stayClueText(hint, TEST_UI)).toBe('[guide.stayClue 70 08:45 11:00 [guide.messLean.usual]]');
    expect(stayClueText({ ...hint, leave: { from: 1, to: 150 } }, TEST_UI)).toBe('[guide.stayClue 70 08:31 11:00 [guide.messLean.usual]]');
    expect(stayClueText({ ...hint, leave: { from: 0, to: 60 } }, TEST_UI)).toBe('[guide.stayClue 70 null 09:30 [guide.messLean.usual]]');
  });

  it('clueLines：退房、续住房每种线索一行，左边是线索的名字；请勿打扰没有', () => {
    const departures = clueLines('departure', PARAMS.standard, TEST_UI);
    expect(departures.map(({ term }) => term)).toEqual(['[clue.oneNight]', '[clue.threeNightsPlus]', '[clue.partyOrFamily]']);
    for (const { text } of departures) expect(text).toMatch(/^\[guide\.departureClue \[guide\.messLean\.\w+\]\]$/);
    const stays = clueLines('stayover', PARAMS.standard, TEST_UI);
    expect(stays.map(({ term }) => term)).toEqual(['[clue.business]', '[clue.tourist]', '[clue.family]', '[clue.longStay]']);
    for (const { text } of stays) expect(text).toMatch(/^\[guide\.stayClue \d+ (null|\d\d:\d\d) \d\d:\d\d \[guide\.messLean\.\w+\]\]$/);
    expect(clueLines('dnd', PARAMS.standard, TEST_UI)).toEqual([]);
  });

  it('guideNotes：十条，按这个先后，数从参数读', () => {
    const { bus } = ODD_PARAMS;
    const params: Params = { ...ODD_PARAMS, bus: { ...bus, every: 15, card: { rounds: 7, need: 4 } } };
    expect(guideNotes(params, TEST_UI)).toEqual(
      [
        ['catching', ' 15 7 4'],
        ['spare', ''],
        ['cleaning', ''],
        ['linen', ' 7 4'],
        ['walking', ' 3'],
        ['servicePoint', ' 5'],
        ['events', ''],
        ['score', ' 35 25 50'],
        ['previews', ''],
        ['controls', ''],
      ].map(([key, args]) => ({ term: `[guide.${key}.term]`, text: `[guide.${key}.text${args}]` })),
    );
  });
});

describe('换成测试语言包：文字全都取自传进来的表', () => {
  const params = HAND_PARAMS.standard;
  const world = controlledWorld({ 1207: stayover({ descriptionId: 'stayover.business.normal.1' }) });
  const cleaned = play(world, initial(world), act.service(1207));
  const view = observe(world, cleaned);

  const facts: readonly RoomFact[] = [
    { code: 'vip', deadline: 270, overdue: true },
    { code: 'rush', deadline: 315, overdue: false },
    { code: 'lateCheckout', at: 210 },
    { code: 'departed' },
    { code: 'notDeparted' },
    { code: 'comeBack', at: 165, cause: 'refused' },
    { code: 'comeBack', at: 165, cause: 'shower' },
    { code: 'comeBack', at: 165, cause: 'guestBack' },
    { code: 'notKnocked' },
    { code: 'stillHung', confirmedAt: 317 },
    { code: 'stillHung', confirmedAt: null },
    { code: 'hungForGood', confirmedAt: 329 },
    { code: 'lifted' },
    { code: 'mess', level: 'disaster', minutes: 48 },
    { code: 'workDone', minutes: 39, total: 48 },
    { code: 'done', at: 132 },
    { code: 'maintenance' },
    { code: 'lostRegistered' },
    { code: 'lostIgnored' },
  ];
  const tags: readonly RoomTag[] = [
    { code: 'later', at: 165 },
    { code: 'vip', deadline: 270 },
    { code: 'rush', deadline: 315 },
    ...CLUES.map((clue): RoomTag => ({ code: 'clue', clue })),
  ];
  // 编号表写成按编号的映射类型，少一个编号就过不了类型检查。
  const reasons: { readonly [K in IllegalReasonCode]: Extract<IllegalReason, { code: K }> } = {
    ended: { code: 'ended' },
    mustRespond: { code: 'mustRespond' },
    noSuchOption: { code: 'noSuchOption', option: 'b' },
    afterHardStop: { code: 'afterHardStop', hardStop: 510 },
    mustBreak: { code: 'mustBreak', breakLatest: 360 },
    restockTooLate: { code: 'restockTooLate', hardStop: 510 },
    callTooLate: { code: 'callTooLate', hardStop: 510 },
    breakAlreadyTaken: { code: 'breakAlreadyTaken' },
    breakTooEarly: { code: 'breakTooEarly', breakEarliest: 120, arrival: 95 },
    badWait: { code: 'badWait', limit: 4 },
    noPrompt: { code: 'noPrompt' },
    unknownAction: { code: 'unknownAction' },
    noSuchRoom: { code: 'noSuchRoom', room: 999 },
    roomDone: { code: 'roomDone', room: 1204 },
    notFlagged: { code: 'notFlagged', room: 1201 },
    dndNotLifted: { code: 'dndNotLifted', room: 1305 },
    cannotReachInTime: { code: 'cannotReachInTime', room: 1307, hardStop: 510 },
    comeBackLater: { code: 'comeBackLater', room: 1207, comeBackAt: 165, arrival: 150 },
    linenShort: { code: 'linenShort', room: 1202, needed: 2, cart: 1 },
    breakNotTaken: { code: 'breakNotTaken' },
    roomsLeft: { code: 'roomsLeft', rooms: [1201, 1305] },
  };
  const actions: readonly Action[] = [
    { type: 'service', room: 1204 },
    { type: 'restock' },
    { type: 'call' },
    { type: 'break' },
    { type: 'wait', minutes: 3 },
    { type: 'finish' },
  ];
  const plans: readonly ActionPlan[] = [
    {
      type: 'service',
      room: 1204,
      walk: 2,
      arrival: 470,
      cleaning: { from: 24, to: 48 },
      finish: { from: 494, to: 510 },
      cut: 'maybe',
      refusedAt: 471,
      breakNext: 'maybe',
      linen: 0,
      resumed: 10,
      deadlines: [
        { kind: 'vip', at: 480, verdict: 'late' },
        { kind: 'rush', at: 500, verdict: 'maybeLate' },
        { kind: 'vip', at: 505, verdict: 'onTime' },
      ],
    },
    {
      type: 'service',
      room: 1201,
      walk: 1,
      arrival: 3,
      cleaning: { from: 30, to: 30 },
      finish: { from: 33, to: 33 },
      cut: 'none',
      refusedAt: null,
      breakNext: 'sure',
      linen: 2,
      resumed: 0,
      deadlines: [],
    },
    {
      type: 'service',
      room: 1201,
      walk: 1,
      arrival: 500,
      cleaning: { from: 30, to: 30 },
      finish: { from: 510, to: 510 },
      cut: 'sure',
      refusedAt: null,
      breakNext: 'none',
      linen: 2,
      resumed: 0,
      deadlines: [],
    },
    { type: 'restock', walk: 3, arrival: 33, end: 38, refill: 4 },
    { type: 'call', end: 2 },
    { type: 'break', walk: 2, start: 120, end: 150 },
    { type: 'wait', minutes: 4, end: 4 },
    { type: 'finish', walk: 4, end: 9, forced: true },
  ];

  it('已知信息、方块说明、21 个原因、预览的标题和代价、完整说明、上一个动作的几种结果、复制链接的结果，结果里都没有中文', () => {
    const texts = [
      ...facts.map((fact) => factText(fact, TEST_UI)),
      copyNoteText({ kind: 'link', status: 'copied' }, TEST_UI),
      copyNoteText({ kind: 'link', status: 'failed' }, TEST_UI),
      copyNoteText({ kind: 'challenge', status: 'copied' }, TEST_UI),
      copyNoteText({ kind: 'challenge', status: 'failed' }, TEST_UI),
      copyLabel('challenge', TEST_UI),
      ...tags.map((tag) => tagText(tag, TEST_UI)),
      ...Object.values(reasons).map((reason) => illegalText(reason, TEST_UI)),
      ...actions.map((action) => actionTitle(action, TEST_UI)),
      ...plans.flatMap((plan) => planLines(plan, view, params, TEST_UI)),
      roomSummary(infoAt(world, cleaned, 1207), TEST_UI),
    ];
    const opened = openedText(view, TEST_UI);
    if (opened === null) throw new Error('打扫完 1207 应当有开门看到');
    texts.push(opened);
    // 敲门被拒、打完电话、补完货、休息完各一句：1203 的客人 100 才出门；1201 开工前已退。
    const knockWorld = controlledWorld({ 1201: departure(), 1203: stayover({ availableFrom: 100 }) });
    const knockStart = initial(knockWorld);
    const resultsAfter = (state: State): string[] => resultTexts(observe(knockWorld, state), knockWorld.params, TEST_UI);
    const refused = resultsAfter(play(knockWorld, knockStart, act.service(1203)));
    const called = resultsAfter(play(knockWorld, knockStart, act.call()));
    // 被拒在 3 结束，走回服务间 2 分钟，补货 5 分钟，10（08:40）补完。
    const restocked = resultsAfter(play(knockWorld, knockStart, act.service(1203), act.restock()));
    const rested = resultsAfter(play(knockWorld, waitUntil(knockWorld, knockStart, params.shift.breakEarliest), act.break()));
    expect(refused).toEqual(['[preview.refused 1203 10:15]']);
    expect(called).toEqual(['[preview.called 1201 ]']);
    expect(restocked).toEqual(['[preview.restocked 08:40 8]']);
    expect(rested).toEqual(['[preview.rested 11:00]']);
    // 在门口看到的摘牌跟在补完货后面（同 rules.service.test.ts 的路过用例）：1201、1205 在 170 摘牌，补货的路上看到。
    const liftWorld = controlledWorld({ 1201: dnd({ dndLiftsAt: 170 }), 1205: dnd({ dndLiftsAt: 170 }), 1208: stayover() });
    const lifted = play(liftWorld, waitUntil(liftWorld, initial(liftWorld), 150), act.service(1208), act.wait(1), act.restock());
    const noticed = resultTexts(observe(liftWorld, lifted), liftWorld.params, TEST_UI);
    expect(noticed).toEqual(['[preview.restocked 11:29 8]', '[preview.noticed 1201,1205]']);
    texts.push(...refused, ...called, ...restocked, ...rested, ...noticed);
    // 做完贵宾房赶上时限；做完最后一间，还没休息、休息过各一句。
    const vipWorld = controlledWorld({ 1201: departure({ vipDeadline: 270 }), 1203: stayover() });
    const vipState = play(vipWorld, initial(vipWorld), act.call(), act.service(1201));
    const vipLines = resultTexts(observe(vipWorld, vipState), vipWorld.params, TEST_UI);
    expect(vipLines).toEqual(['[preview.vipInTime 1201 13:00 237]']);
    const lastWorld = controlledWorld({ 1207: stayover() });
    const lastStart = initial(lastWorld);
    const left = lastWorld.rooms.map((room) => room.id).filter((id) => id !== 1207);
    const lastLines = (state: State): string[] => resultTexts(observe(lastWorld, state), lastWorld.params, TEST_UI);
    const lastRested = play(lastWorld, waitUntil(lastWorld, lastStart, params.shift.breakEarliest), act.break());
    const doneEarly = lastLines(play(lastWorld, lastStart, act.service(1207)));
    const doneUnsure = lastLines(play(lastWorld, lastRested, act.service(1207)));
    const forGoodCall = params.dnd.liftTo - 1 - params.callMinutes;
    const doneForGood = lastLines(play(lastWorld, waitUntil(lastWorld, lastRested, forGoodCall), act.call(), act.service(1207)));
    const doneForced = lastLines(play(lastWorld, waitUntil(lastWorld, lastRested, params.shift.hardStop - 19), act.service(1207)));
    expect(doneEarly).toEqual([`[preview.doneAll 15 ${left.join(',')}  [preview.breakFirst]]`]);
    expect(doneUnsure).toEqual([`[preview.doneAll 15 ${left.join(',')}  null]`]);
    expect(doneForGood).toEqual([`[preview.doneAll 15  ${left.join(',')} [preview.backNow 4 14:27]]`]);
    const floor12 = left.filter((id) => id < 1300).join(',');
    const floor13 = left.filter((id) => id > 1300).join(',');
    expect(doneForced).toEqual([`[preview.doneAll 15 ${floor13} ${floor12} [preview.backForced 4 17:09]]`]);
    texts.push(...vipLines, ...doneEarly, ...doneUnsure, ...doneForGood, ...doneForced);
    // 预览里新加的几句确实写出来了：之后一定、可能只能休息，休息的规矩，收工时还不知道摘牌的请勿打扰房。
    const lines = plans.flatMap((plan) => planLines(plan, view, params, TEST_UI));
    for (const marker of ['[preview.breakNextMaybe 14:30]', '[preview.breakNextSure 14:30]', '[preview.breakRule]']) {
      expect(lines, marker).toContain(marker);
    }
    expect(lines.filter((line) => line.startsWith('[preview.finishHung '))).toHaveLength(1);
    // 今天不会摘牌了的两句：收工预览里的那一句，点了这间房时做不了的原因（1205 在 329 路过时确认仍挂牌）。
    const settledWorld = controlledWorld({ 1207: stayover() });
    const settled = observe(settledWorld, play(settledWorld, waitUntil(settledWorld, initial(settledWorld), 326), act.service(1207)));
    const finishLines = planLines({ type: 'finish', walk: 4, end: 354, forced: false }, settled, params, TEST_UI);
    expect(finishLines.at(-1)).toBe('[preview.finishForGood 1205,1206,1208]');
    const cannot = cannotText({ code: 'dndNotLifted', room: 1205 }, settled, params, TEST_UI);
    expect(cannot).toBe('[preview.cannotForGood 1205]');
    texts.push(...finishLines, cannot);
    // 结算页：三边、三种结论、三种遗憾值、两种对手的三种切换、罚时的格子、强制下班、三种记号的提示文字、事后看的几句、
    // 房里多乱的三种。
    const center = { x: 0, y: 0 };
    const card = cardWith({ unfinished: [1201, 1305] }, { unfinished: 90 }, true);
    const steps: readonly Segment[] = [
      segment(),
      segment({
        action: { type: 'service', room: 1201 },
        outcome: { type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' },
        advice: { action: { type: 'finish' }, at: 100, next: null },
      }),
      segment({
        action: { type: 'wait', minutes: 5 },
        outcome: { type: 'waited', minutes: 5 },
        until: 130,
        advice: { action: { type: 'break' }, at: 95, next: 1203 },
      }),
      segment({
        action: { type: 'respond', option: 'ignore' },
        outcome: { type: 'responded', event: 'lostProperty:1207', option: 'ignore' },
        prompt: lostFact(true),
        advice: { action: { type: 'respond', option: 'register' }, at: 95, next: 1205 },
      }),
      segment({
        action: { type: 'service', room: 1205 },
        outcome: { type: 'turnedBack', room: 1205, reason: 'showerNoise' },
      }),
    ];
    texts.push(
      ...(['you', ...RIVALS] as const).map((side) => sideName(side, TEST_UI)),
      ...(['ahead', 'behind', 'even'] as const).map((code) => verdictText({ code, minutes: 3 }, 'veteran', TEST_UI)),
      ...starLines(scoredShift({ finish: 455, stars: { stars: 2, next: { stars: 3, minutes: 4 } } }), params, TEST_UI),
      ...starLines(scoredShift({ finish: 455, stars: { stars: 3, next: null } }), params, TEST_UI),
      ...starLines(scoredShift({ finish: 455, stars: null }), params, TEST_UI),
      accountsText(scoredShift({ finish: 455, regret: 12, veteranLead: 3 }), TEST_UI),
      penalisedText(cardWith({}, {}, false, { finishMinute: 440, equivalentFinish: 470 }), TEST_UI) ?? '',
      ...([{ margin: 0 }, { busesEarly: 2 }, { stamp: 'missed', margin: -7 }, { stamp: 'violation' }, { stamp: 'failed' }] as const).flatMap(
        (changes) => [stampNote(busOf(changes), TEST_UI) ?? '', busText(busOf(changes), TEST_UI)],
      ),
      replayLineText({ kind: 'start', at: 0, you: goTo(1201), rival: STEP.call }, 'veteran', TEST_UI),
      replayLineText({ kind: 'late', at: 270, who: 'both', room: 1201, deadline: 'vip', minutes: 30 }, 'novice', TEST_UI),
      ...(['knockRefused', 'showerNoise'] as const).map((cause) =>
        replayLineText({ kind: 'wasted', at: 30, who: 'rival', room: 1203, cause }, 'veteran', TEST_UI),
      ),
      raceText({ you: sideAt(200), rival: sideAt(230), lines: [], table: [], end: 230 }, 200, 'last', TEST_UI),
      ...compareLines(
        {
          diff: -8,
          parts: [
            { part: 'wait', minutes: -10 },
            { part: 'events', minutes: 2 },
          ],
          split: { step: 3, at: 42, last: waitFor(2), now: { type: 'respond', event: 'impostor', proper: true } },
        },
        TEST_UI,
      ),
      ...[4, 0, -4].map((regret) => regretText(regret, TEST_UI)),
      ...RIVALS.flatMap((rival) =>
        (['both', 'you', 'rival'] as const).flatMap((shown) => [shownText(shown, rival, TEST_UI), routeLabelText(shown, rival, TEST_UI)]),
      ),
      ...steps.flatMap((step) => [momentText(step, params, TEST_UI), adviceText(step, TEST_UI)]),
      refusalsText(
        [
          { at: 10, room: 1203, cause: 'knockRefused', loss: 4 },
          { at: 30, room: 1205, cause: 'showerNoise', loss: 0 },
        ],
        TEST_UI,
      ) ?? '',
      violationsText([{ at: 113, room: 1207, event: 'lostProperty', saved: 3 }], TEST_UI) ?? '',
      failureText({ at: 335, room: 1207 }, TEST_UI),
      ...[5, 0, -5].map((diff) => messLuckText(messBy(diff), TEST_UI)),
      ...Object.values(penaltyCell(card, 'unfinished', TEST_UI) ?? {}),
      forcedNote(card, params, TEST_UI) ?? '',
      knotTitle({ room: 1307, order: 1, center, ending: 'done', resumed: false, start: 10, end: 40 }, 'you', TEST_UI),
      knotTitle({ room: 1307, order: 1, center, ending: 'done', resumed: true, start: 10, end: 40 }, 'you', TEST_UI),
      knotTitle({ room: 1201, order: null, center, ending: 'unfinished', resumed: false, start: 491, end: 510 }, 'novice', TEST_UI),
      ...(['knockRefused', 'showerNoise', 'linenShort', 'hardStop'] as const).flatMap((cause) => [
        crossTitle({ room: 1203, center, at: 31, cause }, 'novice', params, TEST_UI),
        crossCauseText(cause, TEST_UI),
      ]),
      stampText('violation', TEST_UI),
      stampText('failed', TEST_UI),
      waitTitle({ center, radius: 5, minutes: 55 }, 'you', TEST_UI),
    );
    expect(texts.filter((text) => chineseIn(text).length > 0)).toEqual([]);
    expect(penaltyCell(card, 'unfinished', TEST_UI)).toEqual({
      total: '[settlement.penalty 90]',
      rooms: '[settlement.penaltyRooms 1201,1305]',
    });
    expect(shownText('rival', 'oracle', TEST_UI)).toBe('[settlement.shownRival [settlement.oracle]]');
    expect(momentText(steps[2] ?? segment(), params, TEST_UI)).toBe('[settlement.moment 10:05 [settlement.did.wait 10:40] 5]');
    expect(adviceText(steps[1] ?? segment(), TEST_UI)).toBe('[settlement.adviceLater 10:10 [settlement.would.finish] null]');
    expect(adviceText(steps[2] ?? segment(), TEST_UI)).toBe('[settlement.adviceNow [settlement.would.break] 1203]');
    expect(refusalsText([{ at: 10, room: 1203, cause: 'knockRefused', loss: 4 }], TEST_UI)).toBe(
      '[settlement.refusals [settlement.refusal 08:40 1203 4] false]',
    );
    expect(momentText(steps[3] ?? segment(), params, TEST_UI)).toBe('[settlement.moment 10:05 [settlement.did.lostIgnore 1207] 5]');
    expect(adviceText(steps[3] ?? segment(), TEST_UI)).toBe('[settlement.adviceNow [settlement.would.lostRegister true] 1205]');
    expect(momentText(steps[4] ?? segment(), params, TEST_UI)).toBe('[settlement.moment 10:05 [settlement.did.shower 1205] 5]');
    expect(messLuckText(messBy(-5), TEST_UI)).toBe('[settlement.tidier 5]');
    expect(knotTitle({ room: 1307, order: 1, center, ending: 'done', resumed: false, start: 10, end: 40 }, 'you', TEST_UI)).toBe(
      '[settlement.knotTitle [settlement.you] 1307 08:40 09:10]',
    );
    expect(crossTitle({ room: 1203, center, at: 509, cause: 'hardStop' }, 'you', params, TEST_UI)).toBe(
      '[settlement.crossTitle.hardStop [settlement.you] 1203 16:59 17:00]',
    );
    expect(opened).toBe('[preview.opened 1207 [descriptions.stayover.business.normal.1.text]]');
    expect(copyNoteText({ kind: 'link', status: 'copied' }, TEST_UI)).toBe('[link.copied]');
    expect(copyNoteText({ kind: 'link', status: 'failed' }, TEST_UI)).toBe('[link.copyFailed]');
    expect(copyNoteText({ kind: 'challenge', status: 'failed' }, TEST_UI)).toBe('[challenge.copyFailed]');
    expect(starLines(scoredShift({ finish: 455, stars: { stars: 3, next: null } }), params, TEST_UI)).toEqual([
      '[settlement.rating [settlement.stars.3] [settlement.threeStarWhy 10]]',
    ]);
    // 最后一个参数是一组开关（你自己也离全知差着、比老手早），标记里只写得出是个对象，怎么写由上面 accountsText 的中文查。
    expect(accountsText(scoredShift({ finish: 455, regret: 12, veteranLead: 3 }), TEST_UI)).toMatch(
      /^\[settlement\.accounts \[settlement\.regretBehind 12\] 15 \[settlement\.ahead \[settlement\.veteran\] 3\] /,
    );
    expect(busText(busOf({ stamp: 'missed', margin: -7 }), TEST_UI)).toBe('[bus.line 16:20][bus.veteran 16:08 true false]');
    expect(replayLineText({ kind: 'late', at: 270, who: 'both', room: 1201, deadline: 'vip', minutes: 30 }, 'novice', TEST_UI)).toBe(
      '[replay.line.late [replay.both] 1201 vip 30]',
    );
    const settlement = scoredShift({ finish: 455, veteranLead: 12, regret: -3, stars: { stars: 2, next: null } });
    const missed = busOf({ stamp: 'missed', finish: 477, margin: -7 });
    expect(challengeText({ tier: 'weekend', settlement, bus: missed, play: 2 }, 'https://x.test/', TEST_UI)).toBe(
      '[challenge.text [tier.weekend] [challenge.bus.missed 16:20 7] 16:05 [settlement.stars.2] [settlement.ahead [settlement.veteran] 12] [settlement.regretAhead 3] 2 https://x.test/]',
    );
    const failed = busOf({ stamp: 'failed', finish: null, margin: null });
    expect(challengeText({ tier: 'weekend', settlement: failedShift(), bus: failed, play: 2 }, 'https://x.test/', TEST_UI)).toBe(
      '[challenge.failedText [tier.weekend] [challenge.bus.failed 16:20] 2 https://x.test/]',
    );
    const practice = {
      play: 2,
      result: scored(455, 12, 30),
      first: scored(480, 0, 50),
      previousBest: { finish: 480, lead: 0, regret: 50, play: 1 },
      stale: false,
      saved: false,
    };
    expect(recordLinesOf(practice, TEST_UI)).toEqual(['[records.practice 2 [records.playScored 16:30]]', '[records.newBest 16:30 1 25]']);
    expect(recordLinesOf({ ...practice, first: FAILED, result: scored(455, 12, 30, true) }, TEST_UI)).toEqual([
      '[records.practice 2 [records.playFailed]]',
      '[records.thisViolation]',
    ]);
    expect(recordLinesOf({ ...practice, play: 1, first: FAILED, result: FAILED, previousBest: null }, TEST_UI)).toEqual([
      '[records.firstFailed]',
    ]);
    expect(recordLinesOf({ ...practice, play: 1, previousBest: null, stale: true }, TEST_UI)).toEqual(['[records.staleFirst]']);
    expect(homeRecordText({ kind: 'stale' }, TEST_UI)).toBe('[records.homeStale]');
    expect(recordNoteOf(practice, TEST_UI)).toBe('[records.notSaved]');
    expect(homeRecordText({ kind: 'last', tier: 'tight', last: scored(455, 0, 9, true) }, TEST_UI)).toBe(
      '[records.homeLast [tier.tight] [records.playViolation 16:05] [settlement.even [settlement.novice]] [settlement.regretBehind 9]]',
    );
    expect(homeRecordText({ kind: 'last', tier: 'tight', last: FAILED }, TEST_UI)).toBe('[records.homeLastFailed [tier.tight]]');
    expect(homeRecordText({ kind: 'shift', plays: 2, first: FAILED, best: null }, TEST_UI)).toBe(
      '[records.homeShift 2 [records.playFailed] null]',
    );
    // 同样的输入用中文的表确实有中文，上面的对照才有意义。
    expect(chineseIn(roomSummary(infoAt(world, cleaned, 1207), t)).length).toBeGreaterThan(0);
  });
});
