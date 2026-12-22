/**
 * 应用的根组件：一个 reducer 持有班次的 World 和 State、正在预览的动作和现在显示的那一屏（首页、主界面或结算页，
 * src/ui/shift.ts）。打开页面先画首页，它只拿到 homeProps 给出的 params 和能不能选难度，加上两个回调。开工以后画
 * 主界面，它只拿到 screenProps 给出的 View、params 和正在预览的动作，加上几个回调；点房间、房号或按钮是选一个动作
 * 预览，确认才执行，取消不改动班次的状态。确认收工还车以后画结算页，它只拿到 settlementProps 给出的结算数据和
 * params，加上几个回调；画完以后再补上 hindsightProps 给出的事后看（第 9 条）。
 *
 * 1. 种子和难度档来自网址（docs/DESIGN.md 技术架构的"网址"）：main.tsx 在渲染之前用 openLanding 读一次地址栏
 *    （没带种子就生成一个，不规范就改正；原来的网址有没有带种子，决定首页能不能选难度），作为 landing 传进来，只在
 *    第一次渲染时用。不要把 openLanding、newSeed 挪进渲染或 useReducer 的初始化函数：严格模式会把它们调两次，生成
 *    两个种子，网址和世界就对不上了。
 * 2. 浏览器前进、后退：effect 里订阅 popstate（address.ts 的 watchAddress），派发 reducer 的 open：网址指向另一班就从
 *    08:30 重开那一班（直接进主界面，不经首页），同一班（只改了 # 后面）原样不动。
 * 3. App 只持有 reducer 和 popstate 的订阅，画哪一屏、各个回调派发什么在 AppView：它拿 reducer 的 model 和 dispatch，
 *    自己只持有画完结算页以后算的事后看（第 9 条，从结算数据推出来的，不是班次的状态），测试直接把结束的 model 和记下消息的
 *    dispatch 交给它，查交给结算页的回调派发了什么（tests/ui-app.test.tsx；服务端渲染里 dispatch 什么也不做）。
 * 4. 复制链接：onCopyLink 按正在玩的这一班（shiftLink）复制只带 seed 和 tier 的链接，主界面和结算页只拿到这个回调，
 *    拿不到种子。复制挑战（结算页，第 10 条）也一样：onCopyChallenge 用同一个链接拼一段话（format.ts 的 challengeText，
 *    当前语言的文字由 useText 取），结算页只拿到回调。
 * 5. 结算页（docs/TASKS.md 结算页那一项）：
 *    - 结算数据只在班次结束以后算（硬约束 10）：进行中是 null，不跑新手和全知；结束以后 world 和 state 不再变，切屏只改
 *      page，useMemo 不重算。page 为结算页却没有结算数据时直接抛错：reducer 保证结算页只在班次结束以后出现
 *      （shift.ts 开头第 2 条），走到这里说明出了错，马上暴露。
 *    - 回到班次、看结算：派发 show，在结束时的主界面和结算页之间切换。
 *    - 再玩这一局：同一个种子和难度档（shiftLink），网址不变，派发 start。
 *    - 再来一班：新种子，难度档不变；结算页画完以后就挑好了（第 11 条），还没挑好时当场用 newSeed 生成。先 pushLink 新增一条
 *      历史记录（address.ts 开头第 2 条），再派发 start：pushState 抛错时班次不换，网址和班次不会对不上。随机数在 effect 和
 *      事件处理函数里，reducer 仍是纯函数。
 *    - 回首页：newSeed 生成新种子，难度档不变；先 pushLink，再派发 home，回到能选难度的首页。
 *    - 切屏和开新的一班以后回到页面顶上（scroll.ts）。首页上换难度不滚：选难度在页面最下面。
 * 6. 首页（2026-12-13，HomeScreen.tsx）：
 *    - 选难度只在网址没带种子时能选。换难度先用 replaceLink 改写网址（不新增历史记录），再派发 pick，同一个种子按新的
 *      档重新生成；replaceState 抛错时班次不换。网址带了种子（比如发给试玩者的链接）时，首页只写这一班是哪一档，不能
 *      换，大家玩的是同一班。
 *    - 开工：派发 begin，世界和状态原样，换到主界面。
 *    - 已知的毛病：在能选难度的首页上刷新，网址已经带了种子，刷新以后的首页就不能选难度了。
 * 7. 渲染时只调用纯函数（首页另外从传进来的存储读一次上次成绩，只读，第 10 条），所以 App 能在 Node 里用
 *    react-dom/server 画出来（tests/ui-app.test.tsx）。
 *    每日班次（阶段 3）按日期定种子和难度档。
 * 8. 键盘的快捷键（2026-12-14，规则在 src/ui/shortcuts.ts）：主界面上、班次进行中、正在预览时，Enter 确认、Esc 取消，
 *    派发的就是确认、取消按钮派发的 confirm、cancel。AppView 在 effect 里订阅（keyboard.ts 的 watchKeys，在 document
 *    上听 keydown）：只在主界面上交进去 screenProps，首页和结算页上交 null，不听。model 一变就重新订阅，
 *    监听器手里的预览总是这一刻的。离上一次按 Enter 不到 ENTER_SETTLE（400）毫秒的 Enter 不确认（防连按，shortcuts.ts
 *    开头第 3 条）：上一次 Enter 的时刻记在 keyMemory 里，AppView 用 useRef 持有，每次订阅原样交进去。打开预览的那一下
 *    Enter 正是让 model 变了、要重新订阅的那一下，记在 effect 里面就丢了，连按的第二下照样会确认。
 * 9. 事后看（关口以后的第 2 批，2026-12-14，docs/DESIGN.md 的"事后看"）：要沿你的日志搜二十几次计划（桌面上中位数约
 *    50 毫秒，手机上估计三四倍），所以先画结算页，再算它。结算数据 result 变了（新的一班结束了）就在 effect 里用
 *    later.ts 的 afterPaint 等这一帧画完，再调 hindsightProps(model)，结果连同算它时的 result 一起存进 useState；渲染时只认
 *    和当前 result 是同一个对象的那一份，换了一班不显示上一班的，没算好以前交给结算页的是 null（写"正在算"）。effect 的
 *    依赖只有 result：回到班次、再看结算只改 page，result 不变，不重算，算好的那一份留着；effect 的清理取消还没跑的那一次
 *    （换了一班、卸载）。服务端渲染不跑 effect，画出来总是"正在算"。hindsightProps 抛错（引擎或全知算错了）时存 'failed'，
 *    那一块写"没算出来"，不一直写"正在算"；错照样抛出去，留在控制台，不吞掉。判负的班次没有成绩，也就没有事后看
 *    （结算页不画那一块），不算。
 * 10. 本机成绩（关口以后的第 3 批，2026-12-14，docs/DESIGN.md 技术架构的"本机成绩"，规则在 src/ui/records.ts）：存储由
 *    属性 store 传进来（main.tsx 给 browserStore()，不给是 null：不读也不记，测试大多这样）。
 *    - 记：结算数据 result 变了（新的一班结束了）就在 layout effect 里记一次（recordPlay：读出以前的成绩簿，算出这一次是
 *      第几次、比最好的一次早晚多少、考勤卡打成什么样、收到哪张留言卡，写回），结果连同这一份 result 存进 useState，交给结算页"你的记录"那一块。layout effect
 *      在画到屏幕上以前跑，结算页第一次出现在屏幕上就带着这一块，下面的按钮不会跟着往下挪。同一份 result 只记一次：记过的
 *      result 记在 ref 里，effect 因为别的原因再跑（严格模式在挂上时多跑一遍）也不会多记一次；回到班次再看结算只改 page，
 *      result 不变，不再记。渲染时只认和当前 result 是同一个对象的那一份，换了一班不显示上一班的。
 *    - 没存进去（没有存储、读不出、写不进）：recordPlay 交回记上这一次的成绩簿（pending），留在 ref 里，这次打开页面以后
 *      再玩完都交给它接着记（records.ts 开头第 7 条），第几次、练习和首页的上次成绩在这次打开页面里照样对。
 *    - 首页的上次成绩：画首页时读一次（readHome，只读；有 pending 就看它），按这一班（recordKey）找；换了一班（选难度、
 *      回首页）重新读。回首页时上一班已经记好了，读到的就是它。
 *    - 复制挑战：话里的第几次取记下的这一次；还没记下时（用户看不到这一刻）当第一次写。判负、违规的这一次照实写
 *      （format.ts 的 challengeText）。
 *    - 判负的班次也记一次（records.ts 的 playResultOf：没有成绩，算玩过一次），违规的照常记成绩、不算最好的一次。
 * 11. 赶车（docs/DESIGN.md 的"成败"）：
 *    - 今天要赶哪班车（line）：换了一班就算一次。这一班玩过，还赶那时那一班（记在本机成绩里）；没玩过，照开工的 View 和考勤卡
 *      的松紧定（bus.ts 的 todaysBus，约十毫秒）。只看 world，玩到一半不会变。
 *    - 班次结束以后赶没赶上（bus.ts 的 busResult）、打的那一格、走法、能给的留言卡（notes.ts 的 notesFor，给哪一张由
 *      records.ts 定），和成绩一起记。上一局的你照记着的走法重走一遍（shift.ts 的 lastRun），和记下的这一次存在一起。
 *    - 下一班：记好以后，等结算页画完，挑一个新种子，照打了卡以后的松紧算出它要赶哪班车，写在考勤卡和"再来一班"的按钮上。
 *      点了就开这一班，写的是哪班就赶哪班。
 *    - 刚下班（reducer 的 before 还在）时结算页先放回放；从主界面回来的不放。
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useText } from './content';
import type { Action, Minute, Tier } from './engine';
import { copyChallenge, copyLink, newSeed, pushLink, replaceLink, watchAddress, type Landing } from './ui/address';
import { busResult, todaysBus } from './ui/bus';
import { openCard, punchOf } from './ui/card';
import { challengeText } from './ui/format';
import { HomeScreen } from './ui/HomeScreen';
import { watchKeys, type KeyMemory } from './ui/keyboard';
import { afterPaint } from './ui/later';
import type { ShiftLink } from './ui/link';
import { writeMoves } from './ui/moves';
import { notesFor } from './ui/notes';
import { playResultOf, readDuty, readHome, readHomeCard, recordPlay, type PlayOutcome, type RecordBook } from './ui/records';
import { scrollToTop } from './ui/scroll';
import type { Hindsight, ScoreCard } from './ui/settlement';
import { SettlementScreen } from './ui/SettlementScreen';
import { ShiftScreen } from './ui/ShiftScreen';
import {
  hindsightProps,
  homeProps,
  lastRun,
  openHome,
  openingView,
  recordKey,
  boardProps,
  settlementProps,
  shiftLink,
  shiftReducer,
  startShift,
  type SettlementData,
  type ShiftMessage,
  type ShiftModel,
} from './ui/shift';
import type { KeyValueStore } from './ui/storage';

export interface AppProps {
  /** 打开页面时网址给出的这一班，和首页能不能选难度：main.tsx 在渲染之前用 openLanding 读一次。只在第一次渲染时用。 */
  readonly landing: Landing;
  /** 本机成绩存在哪里（文件开头第 10 条）：main.tsx 给 browserStore()；不给是 null，不读也不记。 */
  readonly store?: KeyValueStore | null;
}

