/**
 * 班次的状态：一个 reducer 持有引擎的 World 和 State（docs/DESIGN.md 技术选型的"状态管理"），另外记着正在预览的动作、
 * 刚确认的那一步以前的 State、现在显示哪一屏（开工前的首页、班次主界面，或者班次结束以后的结算页）和首页能不能选难度。
 *
 * 1. src/ui 里拿 World 和 State 的只有这个文件和 settlement.ts。班次进行中，界面经 screenProps 只拿到 observe 的结果
 *    （View，和刚确认的那一步以前的 View）、world.params 和正在预览的动作：主界面和四个部件的属性里没有 World 和 State。
 *    首页经 homeProps 只拿到 params 和能不能选难度。班次结束以后，结算页经
 *    settlementProps 拿结算数据（settlement.ts 的 settle：你、老手、新手和全知的成绩单，判负的班次里你那一边换成判负的原因）
 *    和 params，App 画完结算页以后再经 hindsightProps 拿事后看（settlement.ts 的 hindsight，判负的班次没有）、经 lastRun 拿
 *    上一局的你（照记着的走法在这一班上重走一遍的成绩单），也拿不到 World 和 State。回放只看成绩单里的日志，不读 World。
 *    tests/ui-boundary.test.ts 查 src/ui 下别的文件不导入 World、State、settle、settlementProps、hindsight、hindsightProps 这些名字，
 *    tests/ui-screen.property.test.tsx 查只差隐藏信息的两个世界画出的主界面逐字相同。shiftLink 读 world.seed，只给 App（写网址、复制链接、复制挑战、再玩这一局和再来一班），不进 screenProps，
 *    主界面和结算页拿不到种子（tests/ui-boundary.test.ts 同样查 src/ui 下别的文件不导入它）。recordKey（这一班在本机成绩
 *    里的身份，records.ts）也读 world.seed 和整个世界，同样只给 App。
 * 2. 消息（docs/DESIGN.md 核心循环的第 2 步）：
 *    - 打开页面时先到首页（openHome）：这一班已经生成好，开工就是它。网址没带种子时 picking 为 true，首页可以选难度；
 *      带了种子（别人给的链接，试玩用的也是）就只开这一班，不能改难度。
 *    - pick：首页选难度，同一个种子换成这一档重新生成，还在首页。只有首页、并且 picking 为 true 时能选，否则抛错。
 *    - begin：开工，从首页到主界面，这一班不变（还在开工的那一刻）。不在首页时抛错。
 *    - home：结算页的"回首页"。按新的种子和难度档生成一班，回到首页，picking 为 true，可以换难度再开工。
 *    - start：按种子和难度档开一班（generate 加 initial），没有预览，直接显示主界面，不经过首页。generate 带上通用内容包（src/content 的
 *      GENERAL_POOL），每间房按标签挑一条房间描述，开门以后界面显示；同一个种子挑到的描述也相同，"再玩这一局"走这里，
 *      描述和上一局相同。批量模拟器不带目录，规则也不读描述，所以成绩一样。
 *    - open：浏览器前进、后退时用（App 订阅 popstate，网址见 link.ts 和 address.ts）。种子和档都和现在这一班相同
 *      （只改了 # 后面）就原样返回 model，进度、预览和这一屏都留着，React 也就不重画；否则同 start，从 08:30 开始。
 *    - select：预览一个动作。只记下动作，不改动班次的状态；预览的内容由界面按 View 和 params 算（preview.ts）。
 *      再选一个就换成新的，合法不合法都能选，不合法的在预览里写出原因。
 *    - cancel：取消预览，班次的状态不变。
 *    - confirm：执行正在预览的动作（apply），然后清掉预览。确认后不能撤销，只能在确认之前取消
 *      （docs/DESIGN.md 的"撤销"）。确认的动作让班次结束（收工还车，含 17:00 以后的强制下班）就自动进结算页：
 *      收工本来就是确认过的动作，下一屏直接给结果。刚确认的这一步以前的状态记在 before 里：慢慢开的那扇门要拿它比，
 *      下一步确认时换掉；结算页看它在不在，知道是刚下班（先放回放），还是从主界面回来的（show 把它清掉，不再放）。
 *    - show：班次结束以后在主界面和结算页之间切换（结算页的"回到班次"、结束时主界面动作栏的"看结算"）。
 *      班次还没结束时抛错。只改这一屏，world、state 和预览都不变。
 *    合起来保证 page 为 'settlement' 时班次一定已经结束：start、begin 到主界面，home、pick 在首页，confirm 只在班次结束时
 *    切过去，show 在进行中抛错（open 换一班时同 start，同一班时原样不动）。page 为 'home' 时班次一定还在开工那一刻：
 *    首页只由 openHome 造出来，离开首页以后不会再回到同一班的首页。
 * 3. 没有正在预览的动作时确认，或者确认的动作不合法，都抛错（后者是 apply 的报错），不吞掉，也不换成别的动作：
 *    界面只在预览合法时才让确认按钮能按，交来这两种消息是界面的错误，要马上暴露。班次进行中交来 show、不在首页时交来
 *    begin、不能选难度时交来 pick 也一样。
 * 4. 纯函数：不修改传入的 model，每次返回新对象（只有 open 落在同一班上时原样返回 model）；world 一班之内不变，
 *    state 由 apply 新建。没有随机数，不读系统时间，同样的种子、难度档和消息序列得到同样的状态
 *    （React 的严格模式会把 reducer 调两次，结果相同）。
 */

