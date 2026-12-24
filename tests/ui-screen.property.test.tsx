/**
 * 主界面的性质测试。班次进行中界面只读 View（docs/DESIGN.md 技术选型的"状态管理"）：App 经 src/ui/shift.ts 的
 * screenProps 把 observe 的结果（这一步的，和上一步的）、world.params 和正在预览的动作交给主界面，主界面和部件只收这几样，
 * 另外只有今天要赶的车（App 从开工的 View 算好的一个钟点），复制链接和看结算两个回调（主界面不知道种子，也拿不到结算数据）。
 * 画的就是 App 画的那一屏（tests/helpers/screen.tsx 的 appScreen）：这两个回调也传进去，页头的复制按钮和班次结束后动作栏的
 * "看结算"也在比较之内。赶车的那一条和定成败的门都真的抽样，抽的场景少一些（fewScenarios），走的是同一条路。
 * 世界和 App 开的班一样带通用内容包生成（GENERAL_POOL），每间房都有描述，开门以后才画出来。不泄露和测试语言的世界和
 * App 开的一样带事件；画得出来和它的两个自检用 tests/helpers/events.ts 的 generateWithoutEvents 去掉事件：结果句照没有
 * 事件的日志推，带事件的世界上的结果句和事件那一块在 tests/ui-events.property.test.tsx。
 *
 * 1. 不泄露：随机前缀结束后用 tests/helpers/hidden.ts 的 hideDifferently 造第二个世界（只改玩家到那时还不知道的
 *    隐藏信息，含没开门房间的描述编号，种子也换掉）。前缀的每一步，两个世界经 screenProps 画出的主界面逐字相同；
 *    上一步的 View 两边也各自给，所以余量、把握、刚才变了几分钟和定成败的门都在比较之内。
 *    每一步轮流预览三种情形之一：不预览；预览这一步接下来真的做的动作；预览去随机一间房打扫（合法不合法都有，
 *    含客人可能在的续住房）。主界面、预览、抽样或 screenProps 哪天读了 World、State 或种子，画出来的东西就会随隐藏信息变。
 *    三档和 ODD_PARAMS 都跑。自检确认有画出房间描述的步、写了刚才变了几分钟的步，它们的比较没有空过。
 *    定成败的门在随机的班次里不多，另外从新手的班次里挑开了这样一扇门的几步，用真的参数（600 个场景）画，两个世界也逐字相同，
 *    动作栏最后有揭晓以后的那一句。门开到一半的那几秒服务端画不出来，那时页面照 atDoor 画（tests/ui-motion.test.ts 查接线），
 *    门里换成另外两档，那一页和牌子都一样，在 tests/ui-door.test.ts。
 *    预览本身对每个探测动作的不泄露在 tests/ui-preview.property.test.ts 里逐一查，这里查画出来的整屏。
 *    再加一条：随机序列做到结束，在终态造第二个世界，两个世界画出的结束时的主界面（带"看结算"）逐字相同。
 *    结算页本身揭晓真相是允许的（新手的路线、收工时你不知道的摘牌），不做两个世界的对照。
 * 2. 画得出来：随机合法序列的每个状态（含开工和班次结束后）都画得出来，不抛错，预览的是这一步接下来的动作
 *    （班次结束后没有，就不预览）。每间房在平面图上一个方块、在任务单上一行，布草车的实心格数等于 View 的 cart。
 *    任务单的摘牌时段那一行：还有不知道摘牌、没做完的请勿打扰房时正好一行，紧跟在最后一个挂牌的行后面，钟点从
 *    params.dnd 读；没有这样的房间就不写。挂牌的房间照 View 直接数，不经 rooms.ts。
 *    描述逐间核对，期望值按目录直接取，不经界面的函数：View 里有描述的房间（也就是开过门的），任务单那一行的描述和
 *    方块的提示文字都是它自己的正文；没有描述的那一行没有描述，提示文字不换行。做完的房间那一行折起来：已知信息那一格是
 *    一个没有 open 的 details，summary 里是几点做完（钟点照 View 的 doneAt 换），超了时的贵宾时限（照 View 的 doneAt 和
 *    vipDeadline 直接比）在它前面，描述收在里面；没做完的行不折。
 *    每个状态另画一次不预览时（没选动作，或者取消了预览）的动作栏（boardOf），上一个动作的结果照最后一条日志直接推（不经 rooms.ts
 *    和 format.ts）：开门的打扫是那一间的房号和它自己的正文，敲门被拒是房号和回来时间，打电话是这通电话新报的房间，
 *    补货是补完的钟点和车里的份数，休息是休息完的钟点，别的动作没有这一句。做完一间房时再照 View 直接推两句：做完的是
 *    赶上时限的贵宾房，写早了几分钟；没做完的都是不知道摘牌的请勿打扰房（或者一间不剩），写都做完了，剩下的按 recall
 *    的确认时刻和 params.dnd 分成说不准的和今天不会摘牌了的，后面接收工的样子（17:00 以后是走回服务间几分钟、几点
 *    还完车；还没休息是休息过才能收工；休息过了、没有说不准的才写现在收工的话走回服务间几分钟、几点还完车，照 layout
 *    的步行分钟和 params 推）。这条日志的
 *    noticedLifted 不空时，最后再跟一句在门口看到，正好列出这几间，每一间在 View 里都是已摘牌、没做完的请勿打扰房，
 *    任务单那一行写已摘牌。班次结束以后一句都没有。
 *    自检确认动作本身的五种结果都画出来过，摘牌时段那一行画出来过，也有两间以上的房间同时显示着描述，做完的房间折起来过（其中有
 *    超了时的贵宾房：ODD_PARAMS 下四班里才有一班，随机的二十班里可能一次都没有，所以另带一班有的，见 play.ts 的 exampleWhere）。
 *    在门口看到摘牌大约三班里才有一班，随机的二十班里可能一次都没有（四套参数合起来，跑几百次会碰上一次），所以它的
 *    自检另用固定种子的样本（fc.sample）：样本的轨迹里有在门口看到的步，不预览时的动作栏画出了那一句，跟在动作本身的
 *    结果后面。做完最后一间在随机的二十班里也不一定有（ODD_PARAMS 的楼层大，随机走做不完），它和贵宾房那一句的
 *    自检同样用固定种子的样本，样本多取一倍，只在三档上要求；ODD_PARAMS 下房间总数的读法由 tests/ui-rooms.test.ts 查。
 * 3. 测试语言：用测试语言包（tests/helpers/language.tsx 的 inTestLanguage）画随机合法序列的每个状态，一个中文字符都没有：
 *    组件的字都取自 context 里的当前语言。
 *
 * 渲染比引擎慢，所以班次数比引擎的性质测试少（RUNS 的五分之一，测试语言再减半），前缀的步数也短一些，每一步只画一种预览
 * （画得出来另画一次不预览时的任务单和动作栏，不再画整屏）。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL, isDescriptionId } from '../src/content';
import { zhUi } from '../src/content/zh/ui';
import {
  generate,
  observe,
  PARAMS,
  recall,
  toClock,
  walkMinutes,
  type Action,
  type LogEntry,
  type Params,
  type RoomView,
  type View,
  type World,
} from '../src/engine';
import { novice } from '../src/policies/novice';
import { doorOf } from '../src/ui/door';
import { generateWithoutEvents } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { inTestLanguage } from './helpers/language';
import { ODD_PARAMS } from './helpers/params';
import { at, exampleWhere, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';
import { appScreen, boardOf, fewScenarios, lineArb, stepAt } from './helpers/screen';
import { chineseIn } from './helpers/source';

const UI_RUNS = Math.max(1, Math.floor(RUNS / 5));
const TEST_LANGUAGE_RUNS = Math.max(1, Math.floor(UI_RUNS / 2));
const prefixArb = fc.nat({ max: 60 });
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });
/** 在门口看到摘牌、做完贵宾房和做完最后一间的自检用的固定种子（fc.sample 的 seed）。 */
const SAMPLE_SEED = 20261214;
/** 做完贵宾房和做完最后一间的自检的样本数：做完最后一间在随机的一班里不常有，样本多取一倍。 */
const DONE_SAMPLE_RUNS = UI_RUNS * 2;
/** 结果句的自检里今天要赶的车，16:00；只画任务单和动作栏，画出来的和它没有关系。 */
const LINE = 450;

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