export function App({ landing, store = null }: AppProps) {
  const [model, dispatch] = useReducer(shiftReducer, landing, (first: Landing) =>
    openHome(first.link.seed, first.link.tier, first.picking),
  );
  // 浏览器前进、后退：重开网址指向的那一班；同一班原样不动（reducer 的 open）。返回的取消监听就是 effect 的清理。
  useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);
  return <AppView model={model} dispatch={dispatch} store={store} />;
}

export interface AppViewProps {
  /** reducer 现在的状态。 */
  readonly model: ShiftModel;
  /** 把消息交给 reducer。 */
  readonly dispatch: (message: ShiftMessage) => void;
  /** 本机成绩的存储（文件开头第 10 条），不给是 null。 */
  readonly store?: KeyValueStore | null;
}

/** 算好的事后看，连同算它时的结算数据（文件开头第 9 条）。 */
interface HindsightFor {
  readonly result: SettlementData;
  readonly hindsight: Hindsight | 'failed';
}

/** 记下的这一次成绩和上一局的你（没有为 null），连同记它时的结算数据（文件开头第 10、11 条）。 */
interface PlayedFor {
  readonly result: SettlementData;
  readonly outcome: PlayOutcome;
  readonly last: ScoreCard | null;
}

/** 挑好的下一班和它要赶的车，连同挑它时的结算数据（文件开头第 11 条）。 */
interface UpcomingFor {
  readonly result: SettlementData;
  readonly link: ShiftLink;
  readonly line: Minute;
}

