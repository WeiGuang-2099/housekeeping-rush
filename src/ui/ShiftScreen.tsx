/**
 * 班次主界面（docs/DESIGN.md 的"界面、美术与声音"）：上面是赶车的那一条（BusBar.tsx）和时间轴，一起贴在屏幕顶上；中间是
 * 平面图，旁边是布草车和任务单，底部是动作栏（预览和五个按钮）；手机竖屏时布草车和任务单折到平面图下方（index.css）。
 * 布草车在任务单上面，不照线框图放在下面：任务单有 15 行，开过门的还多一行描述，越做越长，放在下面的布草车会落到
 * 贴底的动作栏后面，要往下滚才看得到（2026-12-13 试玩反馈）。放在上面，它的位置不随任务单变长而下移。
 *
 * 班次进行中只读 View：属性只有 observe 的结果、公开的参数和正在预览的动作（ScreenData，由 shift.ts 的 screenProps 给出），
 * 拿不到 World 和 State。预览由 preview.ts 按 View 和 params 算一次，交给各个部件：时间轴画虚影，平面图描出目标和路线，
 * 任务单描出那一行，布草车高亮要用的份数，动作栏写出代价。点房间、房号或按钮是选一个动作预览，
 * 确认才执行（onConfirm），取消不改动班次的状态。幽灵的进度不显示（docs/DESIGN.md 的"公平性约束"）。
 *
 * 赶车的那一条和时间轴上的那一段余量照 bus.ts 的 busBar 写，只在确认以后变，不跟着预览变；慢慢开的那扇门揭晓以前还是确认
 * 以前的样子（shown）。
 *
 * 页头在难度档后面画复制链接（CopyLink.tsx）。属性里没有种子，复制链接只是一个回调（onCopyLink），主界面不知道
 * 复制的是什么（docs/DESIGN.md 技术架构的"网址"）；不给回调就不画按钮，页头里只有游戏名和难度档。
 * 页头下面常驻一句目标和计分（语言包的 goal：今天要赶哪班车，贵宾超时、催房超时、没做完三类罚时的分钟数从
 * params.penalties 读）：整班都在，不被动作栏的字替掉，手机上也在第一屏。要赶哪班（line）由 App 从开工的 View 算好
 * （bus.ts 的 todaysBus），整班不变。它下面是能展开的"怎么玩"（Guide.tsx，和首页的一样），平常收着，点开不改动班次的状态。
 * 班次结束以后从结算页回来看结束时的主界面，动作栏里有"看结算"（ActionBar.tsx），点了调 onSettlement；属性里只有
 * 这个回调，没有结算数据。不给就不画。
 *
 * 开新的一班（View 的日志是空的）时，焦点放在页头的游戏名上（h1 的 tabIndex 为 -1）：结算页的"再玩这一局""再来一班"、
 * 浏览器前进后退换到另一班以后，按下去的按钮已经卸载，焦点不掉到 body 上，读屏软件从页头读起。打开页面时也一样。
 * 只在"是不是刚开的一班"变了时放一次，做了第一个动作以后不再动焦点。
 *
 * 动效（docs/DESIGN.md 美术方向的"动效"，关口以后的第 4 批）：确认了一个动作，日志正好多了一条（motion.ts 的 stepAfter，
 * 和上一次画的时候看到的最后一条比），就在 layout effect 里放这一步的动画（motion.ts 排时间，animate.ts 放），在画到屏幕上
 * 以前开始，第一帧就是这一步开始的样子，不先闪一下结束的样子。打开页面、回到班次、选预览、取消、换到另一班都不放。
 * effect 的清理把上一步的动画放到结束：下一步确认了、换了一班、离开主界面时不留到下一步。动画只动画面，班次的状态和
 * 能点什么都在确认那一刻就是新的。
 *
 * 定成败的那扇门（docs/DESIGN.md 的"成败"第一节，哪扇门在 door.ts）：刚确认的这一步开的是这样一扇门时，上面的动效分两段放，
 * 中间慢慢开门（act，landed 是揭晓了没有）。揭晓以前，页面照到了门口那一刻的 View 画（atDoor），时间轴、平面图、任务单和
 * 动作栏都还不知道门里什么样；门画在动作栏上沿的牌子上（DoorReveal.tsx）。揭晓的那一刻页面才换成这一步以后的样子，接着放
 * 后一段动效，牌子再留一会儿收走。中间点哪里、按什么键都直接到最后：牌子收走，页面是新的，点的那一下照常生效。服务端渲染和
 * 减少动态效果时没有这一段，页面直接是新的；动作栏里照样写一句这扇门定了什么（ActionBar.tsx）。
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useText } from '../content';
import { toClock, type Action, type LogEntry, type Minute } from '../engine';
import { ActionBar } from './ActionBar';
import { onNextInput, playMotion, prefersStill } from './animate';
import { busBar } from './bus';
import { BusBar } from './BusBar';
import { Cart } from './Cart';
import { CopyLink } from './CopyLink';
import { atDoor, doorOf } from './door';
import { DoorStage } from './DoorReveal';
import { FloorPlan } from './FloorPlan';
import { Guide } from './Guide';
import { afterDoorTracks, motionTracks, stepAfter, toDoorTracks } from './motion';
import { planEnd, previewAction } from './preview';
import type { ScreenData } from './shift';
import { slackChange } from './slack';
import { SoundSwitch, useSound } from './SoundProvider';
import { TaskSheet } from './TaskSheet';
import { Timeline } from './Timeline';

export interface ShiftScreenProps extends ScreenData {
  /** 今天要赶的那班车（bus.ts 的 todaysBus，从开工的 View 算的）。 */
  readonly line: Minute;
  /** 选一个动作预览（换一个也是它）。 */
  readonly onSelect: (action: Action) => void;
  /** 取消预览。 */
  readonly onCancel: () => void;
  /** 确认正在预览的动作，执行它。 */
  readonly onConfirm: () => void;
  /** 复制这一班的链接，返回是否成功。只是一个回调，主界面不知道种子；不给就不画复制按钮。 */
  readonly onCopyLink?: () => Promise<boolean>;
  /** 班次结束以后去结算页，交给动作栏的"看结算"；不给就不画那个按钮。 */
  readonly onSettlement?: () => void;
}