function count(html: string, pattern: RegExp): number {
  return [...html.matchAll(pattern)].length;
}

/** 换回 React 转义过的几个字符，得到画出来的字。 */
function unescapeHtml(html: string): string {
  return html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

/** pattern 每一处匹配的第一个分组（房号）到第二个分组的对照。 */
function byRoom(html: string, pattern: RegExp): Map<number, string> {
  const found = new Map<number, string>();
  for (const match of html.matchAll(pattern)) {
    const [, id, body] = match;
    if (id === undefined || body === undefined) throw new Error(`${String(pattern)} 少了分组`);
    found.set(Number(id), body);
  }
  return found;
}

/** pattern 每一处匹配的第一个分组，换回转义过的字符。 */
function texts(html: string, pattern: RegExp): string[] {
  return [...html.matchAll(pattern)].map((match) => unescapeHtml(match[1] ?? ''));
}

/** 任务单的每一行，平面图每个方块的提示文字，任务单一行里的描述，动作栏里上一个动作的结果。 */
const ROW = /<tr[^>]*\bdata-room="(\d+)"[^>]*>([\s\S]*?)<\/tr>/g;
const TITLE = /<g class="fp-room[^"]*" data-room="(\d+)"[^>]*><title>([\s\S]*?)<\/title>/g;
const DESCRIPTION = /<span class="ts-desc">([\s\S]*?)<\/span>/g;
/** 做完的房间折成的一行：没有 open 的 details，第一组是 summary 里的，第二组是收在里面的。 */
const FOLDED = /<details class="ts-more"><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/;
/** 动作栏里上一个动作的结果：整句，和它是哪一句（data-result，动效照它找这一句）。 */
const RESULT = /<p class="ab-result" data-result="[^"]*">([\s\S]*?)<\/p>/g;
const RESULT_KIND = /<p class="ab-result" data-result="([^"]*)">/g;