import { GENERAL_POOL } from '../content';
import {
  apply,
  generate,
  initial,
  observe,
  PARAMS,
  type Action,
  type Params,
  type State,
  type Tier,
  type View,
  type World,
} from '../engine';
import type { ShiftLink } from './link';
import { recordParams, recordVersion, type RecordKey } from './records';
import { hindsight, lastRunOf, settle, type Hindsight, type ScoreCard, type Settlement } from './settlement';

/** 现在显示哪一屏：班次主界面，或者班次结束以后的结算页。 */
export type ShiftPage = 'home' | 'shift' | 'settlement';

/** reducer 持有的状态：这一班的世界、当前状态、正在预览的动作和现在显示的那一屏。 */
export interface ShiftModel {
  readonly world: World;
  readonly state: State;
  /** 刚确认的那一步以前的状态；开工时、切过屏以后为 null（文件开头第 2 条的 confirm）。 */
  readonly before: State | null;
  /** 正在预览、还没确认的动作；没有为 null。 */
  readonly selected: Action | null;
  /** 现在显示的那一屏。为 'settlement' 时班次一定已经结束，为 'home' 时一定还在开工那一刻（文件开头第 2 条）。 */
  readonly page: ShiftPage;
  /** 首页能不能选难度：网址没带种子，或者从结算页回首页。只在首页上有意义。 */
  readonly picking: boolean;
}

/** 交给 reducer 的消息，含义见文件开头第 2 条。 */
export type ShiftMessage =
  | { readonly type: 'start'; readonly seed: string; readonly tier: Tier }
  | { readonly type: 'open'; readonly seed: string; readonly tier: Tier }
  | { readonly type: 'pick'; readonly tier: Tier }
  | { readonly type: 'begin' }
  | { readonly type: 'home'; readonly seed: string; readonly tier: Tier }
  | { readonly type: 'select'; readonly action: Action }
  | { readonly type: 'cancel' }
  | { readonly type: 'confirm' }
  | { readonly type: 'show'; readonly page: Exclude<ShiftPage, 'home'> };

/** 四个部件都收的属性：玩家能看到的 View，以及公开的参数。 */
export interface ScreenProps {
  readonly view: View;
  readonly params: Params;
}

/** 主界面上不随预览变的数据：View、公开的参数，和刚确认的那一步以前的 View（开工时、切过屏以后为 null）。 */
export interface BoardData extends ScreenProps {
  readonly before: View | null;
}

/** 班次进行中交给主界面的全部数据：再加上正在预览的动作。 */
export interface ScreenData extends BoardData {
  readonly selected: Action | null;
}

/** 首页拿的：这一班的参数，和能不能选难度。 */
export interface HomeData {
  readonly params: Params;
  readonly picking: boolean;
}

/** 班次结束以后结算页一画出来就拿到的：你、老手、新手、全知四边的成绩单和公开的参数。事后看另由 hindsightProps 给，画完以后再算。 */
export interface SettlementData {
  readonly settlement: Settlement;
  readonly params: Params;
}

/** 按种子和难度档开一班：带通用内容包生成世界，开工时的状态，没有预览，显示主界面。 */
export function startShift(seed: string, tier: Tier): ShiftModel {
  return fresh(seed, tier, 'shift', false);
}

/** 打开页面、回首页时：这一班生成好，停在首页（文件开头第 2 条）。 */
export function openHome(seed: string, tier: Tier, picking: boolean): ShiftModel {
  return fresh(seed, tier, 'home', picking);
}

function fresh(seed: string, tier: Tier, page: ShiftPage, picking: boolean): ShiftModel {
  const world = generate(seed, PARAMS[tier], GENERAL_POOL);
  return { world, state: initial(world), before: null, selected: null, page, picking };
}