/** 按 model 画首页、主界面或结算页，回调把消息交给 dispatch（文件开头第 3、5、6、9、10 条）。 */
export function AppView({ model, dispatch, store = null }: AppViewProps) {
  const t = useText();
  // 主界面的数据：选动作、取消时 View 还是同一个对象，照着它算的东西不重算（shift.ts 的 boardProps）。
  const board = useMemo(() => boardProps(model), [model.world, model.state, model.before]);
  const data = useMemo(() => ({ ...board, selected: model.selected }), [board, model.selected]);
  // 没存进去的成绩簿，这次打开页面里接着记（文件开头第 10 条）。
  const unsaved = useRef<RecordBook | null>(null);
  // 今天要赶的那班车，只看这一班（文件开头第 11 条）。
  const line = useMemo(() => {
    const { params } = model.world;
    const duty = readDuty(store, recordKey(model), params, unsaved.current);
    return duty.line ?? todaysBus(openingView(model), params, duty.pace);
  }, [model.world, store]);
  // 结算只在班次结束以后算；切屏只改 page，world 和 state 不变，不重算（文件开头第 5 条）。
  const result = useMemo(() => (model.state.ended === null ? null : settlementProps(model)), [model.world, model.state]);
  const bus = useMemo(() => (result === null ? null : busResult(result.settlement, line, result.params)), [result, line]);
  // 事后看：结算数据变了，等这一帧画完再算，判负的班次不算；渲染时只认这一份结算数据的（文件开头第 9 条）。
  const [found, setFound] = useState<HindsightFor | null>(null);
  useEffect(() => {
    if (result === null || result.settlement.kind === 'failed') return undefined;
    return afterPaint(() => {
      try {
        setFound({ result, hindsight: hindsightProps(model) });
      } catch (error) {
        setFound({ result, hindsight: 'failed' });
        throw error;
      }
    });
  }, [result]);
  const hindsight = found !== null && found.result === result ? found.hindsight : null;
  // 本机成绩：结算数据变了就在画到屏幕上以前记一次，同一份只记一次；渲染时只认这一份结算数据的（文件开头第 10 条）。
  const [played, setPlayed] = useState<PlayedFor | null>(null);
  const recorded = useRef<SettlementData | null>(null);
  useLayoutEffect(() => {
    if (result === null || bus === null || recorded.current === result) return;
    recorded.current = result;
    const { settlement, params } = result;
    const finished = {
      result: playResultOf(settlement),
      punch: punchOf(bus),
      moves: writeMoves(settlement.you.log),
      notes: notesFor(board.view, params, shiftLink(model).seed),
    };
    const { outcome, pending } = recordPlay(store, recordKey(model), finished, params, unsaved.current);
    unsaved.current = pending;
    const last = outcome.previousMoves === null ? null : lastRun(model, outcome.previousMoves);
    setPlayed({ result, outcome, last });
  }, [result]);
  const current = played !== null && played.result === result ? played : null;
  const outcome = current?.outcome ?? null;
  // 下一班：记好这一次以后，等结算页画完再挑（文件开头第 11 条）。
  const [upcoming, setUpcoming] = useState<UpcomingFor | null>(null);
  useEffect(() => {
    if (played === null) return undefined;
    return afterPaint(() => {
      const { params } = played.result;
      const link: ShiftLink = { seed: newSeed(), tier: params.tier };
      const { pace } = openCard(played.outcome.card, params);
      setUpcoming({ result: played.result, link, line: todaysBus(openingView(startShift(link.seed, link.tier)), params, pace) });
    });
  }, [played]);
  const nextShift = upcoming !== null && upcoming.result === result ? upcoming : null;
  // 首页的上次成绩和考勤卡：画首页时读一次，换了一班重新读（文件开头第 10 条）。
  const homeRecord = useMemo(
    () => (model.page === 'home' ? readHome(store, recordKey(model), unsaved.current) : null),
    [model.page, model.world, store],
  );
  const homeCard = useMemo(() => (model.page === 'home' ? readHomeCard(store, unsaved.current) : null), [model.page, model.world, store]);
  const onSelect = useCallback((action: Action) => dispatch({ type: 'select', action }), [dispatch]);
  const onCancel = useCallback(() => dispatch({ type: 'cancel' }), [dispatch]);
  const onConfirm = useCallback(() => dispatch({ type: 'confirm' }), [dispatch]);
  const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);
  const onCopyChallenge = useCallback(() => {
    if (result === null || bus === null) return Promise.resolve(false);
    const facts = { tier: result.params.tier, settlement: result.settlement, bus, play: outcome?.play ?? null };
    return copyChallenge(shiftLink(model), (href) => challengeText(facts, href, t));
  }, [model, result, bus, outcome, t]);
  const onSettlement = useCallback(() => dispatch({ type: 'show', page: 'settlement' }), [dispatch]);
  const onBack = useCallback(() => dispatch({ type: 'show', page: 'shift' }), [dispatch]);
  const onReplay = useCallback(() => dispatch({ type: 'start', ...shiftLink(model) }), [model, dispatch]);
  const onNewShift = useCallback(() => {
    const next: ShiftLink = nextShift?.link ?? { seed: newSeed(), tier: shiftLink(model).tier };
    pushLink(next);
    dispatch({ type: 'start', ...next });
  }, [model, dispatch, nextShift]);
  const onHome = useCallback(() => {
    const next: ShiftLink = { seed: newSeed(), tier: shiftLink(model).tier };
    pushLink(next);
    dispatch({ type: 'home', ...next });
  }, [model, dispatch]);
  const onPick = useCallback(
    (tier: Tier) => {
      replaceLink({ seed: shiftLink(model).seed, tier });
      dispatch({ type: 'pick', tier });
    },
    [model, dispatch],
  );
  const onStart = useCallback(() => dispatch({ type: 'begin' }), [dispatch]);
  // 切屏和开新的一班以后回到页面顶上。首页上换难度也会换一班（同一个种子按新的档重新生成），那时不滚：选难度在页面最下面。
  const shown = model.page === 'home' ? null : model.world;
  useEffect(() => scrollToTop(), [model.page, shown]);
  // 键盘的快捷键（文件开头第 8 条）：只在主界面上听；model 一变就重新订阅。上一次按 Enter 的时刻记在 ref 里，
  // 重新订阅也不丢。
  const keyMemory = useRef<KeyMemory>({ lastEnter: null });
  const keyScreen = model.page === 'shift' ? data : null;
  useEffect(
    () => watchKeys(keyScreen, (intent) => dispatch({ type: intent }), keyMemory.current),
    [keyScreen, dispatch],
  );

  if (model.page === 'home') {
    const home = homeProps(model);
    return (
      <HomeScreen
        params={home.params}
        line={line}
        picking={home.picking}
        record={homeRecord}
        card={homeCard}
        saved={unsaved.current === null}
        onPick={onPick}
        onStart={onStart}
      />
    );
  }

  if (model.page === 'settlement') {
    if (result === null || bus === null) throw new Error('应用：班次还没结束，不该显示结算页');
    return (
      <SettlementScreen
        settlement={result.settlement}
        params={result.params}
        bus={bus}
        last={current?.last ?? null}
        hindsight={hindsight}
        record={outcome}
        next={nextShift?.line ?? null}
        fresh={model.before !== null}
        onBack={onBack}
        onReplay={onReplay}
        onNewShift={onNewShift}
        onHome={onHome}
        onCopyLink={onCopyLink}
        onCopyChallenge={onCopyChallenge}
      />
    );
  }
  return (
    <ShiftScreen
      view={data.view}
      before={data.before}
      params={data.params}
      selected={data.selected}
      line={line}
      onSelect={onSelect}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onCopyLink={onCopyLink}
      onSettlement={onSettlement}
    />
  );
}