/** 这间房该显示的描述正文：View 里的编号换成中文正文，开门前（编号为 null）是 null。按目录直接取，不经界面的函数。 */
function descriptionOf(room: RoomView): string | null {
  const id = room.descriptionId;
  if (id === null) return null;
  if (!isDescriptionId(id)) throw new Error(`${room.id} 的描述编号 ${id} 不在目录里`);
  return zhUi.descriptions[id].text;
}

/** 动作本身的结果是哪一种，自检用；在门口看到的那一句是 noticed。 */
type OutcomeKind = 'opened' | 'refused' | 'called' | 'restocked' | 'rested';
type ResultKind = OutcomeKind | 'vipInTime' | 'doneAll' | 'noticed';

const OUTCOME_KINDS: readonly OutcomeKind[] = ['opened', 'refused', 'called', 'restocked', 'rested'];

/** 上一个动作的结果的一句：哪一种，整句，以及句子里必须原样出现的几段（房号、描述的正文、钟点、份数）。 */
interface ExpectedResult {
  readonly kind: ResultKind;
  readonly text: string;
  readonly parts: readonly string[];
}

/**
 * 不预览时动作栏该写的上一个动作的结果，照最后一条日志直接推，不用 rooms.ts 和 format.ts：先是动作本身的那一句
 * （outcomeResult），做完一间房时再是赶上时限的贵宾房（vipResult）、做完了最后一间能做的房间（doneAllResult），
 * 最后是这条日志的 noticedLifted 不空时的在门口看到。开工时和班次结束以后都没有。
 * 整句由语言包的模板造，模板丢了房号或正文时期望值也会跟着丢，所以另外直接查 parts。
 */