/** 班次的 reducer，规则见文件开头。 */
export function shiftReducer(model: ShiftModel, message: ShiftMessage): ShiftModel {
  switch (message.type) {
    case 'start':
      return startShift(message.seed, message.tier);
    case 'open':
      return model.world.seed === message.seed && model.world.params.tier === message.tier
        ? model
        : startShift(message.seed, message.tier);
    case 'pick':
      if (model.page !== 'home' || !model.picking) throw new Error('班次：只有能选难度的首页才能选难度');
      return openHome(model.world.seed, message.tier, true);
    case 'begin':
      if (model.page !== 'home') throw new Error('班次：不在首页，没有开工这一步');
      return { ...model, before: null, selected: null, page: 'shift' };
    case 'home':
      return openHome(message.seed, message.tier, true);
    case 'select':
      return { ...model, selected: message.action };
    case 'cancel':
      return { ...model, selected: null };
    case 'confirm': {
      if (model.selected === null) throw new Error('班次：没有正在预览的动作，不能确认');
      const state = apply(model.world, model.state, model.selected);
      return {
        ...model,
        state,
        before: model.state,
        selected: null,
        page: state.ended === null ? 'shift' : 'settlement',
      };
    }
    case 'show':
      if (model.state.ended === null) throw new Error('班次：还没结束，没有结算页');
      return { ...model, before: null, page: message.page };
  }
}

/** 首页能拿到的全部：world.params 和能不能选难度，不给 World 和 State。 */
export function homeProps(model: ShiftModel): HomeData {
  return { params: model.world.params, picking: model.picking };
}

/**
 * screenProps 里不随预览变的那几样。只看 world、state 和 before：App 照这三样记着它，选动作、取消时还是同一个对象，
 * 主界面照着它算的东西（定成败的那扇门、赶上车的把握）不用重算。
 */
export function boardProps({ world, state, before }: Pick<ShiftModel, 'world' | 'state' | 'before'>): BoardData {
  return {
    view: viewOf(world, state),
    before: before === null ? null : viewOf(world, before),
    params: world.params,
  };
}

/**
 * observe 的结果，同一个 world、同一个 state 只算一次：这一步的 View 到了下一步就是 before，还是同一个对象，照着它算过的
 * （bus.ts 的 busBar）不用重算。State 和 World 都不改动，所以记着的不会过时。
 */
const views = new WeakMap<World, WeakMap<State, View>>();
function viewOf(world: World, state: State): View {
  const known = views.get(world) ?? new WeakMap<State, View>();
  views.set(world, known);
  const view = known.get(state) ?? observe(world, state);
  known.set(state, view);
  return view;
}

/** 班次进行中界面能拿到的全部：observe 的结果、world.params 和正在预览的动作，不给 World 和 State。 */
export function screenProps(model: ShiftModel): ScreenData {
  return { ...boardProps(model), selected: model.selected };
}

/**
 * 班次结束以后结算页能拿到的全部：settle 算出的你、老手、新手和全知的成绩单和 world.params，不给 World、State 和种子。
 * 判负的班次也照常给（你那一边没有成绩单，换成判负的原因；App 在画的时候调它，不能抛错）。班次还没结束时抛错
 * （settle 的报错），这时不跑新手和全知。
 */
export function settlementProps(model: ShiftModel): SettlementData {
  return { settlement: settle(model.world, model.state), params: model.world.params };
}

/**
 * 班次结束以后的事后看（settlement.ts 的 hindsight）：要搜二十几次计划，App 画完结算页以后再调，结果交给结算页。
 * 不给 World、State 和种子。班次还没结束、判负的班次都抛错（hindsight 的报错）：判负的班次 App 不调它。
 */
export function hindsightProps(model: ShiftModel): Hindsight {
  return hindsight(model.world, model.state);
}

/** 开工那一刻玩家看到的：今天要赶哪班车照它定（bus.ts 的 todaysBus）。 */
export function openingView(model: ShiftModel): View {
  return observe(model.world, initial(model.world));
}

/** 上一局的你（settlement.ts 的 lastRunOf）：照本机成绩里存的走法，在这一班的世界里重走一遍；走不通、判负的为 null。 */
export function lastRun(model: ShiftModel, moves: string): ScoreCard | null {
  return lastRunOf(model.world, moves);
}

/** 这一班的链接（种子和难度档）：只给 App 写网址、复制链接、再玩这一局和再来一班用，不进 screenProps 和 settlementProps。 */
export function shiftLink(model: ShiftModel): ShiftLink {
  return { seed: model.world.seed, tier: model.world.params.tier };
}

/**
 * 这一班在本机成绩里的身份（records.ts 开头第 4 条）：种子、难度档和版本标记。指纹的原文是不带描述目录重新生成的世界
 * （描述改了不换标记）的房间和事件，加上去掉只给幽灵和星级用的数值以后的参数（recordParams）。只给 App 记成绩、读首页的
 * 上次成绩，不进 screenProps、homeProps 和 settlementProps（和 shiftLink 一样读 world.seed）。
 */
export function recordKey(model: ShiftModel): RecordKey {
  const { seed, params } = model.world;
  const plain = generate(seed, params);
  const fingerprint = JSON.stringify({ rooms: plain.rooms, events: plain.events, params: recordParams(params) });
  return { seed, tier: params.tier, version: recordVersion(fingerprint) };
}
