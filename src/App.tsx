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
 *    拿不到种子。
 * 5. 结算页（docs/TASKS.md 结算页那一项）：
 *    - 结算数据只在班次结束以后算（硬约束 10）：进行中是 null，不跑新手和全知；结束以后 world 和 state 不再变，切屏只改
 *      page，useMemo 不重算。page 为结算页却没有结算数据时直接抛错：reducer 保证结算页只在班次结束以后出现
 *      （shift.ts 开头第 2 条），走到这里说明出了错，马上暴露。
 *    - 回到班次、看结算：派发 show，在结束时的主界面和结算页之间切换。
 *    - 再玩这一局：同一个种子和难度档（shiftLink），网址不变，派发 start。
 *    - 换一局：newSeed 生成新种子，难度档不变；先 pushLink 新增一条历史记录（address.ts 开头第 2 条），再派发 start：
 *      pushState 抛错时班次不换，网址和班次不会对不上。随机数在事件处理函数里，reducer 仍是纯函数。
 *    - 回首页：newSeed 生成新种子，难度档不变；先 pushLink，再派发 home，回到能选难度的首页。
 *    - 切屏和开新的一班以后回到页面顶上（scroll.ts）。首页上换难度不滚：选难度在页面最下面。
 * 6. 首页（2026-12-13，HomeScreen.tsx）：
 *    - 选难度只在网址没带种子时能选。换难度先用 replaceLink 改写网址（不新增历史记录），再派发 pick，同一个种子按新的
 *      档重新生成；replaceState 抛错时班次不换。网址带了种子（比如发给试玩者的链接）时，首页只写这一班是哪一档，不能
 *      换，大家玩的是同一班。
 *    - 开工：派发 begin，世界和状态原样，换到主界面。
 *    - 已知的毛病：在能选难度的首页上刷新，网址已经带了种子，刷新以后的首页就不能选难度了。
 * 7. 渲染时只调用纯函数，所以 App 能在 Node 里用 react-dom/server 画出来（tests/ui-app.test.tsx）。
 *    每日班次（阶段 3）按日期定种子和难度档。
 * 8. 键盘的快捷键（2026-12-14，规则在 src/ui/shortcuts.ts）：主界面上、班次进行中、正在预览时，Enter 确认、Esc 取消，
 *    派发的就是确认、取消按钮派发的 confirm、cancel。AppView 在 effect 里订阅（keyboard.ts 的 watchKeys，在 document
 *    上听 keydown）：只在主界面上交进去 screenProps 的三样，首页和结算页上交 null，不听。model 一变就重新订阅，
 *    监听器手里的预览总是这一刻的。离上一次按 Enter 不到 ENTER_SETTLE（400）毫秒的 Enter 不确认（防连按，shortcuts.ts
 *    开头第 3 条）：上一次 Enter 的时刻记在 keyMemory 里，AppView 用 useRef 持有，每次订阅原样交进去。打开预览的那一下
 *    Enter 正是让 model 变了、要重新订阅的那一下，记在 effect 里面就丢了，连按的第二下照样会确认。
 * 9. 事后看（关口以后的第 2 批，2026-12-14，docs/DESIGN.md 的"事后看"）：要沿你的日志搜二十几次计划（桌面上中位数约
 *    50 毫秒，手机上估计三四倍），所以先画结算页，再算它。结算数据 result 变了（新的一班结束了）就在 effect 里用
 *    later.ts 的 afterPaint 等这一帧画完，再调 hindsightProps(model)，结果连同算它时的 result 一起存进 useState；渲染时只认
 *    和当前 result 是同一个对象的那一份，换了一班不显示上一班的，没算好以前交给结算页的是 null（写"正在算"）。effect 的
 *    依赖只有 result：回到班次、再看结算只改 page，result 不变，不重算，算好的那一份留着；effect 的清理取消还没跑的那一次
 *    （换了一班、卸载）。服务端渲染不跑 effect，画出来总是"正在算"。hindsightProps 抛错（引擎或全知算错了）时存 'failed'，
 *    那一块写"没算出来"，不一直写"正在算"；错照样抛出去，留在控制台，不吞掉。
 */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Action, Tier } from './engine';