function expectedResults(view: View, params: Params): ExpectedResult[] {
  const entry = view.log[view.log.length - 1];
  if (entry === undefined || view.ended !== null) return [];
  const results: ExpectedResult[] = [];
  const own = outcomeResult(view, entry);
  if (own !== null) results.push(own);
  if (entry.outcome.type === 'cleaned') {
    const vip = vipResult(view, entry.outcome.room);
    if (vip !== null) results.push(vip);
    const all = doneAllResult(view, params);
    if (all !== null) results.push(all);
  }
  const noticed = entry.noticedLifted;
  if (noticed.length > 0) results.push({ kind: 'noticed', text: zhUi.preview.noticed(noticed), parts: noticed.map(String) });
  return results;
}

/** 刚做完的房间是贵宾房、做完的时刻不晚于时限（和 score 一样：晚于时限才罚）时，写早了几分钟；别的没有。 */
function vipResult(view: View, id: RoomView['id']): ExpectedResult | null {
  const room = view.rooms.find((candidate) => candidate.id === id);
  if (room === undefined) throw new Error(`View 里没有刚做完的 ${id}`);
  if (room.vipDeadline === null || room.doneAt === null || room.doneAt > room.vipDeadline) return null;
  const clock = toClock(room.vipDeadline);
  const early = room.vipDeadline - room.doneAt;
  return { kind: 'vipInTime', text: zhUi.preview.vipInTime(id, clock, early), parts: [String(id), clock, String(early)] };
}

/**
 * 做完一间房以后，没做完的房间都是不知道摘牌的请勿打扰房（或者一间不剩）时，写都做完了。剩下的按 recall 的确认时刻分成
 * 两份：确认仍挂牌的时刻不早于 params.dnd.liftTo - 1 的今天不会摘牌了，别的说不准。后面照规则直接推收工的样子：17:00
 * 以后只能收工，走回服务间（layout 的步行分钟）再还车；还没休息是休息过才能收工；休息过了，没有说不准的才写现在收工的话
 * 几点还完车，有就不接。别的没有。
 */
function doneAllResult(view: View, params: Params): ExpectedResult | null {
  const left = view.rooms.filter((room) => room.doneAt === null);
  if (left.some((room) => room.kind !== 'dnd' || room.dndLifted)) return null;
  const hung = recall(view, params).stillHung;
  // 自检：剩下的正好是 recall 说还不知道摘牌的那几间，按 view.rooms 的顺序。
  expect(hung.map((dnd) => dnd.room)).toEqual(left.map((room) => room.id));
  const settled = (confirmedAt: number | null): boolean => confirmedAt !== null && confirmedAt >= params.dnd.liftTo - 1;
  const unsure = hung.filter((dnd) => !settled(dnd.confirmedAt)).map((dnd) => dnd.room);
  const forGood = hung.filter((dnd) => settled(dnd.confirmedAt)).map((dnd) => dnd.room);
  const total = view.rooms.length;
  // 一间不剩时写房间总数，还有剩下的就列出这几间。
  const head = left.length === 0 ? [String(total)] : [...unsure, ...forGood].map(String);
  const walk = walkMinutes(view.place, params.layout.servicePoint, params);
  const end = toClock(view.minute + walk + params.shift.returnCartMinutes);
  const result = (back: string | null, parts: readonly string[]): ExpectedResult => ({
    kind: 'doneAll',
    text: zhUi.preview.doneAll(total, unsure, forGood, back),
    parts,
  });
  if (view.minute >= params.shift.hardStop) return result(zhUi.preview.backForced(walk, end), [...head, String(walk), end]);
  if (!view.breakTaken) return result(zhUi.preview.breakFirst, head);
  if (unsure.length > 0) return result(null, head);
  return result(zhUi.preview.backNow(walk, end), [...head, String(walk), end]);
}