/** 正在慢慢开的那扇门是哪一步的，揭晓了没有。 */
interface DoorAct {
  readonly entry: LogEntry;
  readonly landed: boolean;
}

export function ShiftScreen({
  view,
  before,
  params,
  selected,
  line,
  onSelect,
  onCancel,
  onConfirm,
  onCopyLink,
  onSettlement,
}: ShiftScreenProps) {
  const t = useText();
  const { play } = useSound();
  const { vipLate, rushLate, unfinished } = params.penalties;
  const last = view.log[view.log.length - 1] ?? null;
  // 定成败的那扇门（见文件开头）。换了一步，上一步的 act 就不算数了。
  const door = useMemo(() => doorOf(before, view, params, line), [before, view, params, line]);
  const [doorAct, setDoorAct] = useState<DoorAct | null>(null);
  const act = door !== null && doorAct !== null && doorAct.entry === last ? doorAct : null;
  const page = useMemo(
    () => (act !== null && !act.landed && door !== null && before !== null ? atDoor(before, view, door) : view),
    [act, door, before, view],
  );
  const preview = selected === null ? null : previewAction(view, params, selected);
  // 余量和把握（见文件开头）；门还没揭晓时照确认以前的。
  const shown = page === view || before === null ? view : before;
  const bar = useMemo(() => busBar(shown, params, line), [shown, params, line]);
  const was = useMemo(() => (before === null ? null : busBar(before, params, line)), [before, params, line]);
  const fresh = view.log.length === 0;
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 开新的一班时焦点放在游戏名上（见文件开头）。
  useEffect(() => {
    if (fresh) headingRef.current?.focus();
  }, [fresh]);
  // 确认了一个动作就放这一步的动效；清理时把它放到结束（见文件开头）。开的是定成败的门时，换成慢慢开。
  const rootRef = useRef<HTMLElement>(null);
  const seenRef = useRef<LogEntry | null>(last);
  useLayoutEffect(() => {
    const seen = seenRef.current;
    seenRef.current = last;
    const root = rootRef.current;
    const entry = stepAfter(view, seen);
    if (root === null || entry === null) return undefined;
    if (door !== null && !prefersStill()) {
      setDoorAct({ entry, landed: false });
      return undefined;
    }
    return playMotion(root, motionTracks(view, params, line, { from: was, to: bar }));
  }, [view, params, line]);
  // 门开以前的一段动效、揭晓以后的一段。
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null || act === null) return undefined;
    return playMotion(
      root,
      act.landed ? afterDoorTracks(view, params, line, { from: was, to: bar }) : toDoorTracks(view, page, params, line),
    );
  }, [act]);
  // 中间点一下、按个键，直接到最后。
  useEffect(() => (act === null ? undefined : onNextInput(() => setDoorAct(null))), [act]);
  return (
    <main className="shift" ref={rootRef}>
      <header className="shift-header">
        <h1 tabIndex={-1} ref={headingRef}>
          {t.title}
        </h1>
        <span className="shift-tier">{t.tier[params.tier]}</span>
        <SoundSwitch />
        {onCopyLink !== undefined && <CopyLink onCopy={onCopyLink} />}
      </header>
      <p className="shift-goal">{t.goal(toClock(line), vipLate, rushLate, unfinished)}</p>
      <details className="shift-guide">
        <summary>{t.guide.title}</summary>
        <Guide params={params} line={line} />
      </details>
      <div className="shift-top">
        <BusBar
          now={page.minute}
          until={preview?.ok === true ? planEnd(preview.plan).to : null}
          line={line}
          bar={bar}
          change={shown === view ? slackChange(before, view, params) : 0}
        />
        <Timeline
          view={page}
          params={params}
          line={line}
          preview={preview}
          gap={bar === null || bar.today === 'void' ? null : { early: bar.earliest.at, bus: bar.bus }}
        />
      </div>
      <div className="shift-body">
        <FloorPlan view={page} params={params} preview={preview} onSelect={onSelect} />
        <aside className="shift-side">
          <Cart view={page} params={params} preview={preview} />
          <TaskSheet view={page} params={params} preview={preview} onSelect={onSelect} />
        </aside>
      </div>
      <ActionBar
        view={page}
        params={params}
        preview={preview}
        door={door === null ? null : { ...door, told: act === null || act.landed }}
        panel={
          door !== null && act !== null ? (
            <DoorStage
              door={door}
              line={line}
              onLanded={() => setDoorAct({ entry: act.entry, landed: true })}
              onEnd={() => setDoorAct(null)}
              onSound={play}
            />
          ) : null
        }
        onSelect={onSelect}
        onCancel={onCancel}
        onConfirm={onConfirm}
        onSettlement={onSettlement}
      />
    </main>
  );
}