import { copyLink, newSeed, pushLink, replaceLink, watchAddress, type Landing } from './ui/address';
import { HomeScreen } from './ui/HomeScreen';
import { watchKeys, type KeyMemory } from './ui/keyboard';
import { afterPaint } from './ui/later';
import type { ShiftLink } from './ui/link';
import { scrollToTop } from './ui/scroll';
import type { Hindsight } from './ui/settlement';
import { SettlementScreen } from './ui/SettlementScreen';
import { ShiftScreen } from './ui/ShiftScreen';
import {
  hindsightProps,
  homeProps,
  openHome,
  screenProps,
  settlementProps,
  shiftLink,
  shiftReducer,
  type SettlementData,
  type ShiftMessage,
  type ShiftModel,
} from './ui/shift';

export interface AppProps {
  /** 打开页面时网址给出的这一班，和首页能不能选难度：main.tsx 在渲染之前用 openLanding 读一次。只在第一次渲染时用。 */
  readonly landing: Landing;
}

export function App({ landing }: AppProps) {
  const [model, dispatch] = useReducer(shiftReducer, landing, (first: Landing) =>
    openHome(first.link.seed, first.link.tier, first.picking),
  );
  // 浏览器前进、后退：重开网址指向的那一班；同一班原样不动（reducer 的 open）。返回的取消监听就是 effect 的清理。
  useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);
  return <AppView model={model} dispatch={dispatch} />;
}

export interface AppViewProps {
  /** reducer 现在的状态。 */
  readonly model: ShiftModel;
  /** 把消息交给 reducer。 */
  readonly dispatch: (message: ShiftMessage) => void;
}

/** 算好的事后看，连同算它时的结算数据（文件开头第 9 条）。 */
interface HindsightFor {
  readonly result: SettlementData;
  readonly hindsight: Hindsight | 'failed';
}

/** 按 model 画首页、主界面或结算页，回调把消息交给 dispatch（文件开头第 3、5、6、9 条）。 */
export function AppView({ model, dispatch }: AppViewProps) {
  const data = useMemo(() => screenProps(model), [model]);
  // 结算只在班次结束以后算；切屏只改 page，world 和 state 不变，不重算（文件开头第 5 条）。
  const result = useMemo(() => (model.state.ended === null ? null : settlementProps(model)), [model.world, model.state]);
  // 事后看：结算数据变了，等这一帧画完再算；渲染时只认这一份结算数据的（文件开头第 9 条）。
  const [found, setFound] = useState<HindsightFor | null>(null);
  useEffect(() => {
    if (result === null) return undefined;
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
  const onSelect = useCallback((action: Action) => dispatch({ type: 'select', action }), [dispatch]);
  const onCancel = useCallback(() => dispatch({ type: 'cancel' }), [dispatch]);
  const onConfirm = useCallback(() => dispatch({ type: 'confirm' }), [dispatch]);
  const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);
  const onSettlement = useCallback(() => dispatch({ type: 'show', page: 'settlement' }), [dispatch]);
  const onBack = useCallback(() => dispatch({ type: 'show', page: 'shift' }), [dispatch]);
  const onReplay = useCallback(() => dispatch({ type: 'start', ...shiftLink(model) }), [model, dispatch]);
  const onNewShift = useCallback(() => {
    const next: ShiftLink = { seed: newSeed(), tier: shiftLink(model).tier };
    pushLink(next);
    dispatch({ type: 'start', ...next });
  }, [model, dispatch]);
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
    return <HomeScreen params={home.params} picking={home.picking} onPick={onPick} onStart={onStart} />;
  }

  if (model.page === 'settlement') {
    if (result === null) throw new Error('应用：班次还没结束，不该显示结算页');
    return (
      <SettlementScreen
        settlement={result.settlement}
        params={result.params}
        hindsight={hindsight}
        onBack={onBack}
        onReplay={onReplay}
        onNewShift={onNewShift}
        onHome={onHome}
        onCopyLink={onCopyLink}
      />
    );
  }
  return (
    <ShiftScreen
      view={data.view}
      params={data.params}
      selected={data.selected}
      onSelect={onSelect}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onCopyLink={onCopyLink}
      onSettlement={onSettlement}
    />
  );
}