/**
 * 动作本身的那一句：开门的打扫（做完，或者做到 17:00 截断）写那一间的房号和描述（没有描述就不写），敲门被拒写房号和
 * 回来时间，打电话写这通电话新报的房间，补货写补完的钟点（日志的 end）和车里的份数（View 的 cart），休息写休息完的钟点；
 * 别的没有。
 */
function outcomeResult(view: View, entry: LogEntry): ExpectedResult | null {
  const { outcome } = entry;
  switch (outcome.type) {
    case 'cleaned':
    case 'interrupted': {
      const id = outcome.room;
      const room = view.rooms.find((candidate) => candidate.id === id);
      if (room === undefined) throw new Error(`View 里没有刚开门的 ${id}`);
      const text = descriptionOf(room);
      return text === null ? null : { kind: 'opened', text: zhUi.preview.opened(id, text), parts: [String(id), text] };
    }
    case 'knockRefused': {
      const clock = toClock(outcome.comeBackAt);
      return { kind: 'refused', text: zhUi.preview.refused(outcome.room, clock), parts: [String(outcome.room), clock] };
    }
    case 'called':
      return {
        kind: 'called',
        text: zhUi.preview.called(outcome.newlyDeparted, outcome.newlyLifted),
        parts: [...outcome.newlyDeparted, ...outcome.newlyLifted].map(String),
      };
    case 'restocked': {
      const clock = toClock(entry.end);
      return { kind: 'restocked', text: zhUi.preview.restocked(clock, view.cart), parts: [clock, String(view.cart)] };
    }
    case 'breakTaken': {
      const clock = toClock(entry.end);
      return { kind: 'rested', text: zhUi.preview.rested(clock), parts: [clock] };
    }
    default:
      return null;
  }
}

describe('主界面：不泄露', () => {
  it.each(PARAM_SETS)(
    '%s：只差还不知道的隐藏信息、种子也不同的两个世界，前缀的每一步画出的主界面逐字相同',
    (_name, params) => {
      // 自检：所有运行里画出过房间描述的步数、写了刚才变了几分钟的步数（没有上一步的 View 就不写），免得从没出现，比较空过。
      let described = 0;
      let changed = 0;
      fc.assert(
        fc.property(seedArb, picksArb, prefixArb, noiseArb, lineArb, (seed, picks, prefixLength, noise, line) => {
          const world = generate(seed, fewScenarios(params), GENERAL_POOL);
          const { states, actions } = playShift(world, picks, prefixLength);
          const other = hideDifferently(world, lastOf(states), noise);
          expect(other.seed).not.toBe(world.seed);
          for (const [index, state] of states.entries()) {
            // 轮流：不预览、预览接下来的动作、预览去随机一间房打扫。
            const room = at(world.rooms, at(picks, index % picks.length) % world.rooms.length).id;
            const choices: readonly (Action | null)[] = [null, actions[index] ?? null, { type: 'service', room }];
            const selected = at(choices, index % choices.length);
            const html = appScreen(stepAt(world, states, index, line), selected);
            // 自检：页头的复制按钮确实画出来了，也在比较之内。
            if (index === 0) expect(html).toContain('data-copy="link"');
            const label = `${state.minute} 分钟 ${JSON.stringify(selected)}`;
            expect(appScreen(stepAt(other, states, index, line), selected), label).toBe(html);
            if (html.includes('class="ts-desc"')) described++;
            if (html.includes('class="bb-change"')) changed++;
          }
        }),
        { numRuns: UI_RUNS },
      );
      expect(described).toBeGreaterThan(0);
      expect(changed).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    '定成败的门：新手的班次里开了这样一扇门的那一步，两个世界画出的主界面逐字相同，动作栏最后有揭晓以后的一句',
    () => {
      const { standard } = PARAMS;
      let doors = 0;
      for (let index = 0; doors < 3; index++) {
        if (index >= 12) throw new Error('十二班里定成败的门不到三扇');
        const world = generate(`door-${index}`, standard, GENERAL_POOL);
        const { states } = playShift(world, [0], Number.POSITIVE_INFINITY, policyChooser(novice));
        for (const [step, state] of states.entries()) {
          if (step === 0 || state.ended !== null || doors >= 3) continue;
          if (doorOf(observe(world, at(states, step - 1)), observe(world, state), standard, LINE) === null) continue;
          doors++;
          const other = hideDifferently(world, state, [index, step, 7]);
          const label = `door-${index} 第 ${step} 步`;
          const html = appScreen(stepAt(world, states, step, LINE));
          expect(texts(html, RESULT_KIND).at(-1), label).toBe('door');
          expect(appScreen(stepAt(other, states, step, LINE)), label).toBe(html);
          const next: Action = { type: 'wait', minutes: 1 };
          expect(appScreen(stepAt(other, states, step, LINE), next), label).toBe(appScreen(stepAt(world, states, step, LINE), next));
        }
      }
      expect(doors).toBe(3);
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)(
    '%s：随机序列做到结束，在终态造第二个世界，两个世界画出的结束时的主界面（带"看结算"）逐字相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, noiseArb, lineArb, (seed, picks, noise, line) => {
          const world = generate(seed, fewScenarios(params), GENERAL_POOL);
          const { states } = playShift(world, picks);
          const final = lastOf(states);
          expect(final.ended).not.toBeNull();
          const other = hideDifferently(world, final, noise);
          expect(other.seed).not.toBe(world.seed);
          const html = appScreen(stepAt(world, states, states.length - 1, line));
          expect(count(html, /<button type="button" class="ab-settle">/g)).toBe(1);
          expect(appScreen(stepAt(other, states, states.length - 1, line))).toBe(html);
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('主界面：画得出来', () => {
  it.each(PARAM_SETS)(
    '%s：随机合法序列的每个状态都画得出来（预览接下来的动作），每间房一个方块、一行，布草车的实心格数等于 cart，描述逐间是这间房自己的，不预览时上一个动作的结果照最后一条日志写',
    (_name, params) => {
      // 自检：动作本身的五种结果确实都画出来过，也有两间以上的房间同时显示着描述，逐间的核对没有空过。
      const results: Record<ResultKind, number> = {
        opened: 0,
        refused: 0,
        called: 0,
        restocked: 0,
        rested: 0,
        vipInTime: 0,
        doneAll: 0,
        noticed: 0,
      };
      let crowded = 0;
      let liftNotes = 0;
      let folds = 0;
      let lateVips = 0;
      const worldOf = (seed: string): World => generateWithoutEvents(seed, fewScenarios(params), GENERAL_POOL);
      const withLateVip = exampleWhere(fc.tuple(seedArb, picksArb, lineArb), ([seed, picks]) => {
        const world = worldOf(seed);
        const { rooms } = observe(world, lastOf(playShift(world, picks).states));
        return rooms.some((room) => room.vipDeadline !== null && room.doneAt !== null && room.doneAt > room.vipDeadline);
      });
      fc.assert(
        fc.property(seedArb, picksArb, lineArb, (seed, picks, line) => {
          const world = worldOf(seed);
          const { states, actions } = playShift(world, picks);
          expect(lastOf(states).ended).not.toBeNull();
          for (const [index, state] of states.entries()) {
            const step = stepAt(world, states, index, line);
            const view = observe(world, state);
            const html = appScreen(step, actions[index] ?? null);
            expect(count(html, /<g class="fp-room /g)).toBe(view.rooms.length);
            expect(count(html, /<tr class="ts-row /g)).toBe(view.rooms.length);
            expect(count(html, /class="cart-cell is-full(?: is-use)?"/g)).toBe(view.cart);

            // 摘牌时段那一行：任务单的行按出现的顺序记组名（类名里的 in-…），那一行记 lift。
            const sheet = [...html.matchAll(/<tr class="ts-row [^"]*?\bin-(\w+)|<tr class="ts-group-note"/g)].map(
              (match) => match[1] ?? 'lift',
            );
            // 还挂着的那一组：没做完、还不知道摘牌的请勿打扰房，有时限的归时限那一组（现在请勿打扰房不会有时限）。
            const hung = view.rooms.filter(
              (room) =>
                room.kind === 'dnd' &&
                !room.dndLifted &&
                room.doneAt === null &&
                room.vipDeadline === null &&
                room.rushDeadline === null,
            ).length;
            const at = `${state.minute} 分钟`;
            expect(sheet.filter((entry) => entry === 'hung'), at).toHaveLength(hung);
            expect(sheet.filter((entry) => entry === 'lift'), at).toHaveLength(hung > 0 ? 1 : 0);
            if (hung > 0) {
              const note = sheet.indexOf('lift');
              expect(sheet[note - 1], at).toBe('hung');
              expect(sheet.slice(note + 1), at).not.toContain('hung');
              expect(html, at).toContain(
                `class="ts-lift">${zhUi.taskSheet.liftWindow(toClock(params.dnd.liftFrom), toClock(params.dnd.liftTo))}</td>`,
              );
              liftNotes++;
            }

            // 描述逐间核对：任务单那一行和方块的提示文字写的是这间房自己的正文；没开过门的那一行没有描述，提示文字不换行。
            const rows = byRoom(html, ROW);
            const titles = byRoom(html, TITLE);
            let described = 0;
            for (const room of view.rooms) {
              const label = `${state.minute} 分钟 ${room.id}`;
              const row = rows.get(room.id);
              const title = titles.get(room.id);
              if (row === undefined || title === undefined) throw new Error(`${label}：任务单或平面图上没有这间房`);
              const text = descriptionOf(room);
              expect(texts(row, DESCRIPTION), label).toEqual(text === null ? [] : [text]);
              // 做完的房间折成一行：收着的 details，summary 里是几点做完，超了时的贵宾时限在它前面，描述收在里面；
              // 没做完的不折。阶段 1 没有催房。
              const folded = FOLDED.exec(row);
              if (room.doneAt === null) {
                expect(folded, label).toBeNull();
              } else {
                const done = `<span class="ts-fact is-done">${zhUi.taskSheet.done(toClock(room.doneAt))}</span>`;
                const late = room.vipDeadline !== null && room.doneAt > room.vipDeadline;
                const vip = late ? `<span class="ts-fact is-vip">${zhUi.taskSheet.vip(toClock(room.vipDeadline ?? 0), true)}</span>` : '';
                expect(folded?.[1], label).toBe(vip + done);
                if (late) lateVips++;
                expect(texts(folded?.[2] ?? '', DESCRIPTION), label).toEqual(text === null ? [] : [text]);
                folds++;
              }
              if (text === null) {
                expect(title, label).not.toContain('\n');
              } else {
                expect(unescapeHtml(title), label).toContain(text);
                described++;
              }
            }
            if (described >= 2) crowded++;

            // 不预览时（没选动作，或者取消了预览）动作栏里上一个动作的结果，照最后一条日志直接推。
            const board = boardOf(step);
            const idle = texts(board, RESULT);
            const expected = expectedResults(view, params);
            expect(idle, at).toEqual(expected.map((result) => result.text));
            expect(texts(board, RESULT_KIND), at).toEqual(expected.map((result) => result.kind));
            for (const [order, result] of expected.entries()) {
              for (const part of result.parts) expect(idle[order], at).toContain(part);
              results[result.kind]++;
            }
            // 在门口看到的每一间：View 里是已摘牌、没做完的请勿打扰房，任务单那一行写已摘牌。
            if (view.ended === null) {
              for (const id of view.log[view.log.length - 1]?.noticedLifted ?? []) {
                const room = view.rooms.find((candidate) => candidate.id === id);
                const label = `${at} 在门口看到 ${id}`;
                expect([room?.kind, room?.dndLifted, room?.doneAt], label).toEqual(['dnd', true, null]);
                expect(rows.get(id), label).toContain(`class="ts-fact is-lifted">${zhUi.taskSheet.lifted}<`);
              }
            }
          }
        }),
        { numRuns: UI_RUNS + 1, examples: [withLateVip] },
      );
      for (const kind of OUTCOME_KINDS) expect(results[kind], kind).toBeGreaterThan(0);
      expect(crowded).toBeGreaterThan(0);
      expect(liftNotes).toBeGreaterThan(0);
      expect(folds).toBeGreaterThan(0);
      expect(lateVips).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});

describe('主界面：在门口看到摘牌的自检', () => {
  it.each(PARAM_SETS)(
    '%s：固定种子的样本里有在门口看到摘牌的步，不预览时的动作栏画出了那一句，跟在动作本身的结果后面',
    (_name, params) => {
      let drawn = 0;
      const samples = fc.sample(fc.tuple(seedArb, picksArb), { numRuns: UI_RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks] of samples) {
        const world = generateWithoutEvents(seed, params, GENERAL_POOL);
        const { states } = playShift(world, picks);
        for (const [index, state] of states.entries()) {
          const expected = expectedResults(observe(world, state), params);
          if (expected.length < 2 || expected.at(-1)?.kind !== 'noticed') continue;
          expect(texts(boardOf(stepAt(world, states, index, LINE)), RESULT), `${seed} ${state.minute} 分钟`).toEqual(
            expected.map((result) => result.text),
          );
          drawn++;
        }
      }
      expect(drawn).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});

describe('主界面：做完贵宾房和做完最后一间的自检', () => {
  it.each(TIERS)(
    '%s：固定种子的样本里有做完赶上时限的贵宾房、做完最后一间能做的房间的步，不预览时的动作栏画出了这两句',
    (tier) => {
      const params = PARAMS[tier];
      const drawn = { vip: 0, doneAll: 0 };
      const samples = fc.sample(fc.tuple(seedArb, picksArb), { numRuns: DONE_SAMPLE_RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks] of samples) {
        const world = generateWithoutEvents(seed, params, GENERAL_POOL);
        const { states } = playShift(world, picks);
        for (const [index, state] of states.entries()) {
          const expected = expectedResults(observe(world, state), params);
          const vip = expected.some((result) => result.kind === 'vipInTime');
          const doneAll = expected.some((result) => result.kind === 'doneAll');
          if (!vip && !doneAll) continue;
          expect(texts(boardOf(stepAt(world, states, index, LINE)), RESULT), `${seed} ${state.minute} 分钟`).toEqual(
            expected.map((result) => result.text),
          );
          if (vip) drawn.vip++;
          if (doneAll) drawn.doneAll++;
        }
      }
      expect(drawn.vip).toBeGreaterThan(0);
      expect(drawn.doneAll).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});

describe('主界面：测试语言', () => {
  it.each(PARAM_SETS)(
    '%s：用测试语言包画随机合法序列的每个状态（预览接下来的动作），一个中文字符都没有',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, lineArb, (seed, picks, line) => {
          const world = generate(seed, fewScenarios(params), GENERAL_POOL);
          const { states, actions } = playShift(world, picks);
          for (const [index, state] of states.entries()) {
            const html = appScreen(stepAt(world, states, index, line), actions[index] ?? null, inTestLanguage);
            expect(chineseIn(html), `${state.minute} 分钟`).toEqual([]);
          }
        }),
        { numRuns: TEST_LANGUAGE_RUNS },
      );
    },
    TIMEOUT,
  );
});
