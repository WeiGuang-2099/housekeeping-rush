/**
 * 事件的界面在主界面上（2026-12-19 事件的界面，第 1 到 4 条和第 8 条的主界面部分）的单元测试。受控世界（tests/helpers/world.ts）
 * 里写明掷好的事件，每种事件各一组；性质测试在 tests/ui-events.property.test.tsx。
 *
 * 1. 回应（第 1 条）：失物、贵重失物、有人请你开门弹出以后，动作栏里先是这一步的结果句和"有事件要先回应"，下面是事件：
 *    说明、两个选项按钮（做法和分钟数，分钟数取自选项，ODD_PARAMS 下跟着换；帮对方开门一按就判负，不写分钟数）；房间和
 *    五个按钮都做不了，原因照旧。选了一个选项，说明照旧，下面换成这个选项的预览（标题是选项上的字，几点做完、记违规、
 *    判负，抢快的用醒目的样子），确认和取消。同一步弹出两件时写后面还有几件，回应完一件，下一件接着出来。判负以后动作栏
 *    不写还车，写判负。说明取得焦点的接线照源码查，选项按钮点了交出的动作把组件当函数调来查（tests/helpers/probe.tsx）。
 * 2. 键盘：没选选项时 Enter、Esc 都不管；选了一个选项，焦点在说明（不在控件上）或这个选项的按钮上时 Enter 确认（后者拦下
 *    默认动作），在另一个选项上不确认；Esc 取消。主界面画出来的每个能取得焦点的元素逐个按一遍。
 * 3. 结果句（第 2 条）：每种事件的那一句，种类、先后和文字；回来接着做的不再写开门看到；回应以后的三种；催房落在电话里时
 *    电话那一句照旧，另起一句。
 * 4. 任务单、时间轴（第 3 条）：回来时间的三种原因（任务单、时间轴小点的提示文字），做不了的原因不说是谁说的；做完的那一行
 *    折起来时写报修、登记了失物、没管失物；催房的旗在贵宾的旗上面另起一行、开工就留着；休息那一段从加送毛巾停下以后算起。
 * 5. 动效（第 4 条）：加送毛巾时圆点停一下、那一句在停下时出现；听到淋浴声在到门口时；客人回来请你稍后再来，方块不填、
 *    回来接着做的那一步不重放开门看到；报修时方块填到打扫做完，指针接着走；回应不走路，0 分钟的不动；弹出了事件的那一步，
 *    事件那一块在放完时淡入；事件的几句都不强调。
 * 6. 赶车的那一条（2026-12-22）：记了违规写不算赶上，时间轴上没有余量那一段；要回应的事件弹出时照常写余量和把握。
 *
 * 标准档的几何：12 楼 1201 到 1208 在门位 1 到 4（每两间一个门位），服务间是 12 楼门位 0，同层每个门位 1 分钟。
 * 退房房普通 30 分钟、2 份布草，主管电话报了已退才能进（开工时打一通，2 分钟）；续住房普通 15 分钟、1 份。
 * 事件的分钟数：淋浴声 1 分钟、20 分钟以后再来，客人回来请你 30 分钟以后再来，催房的时限从 params 读，加送毛巾 2 分钟、1 份，
 * 报修 2 分钟，失物登记 3 分钟（贵重的 5 分钟，HAND_PARAMS），拒绝开门 1 分钟。
 * 没写到的房间是整班不摘牌的请勿打扰房。
 */

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zhUi } from '../src/content/zh/ui';
import {
  illegalReasonForView,
  initial,
  observe,
  recall,
  toClock,
  type Action,
  type RoomId,
  type ScheduledEvent,
  type State,
  type View,
  type World,
} from '../src/engine';
import { ActionBar } from '../src/ui/ActionBar';
import actionBarSource from '../src/ui/ActionBar.tsx?raw';
import { busBar } from '../src/ui/bus';
import { factText, illegalText, oddsText, openedText, resultLines, slackText } from '../src/ui/format';
import { watchKeys, type FocusElement, type KeyEvent, type KeyHost } from '../src/ui/keyboard';
import { motionPlan, tracksOf, type MotionPlan } from '../src/ui/motion';
import { BUTTONS, buttonAction, canPick, previewAction } from '../src/ui/preview';
import { justOpened, resultKinds, roomInfos, type RoomFact } from '../src/ui/rooms';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import type { KeyIntent } from '../src/ui/shortcuts';
import { percentOf, timelineModel } from '../src/ui/timelineModel';
import { act, last, play, waitUntil } from './helpers/drive';
import { inTestLanguage } from './helpers/language';
import { parseMarkup, selectAll } from './helpers/markup';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';
import { callInRender, elementsIn, missingWiring, propsOf } from './helpers/probe';
import { chineseIn } from './helpers/source';
import { controlledWorld, departure, HAND_PARAMS, stayover, type RoomSetup } from './helpers/world';

const E = zhUi.events;
const DESCRIBED = 'stayover.business.normal.1';

/** 今天要赶的车：16:00，随便一班都行，事件不管它。 */
const LINE = 450;

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;

/** 这一刻的 View，深度冻结。 */
function viewOf(world: World, state: State): View {
  return deepFreeze(observe(world, state));
}

/** 主界面，selected 是正在预览的动作；上一步的 View 这里用不上，不给。 */
function screenHtml(world: World, state: State, selected: Action | null = null): string {
  return renderToStaticMarkup(
    <ShiftScreen
      view={viewOf(world, state)}
      before={null}
      params={world.params}
      selected={selected}
      line={LINE}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
      onSettlement={ignore}
    />,
  );
}

/** 只画动作栏，selected 是正在预览的动作。 */
function barHtml(world: World, state: State, selected: Action | null = null): string {
  const view = viewOf(world, state);
  const preview = selected === null ? null : previewAction(view, world.params, selected);
  return renderToStaticMarkup(
    <ActionBar view={view} params={world.params} preview={preview} onSelect={ignore} onCancel={ignore} onConfirm={ignore} onSettlement={ignore} />,
  );
}

/** 上一个动作的结果：种类和文字。 */
function resultsOf(world: World, state: State): { kind: string; text: string }[] {
  return resultLines(viewOf(world, state), world.params, zhUi).map((line) => ({ kind: line.kind, text: line.text }));
}

/** 上一个动作的结果有哪几句（含没有描述、写不出字的开门看到）。 */
function kindsOf(world: World, state: State): string[] {
  const view = viewOf(world, state);
  return resultKinds(view, world.params, recall(view, world.params));
}

/** 一间房的已知信息，和界面一样从 View 推。 */
function factsOf(world: World, state: State, room: number): readonly RoomFact[] {
  const view = viewOf(world, state);
  const info = roomInfos(view, world.params, recall(view, world.params)).find((candidate) => candidate.room.id === room);
  if (info === undefined) throw new Error(`View 里没有 ${room}`);
  return info.facts;
}

/** 任务单里 room 那一行。 */
function rowOf(html: string, room: number): string {
  const match = new RegExp(`<tr[^>]*data-room="${room}"[\\s\\S]*?</tr>`).exec(html);
  if (match === null) throw new Error(`任务单里没有 ${room} 这一行`);
  return match[0];
}

/** 这一步的时间表。 */
function planOf(world: World, state: State): MotionPlan {
  const plan = motionPlan(viewOf(world, state), world.params, LINE);
  if (plan === null) throw new Error('没有日志');
  return plan;
}

/**
 * 掷好事件的受控世界（标准档）。另有一间一直不去做的续住房 1205：写到的房间做完了也不是最后一间能做的，结果句里没有
 * "都做完了"那一句，每个用例只看事件的那几句。
 */
function eventWorld(rooms: Record<RoomId, RoomSetup>, events: ScheduledEvent[]): World {
  return controlledWorld({ 1205: stayover(), ...rooms }, { events });
}

describe('回应：动作栏里的事件', () => {
  // 1201 开工前已退：先打电话（2 分钟）问到，走 1 分钟到门口，30 分钟做完：09:03 弹出失物。
  const lost = (valuable: boolean) => eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable }]);
  const plain = lost(false);
  const popped = play(plain, initial(plain), act.call(), act.service(1201));

  it('弹出以后：结果句和"有事件要先回应"在上面，下面是说明和两个选项按钮（做法和分钟数）；不写后面还有几件', () => {
    const view = viewOf(plain, popped);
    expect(view.prompts.map((prompt) => prompt.key)).toEqual(['lostProperty:1201']);
    const html = barHtml(plain, popped);
    expect(html).toContain(
      `<p class="ab-hint">${zhUi.illegal.mustRespond}</p>` +
        `<div class="ab-prompt" data-prompt="lostProperty" role="group" aria-label="${E.promptLabel}" aria-live="off">` +
        `<p class="ab-prompt-text" tabindex="-1">${E.lostProperty(1201, '09:03')}</p>` +
        `<div class="ab-options" role="group" aria-label="${E.optionsLabel}">` +
        `<button type="button" class="ab-option" data-option="register">${E.register(3)}</button>` +
        `<button type="button" class="ab-option" data-option="ignore">${E.ignore(0)}</button></div></div>`,
    );
    expect(html).not.toContain('ab-prompt-more');
    // 钉住中文的样子。
    expect(E.lostProperty(1201, '09:03')).toBe('09:03 做完 1201，在房里捡到客人落下的东西。按规矩要装袋登记。');
    expect([E.register(3), E.ignore(0)]).toEqual(['装袋登记，3 分钟', '不管它，0 分钟']);
  });

  it('回应完以前：房间和五个按钮都做不了，点了照旧写"有事件要先回应"；只有回应的两个选项合法', () => {
    const view = viewOf(plain, popped);
    const params = plain.params;
    for (const type of BUTTONS) expect(canPick(view, params, buttonAction(type, view, params)), type).toBe(false);
    for (const room of view.rooms) expect(canPick(view, params, act.service(room.id)), String(room.id)).toBe(false);
    const preview = previewAction(view, params, act.call());
    expect(preview.ok ? null : illegalText(preview.reason, zhUi)).toBe(zhUi.illegal.mustRespond);
    for (const option of ['register', 'ignore']) expect(previewAction(view, params, act.respond(option)).ok, option).toBe(true);
    expect(previewAction(view, params, act.respond('refuse')).ok).toBe(false);
    const html = screenHtml(plain, popped);
    expect(selectAll(parseMarkup(html), '.ab-button').every((button) => button.attributes.has('disabled'))).toBe(true);
  });

  it('选了"装袋登记"：说明照旧，选项换成预览：标题是选项上的字，几点登记完；确认能按，没有醒目的样子', () => {
    const html = barHtml(plain, popped, act.respond('register'));
    expect(html).toContain(`<p class="ab-prompt-text" tabindex="-1">${E.lostProperty(1201, '09:03')}</p></div><div class="ab-head">`);
    expect(html).not.toContain('ab-option');
    expect(html).toContain(`<h2 class="ab-title">${E.register(3)}</h2>`);
    expect(html).toContain(`<ul class="ab-lines"><li>${E.registerPlan('09:06')}</li></ul>`);
    expect(html).toContain(`<button type="button" class="ab-confirm" title="${zhUi.shortcuts.confirm}">${zhUi.preview.confirm}</button>`);
    expect(E.registerPlan('09:06')).toBe('09:06 登记完');
  });

  it('选了"不管它"：0 分钟，预览只写记违规，用醒目的样子', () => {
    const html = barHtml(plain, popped, act.respond('ignore'));
    expect(html).toContain(`<h2 class="ab-title">${E.ignore(0)}</h2>`);
    expect(html).toContain(`<ul class="ab-lines is-grave"><li>${E.violationPlan}</li></ul>`);
    expect(E.violationPlan).toBe('这一班记违规：照常计分，结算页会标出来');
  });

  it('贵重失物：说明写钱包、要报给主管；登记要 5 分钟，预览写这通电话只报失物、不问房态', () => {
    const world = lost(true);
    const state = play(world, initial(world), act.call(), act.service(1201));
    const idle = barHtml(world, state);
    expect(idle).toContain(`<p class="ab-prompt-text" tabindex="-1">${E.valuableLostProperty(1201, '09:03')}</p>`);
    expect(idle).toContain(`<button type="button" class="ab-option" data-option="register">${E.report(5)}</button>`);
    const html = barHtml(world, state, act.respond('register'));
    expect(html).toContain(`<h2 class="ab-title">${E.report(5)}</h2>`);
    expect(html).toContain(`<ul class="ab-lines"><li>${E.reportPlan('09:08')}</li></ul>`);
    expect(E.report(5)).toBe('装袋登记，再打给主管报失物，5 分钟');
    expect(E.reportPlan('09:08')).toBe('09:08 报完；这通电话只报失物，不问房态');
  });

  it('分钟数取自选项：ODD_PARAMS 的失物登记 9 分钟、贵重的 13 分钟，拒绝开门 11 分钟', () => {
    // ODD_PARAMS：电话 4 分钟；服务间在 5 楼门位 0，501 在门位 1，走 2 分钟，普通的退房房 50 分钟，做完是 56（09:26）。
    for (const [valuable, minutes, label] of [
      [false, 9, E.register(9)],
      [true, 13, E.report(13)],
    ] as const) {
      const world = controlledWorld({ 501: departure() }, { params: ODD_PARAMS, events: [{ type: 'lostProperty', room: 501, valuable }] });
      const state = play(world, initial(world), act.call(), act.service(501));
      expect(barHtml(world, state)).toContain(`data-option="register">${label}</button>`);
      const lines = barHtml(world, state, act.respond('register'));
      expect(lines).toContain(toClock(56 + minutes));
    }
    const world = controlledWorld({ 501: departure() }, { params: ODD_PARAMS, events: [{ type: 'impostor', at: 0 }] });
    const state = play(world, initial(world), act.call(), act.service(501));
    expect(barHtml(world, state)).toContain(`data-option="refuse">${E.refuse(11)}</button>`);
    expect(barHtml(world, state, act.respond('refuse'))).toContain(E.refusePlan(toClock(67)));
  });

  describe('有人请你开门', () => {
    // 1207 在门位 4，走 4 分钟，15 分钟做完：08:49 弹出。
    const world = eventWorld({ 1207: stayover() }, [{ type: 'impostor', at: 0 }]);
    const state = play(world, initial(world), act.service(1207));

    it('说明和两个选项：请对方用自己的房卡开门 1 分钟；帮对方开门不写分钟数（一按就判负）', () => {
      const html = barHtml(world, state);
      expect(html).toContain(`data-prompt="impostor"`);
      expect(html).toContain(`<p class="ab-prompt-text" tabindex="-1">${E.impostor(1207, '08:49')}</p>`);
      expect(html).toContain(
        `<button type="button" class="ab-option" data-option="refuse">${E.refuse(1)}</button>` +
          `<button type="button" class="ab-option" data-option="open">${E.open}</button>`,
      );
      expect([E.refuse(1), E.open]).toEqual(['请对方用自己的房卡开门，1 分钟', '帮对方开门']);
      expect(E.impostor(1207, '08:49')).toBe(
        '08:49 做完 1207 出门时，有人说自己住在这一层，请你帮忙开一下房门。按规矩只能请客人用自己的房卡开门。',
      );
    });

    it('选了拒绝：几点说完；选了开门：只写判负，用醒目的样子', () => {
      expect(barHtml(world, state, act.respond('refuse'))).toContain(`<ul class="ab-lines"><li>${E.refusePlan('08:50')}</li></ul>`);
      const open = barHtml(world, state, act.respond('open'));
      expect(open).toContain(`<h2 class="ab-title">${E.open}</h2>`);
      expect(open).toContain(`<ul class="ab-lines is-grave"><li>${E.failPlan}</li></ul>`);
      expect(E.failPlan).toBe('班次立即结束，判负，没有成绩');
    });

    it('确认开门以后：班次判负，动作栏写判负，不写还完车；拒绝以后写一句结果', () => {
      const failed = play(world, state, act.respond('open'));
      expect(failed.ended).toBe('failed');
      const html = barHtml(world, failed);
      expect(html).toContain(`<p class="ab-hint">${E.failed('08:49')}</p>`);
      expect(html).not.toContain(zhUi.preview.ended('08:49'));
      expect(html).not.toContain('ab-prompt');
      expect(E.failed('08:49')).toBe('08:49 班次就此结束：判负，没有成绩');
      const refused = play(world, state, act.respond('refuse'));
      expect(resultsOf(world, refused)).toEqual([{ kind: 'refusedImpostor', text: E.refusedImpostor('08:50') }]);
      expect(E.refusedImpostor('08:50')).toBe('08:50 请对方用自己的房卡开门了');
    });
  });

  it('同一步弹出两件：写后面还有 1 件；回应完第一件，第二件接着出来，不再写还有几件', () => {
    const world = eventWorld({ 1201: departure() }, [
      { type: 'lostProperty', room: 1201, valuable: true },
      { type: 'impostor', at: 0 },
    ]);
    const both = play(world, initial(world), act.call(), act.service(1201));
    expect(viewOf(world, both).prompts.map((prompt) => prompt.type)).toEqual(['lostProperty', 'impostor']);
    const first = barHtml(world, both);
    expect(first).toContain(`${E.valuableLostProperty(1201, '09:03')}</p><p class="ab-prompt-more">${E.more(1)}</p>`);
    expect(E.more(1)).toBe('后面还有 1 件要回应');
    const next = play(world, both, act.respond('register'));
    const second = barHtml(world, next);
    expect(second).toContain(`<p class="ab-prompt-text" tabindex="-1">${E.impostor(1201, '09:03')}</p>`);
    expect(second).not.toContain('ab-prompt-more');
    expect(resultsOf(world, next)).toEqual([{ kind: 'registered', text: E.reported('09:08') }]);
  });

  it('选项按钮点了交出回应那个选项的动作（把组件当函数调）', () => {
    const view = viewOf(plain, popped);
    const selected: Action[] = [];
    const tree = callInRender(ActionBar, {
      view,
      params: plain.params,
      preview: null,
      onSelect: (action: Action) => selected.push(action),
      onCancel: ignore,
      onConfirm: ignore,
    });
    const panel = elementsIn(tree).find((element) => typeof element.type === 'function' && 'prompt' in propsOf(element));
    if (panel === undefined || typeof panel.type !== 'function') throw new Error('动作栏里没有事件那一块');
    const panelProps = propsOf(panel);
    expect(panelProps.prompt).toBe(view.prompts[0]);
    expect(panelProps.more).toBe(0);
    const render = panel.type as (props: Readonly<Record<string, unknown>>) => ReactNode;
    const buttons = elementsIn(callInRender(render, panelProps)).filter((element) => element.type === 'button');
    expect(buttons.map((button) => propsOf(button)['data-option'])).toEqual(['register', 'ignore']);
    for (const button of buttons) {
      const onClick = propsOf(button).onClick;
      if (typeof onClick !== 'function') throw new Error('选项按钮没有 onClick');
      (onClick as () => void)();
    }
    expect(selected).toEqual([act.respond('register'), act.respond('ignore')]);
  });

  it('测试语言：事件那一块、选项、预览和判负的说法都取自语言包，没有中文', () => {
    const view = viewOf(plain, popped);
    for (const selected of [null, act.respond('register'), act.respond('ignore')]) {
      const preview = selected === null ? null : previewAction(view, plain.params, selected);
      const html = renderToStaticMarkup(
        inTestLanguage(<ActionBar view={view} params={plain.params} preview={preview} onSelect={ignore} onCancel={ignore} onConfirm={ignore} />),
      );
      expect(chineseIn(html), JSON.stringify(selected)).toEqual([]);
      expect(html).toContain('[events.lostProperty 1201 09:03]');
    }
  });
});

const PROMPT_WIRING: readonly (readonly [string, string])[] = [
  ['事件的说明在弹出、选了选项、取消时取得焦点', 'useEffect(() => { if (promptId !== null) promptRef.current?.focus(); }, [promptId, chosen]);'],
  ['弹出的是哪一件：标识加弹出的时刻', 'const promptId = prompt === null ? null : `${prompt.key}@${prompt.at}`;'],
  ['选了哪个选项', "const chosen = preview?.action.type === 'respond' ? preview.action.option : null;"],
  ['说明挂上 ref，能取得焦点', '<p className="ab-prompt-text" tabIndex={-1} ref={textRef}>'],
  [
    '没选选项时事件那一块拿到 ref',
    '<PromptPanel prompt={prompt} view={view} more={view.prompts.length - 1} textRef={promptRef} onSelect={onSelect} />',
  ],
  [
    '选了选项时事件那一块也拿到 ref',
    '<PromptPanel prompt={prompt} view={view} more={view.prompts.length - 1} textRef={promptRef} onSelect={null} />',
  ],
];

describe('回应：说明取得焦点（照源码查）', () => {
  it('弹出、选了选项、取消时，焦点挪到事件的说明上', () => {
    expect(missingWiring(actionBarSource, PROMPT_WIRING)).toEqual([]);
  });

  it('自检：几种写错的样子都会被抓到', () => {
    const broken: readonly (readonly [string, string, string])[] = [
      ['不取得焦点', 'promptRef.current?.focus();', ''],
      ['选了选项以后不再取得焦点（依赖少了 chosen）', '[promptId, chosen]', '[promptId]'],
      ['说明没挂 ref', 'tabIndex={-1} ref={textRef}', 'tabIndex={-1}'],
      ['选了选项时没给 ref', 'textRef={promptRef} onSelect={null}', 'textRef={null} onSelect={null}'],
    ];
    for (const [label, search, replace] of broken) {
      expect(actionBarSource.split(search).length - 1, `${label}：源码里正好有一处`).toBe(1);
      expect(missingWiring(actionBarSource.split(search).join(replace), PROMPT_WIRING), label).not.toEqual([]);
    }
  });
});

/** 假的元素：标签名、属性表和 tabIndex。 */
function element(tagName: string, attributes: Readonly<Record<string, string>> = {}, tabIndex = 0): FocusElement {
  return { tagName, tabIndex, getAttribute: (name) => (Object.hasOwn(attributes, name) ? (attributes[name] ?? null) : null) };
}

/** 焦点在 focused 上按一下 key：交给 onKey 的意图和拦了几次默认动作。 */
function pressOn(view: View, world: World, selected: Action | null, focused: FocusElement | null, key: string): [KeyIntent[], number] {
  const listeners: ((event: KeyEvent) => void)[] = [];
  const host: KeyHost = {
    activeElement: focused,
    addEventListener: (_type, listener) => {
      listeners.push(listener);
    },
    removeEventListener: ignore,
  };
  const intents: KeyIntent[] = [];
  watchKeys({ view, before: null, params: world.params, selected }, (intent) => intents.push(intent), { lastEnter: null }, host);
  let prevented = 0;
  const event: KeyEvent = {
    key,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    defaultPrevented: false,
    timeStamp: 1000,
    preventDefault: () => {
      prevented++;
    },
  };
  for (const listener of listeners) listener(event);
  return [intents, prevented];
}

/**
 * 画出来的主界面里能取得焦点的元素（按钮、summary 和带 tabindex 的，不算 disabled 的）：名字和假元素。和
 * tests/ui-keyboard.test.tsx 的同名函数一样照开标签找，多认 data-option。
 */
function focusablesIn(html: string): { label: string; element: FocusElement }[] {
  const found: { label: string; element: FocusElement }[] = [];
  for (const match of html.matchAll(/<([a-z][a-z0-9]*)((?:\s+[\w-]+="[^"]*")*)\s*>/g)) {
    const tag = match[1] ?? '';
    const attributes: Record<string, string> = Object.fromEntries(
      [...(match[2] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map((pair) => [pair[1] ?? '', pair[2] ?? '']),
    );
    const native = tag === 'button' || tag === 'summary';
    const tabindex = attributes.tabindex;
    if ((!native && tabindex === undefined) || Object.hasOwn(attributes, 'disabled')) continue;
    const name = attributes.class?.split(' ')[0] ?? tag;
    const data = attributes['data-room'] ?? attributes['data-action'] ?? attributes['data-wait'] ?? attributes['data-option'];
    found.push({
      label: data === undefined ? name : `${name} ${data}`,
      element: element(tag === 'g' ? tag : tag.toUpperCase(), attributes, tabindex === undefined ? 0 : Number(tabindex)),
    });
  }
  return found;
}

describe('回应：键盘', () => {
  const world = eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable: false }]);
  const popped = play(world, initial(world), act.call(), act.service(1201));
  const view = viewOf(world, popped);
  const TEXT = element('P', {}, -1);
  const REGISTER = element('BUTTON', { type: 'button', class: 'ab-option', 'data-option': 'register' });
  const IGNORE = element('BUTTON', { type: 'button', class: 'ab-option', 'data-option': 'ignore' });

  it('没选选项：焦点在哪里，Enter、Esc 都不管', () => {
    for (const focused of [TEXT, REGISTER, IGNORE, null]) {
      expect(pressOn(view, world, null, focused, 'Enter')).toEqual([[], 0]);
      expect(pressOn(view, world, null, focused, 'Escape')).toEqual([[], 0]);
    }
  });

  it('选了登记：焦点在说明上 Enter 确认、不拦；在登记的按钮上确认、拦下；在另一个选项上不管；Esc 都是取消', () => {
    const selected = act.respond('register');
    expect(pressOn(view, world, selected, TEXT, 'Enter')).toEqual([['confirm'], 0]);
    expect(pressOn(view, world, selected, REGISTER, 'Enter')).toEqual([['confirm'], 1]);
    expect(pressOn(view, world, selected, IGNORE, 'Enter')).toEqual([[], 0]);
    for (const focused of [TEXT, REGISTER, IGNORE]) expect(pressOn(view, world, selected, focused, 'Escape')).toEqual([['cancel'], 0]);
  });

  it('画出来的每个能取得焦点的元素：没选选项时有说明和两个选项按钮；选了以后 Enter 确认的正好是游戏名和说明', () => {
    const idle = focusablesIn(screenHtml(world, popped)).map((focusable) => focusable.label);
    expect(idle).toEqual(expect.arrayContaining(['h1', 'ab-prompt-text', 'ab-option register', 'ab-option ignore']));
    for (const option of ['register', 'ignore']) {
      const selected = act.respond(option);
      const focusables = focusablesIn(screenHtml(world, popped, selected));
      expect(focusables.map((focusable) => focusable.label)).not.toContain(`ab-option ${option}`);
      const confirmed = focusables.filter((focusable) => pressOn(view, world, selected, focusable.element, 'Enter')[0].includes('confirm'));
      expect(confirmed.map((focusable) => focusable.label), option).toEqual(['h1', 'ab-prompt-text']);
      for (const focusable of focusables) {
        expect(pressOn(view, world, selected, focusable.element, 'Escape')[0], focusable.label).toEqual(['cancel']);
      }
    }
  });
});

describe('结果句：每种事件', () => {
  it('路上被叫住加送毛巾：开门看到在前，加送毛巾一句在后，写哪个门口、几分钟、车里少了几份', () => {
    const world = eventWorld({ 1207: stayover({ descriptionId: DESCRIBED }) }, [{ type: 'extraTowels', at: 0 }]);
    const state = play(world, initial(world), act.service(1207));
    // 08:31 在门位 1 被叫住，停 2 分钟；08:36 到 1207 门口，15 分钟做完是 08:51。
    expect(state.minute).toBe(21);
    expect(state.cart).toBe(6);
    const opened = openedText(viewOf(world, state), zhUi);
    expect(resultsOf(world, state)).toEqual([
      { kind: 'opened', text: opened },
      { kind: 'towels', text: E.towels('08:31', [1201, 1202], 2, 1) },
    ]);
    expect(E.towels('08:31', [1201, 1202], 2, 1)).toBe('08:31 在 1201、1202 门口被叫住，加送毛巾 2 分钟，车里少了 1 份');
  });

  it('车里没有布草时被叫住：写没给，照样耽误了 2 分钟；补货那一句照旧', () => {
    const world = eventWorld(
      { 1201: departure(), 1202: departure(), 1203: departure(), 1204: departure() },
      [{ type: 'extraTowels', at: 200 }],
    );
    let state = play(world, initial(world), act.call(), act.service(1201), act.service(1202), act.service(1203), act.service(1204));
    expect(state.cart).toBe(0);
    state = play(world, waitUntil(world, state, 200), act.restock());
    // 11:50 从门位 2 出发，在门位 2 就被叫住，停 2 分钟，走 2 分钟到服务间，补 5 分钟：11:59。
    expect(state.minute).toBe(209);
    expect(resultsOf(world, state)).toEqual([
      { kind: 'restocked', text: zhUi.preview.restocked('11:59', 8) },
      { kind: 'towels', text: E.towels('11:50', [1203, 1204], 2, 0) },
    ]);
    expect(E.towels('11:50', [1203, 1204], 2, 0)).toBe('11:50 在 1203、1204 门口被叫住要毛巾，车里没有了，没给，耽误 2 分钟');
  });

  it('加送毛巾以后布草不够：换掉这一步原来的那一句，写车里几份、要几份、没进门；加送毛巾那一句在前（先因后果）', () => {
    const world = eventWorld(
      { 1201: departure(), 1202: departure(), 1203: departure(), 1204: stayover(), 1207: stayover() },
      [{ type: 'extraTowels', at: 100 }],
    );
    const before = play(world, initial(world), act.call(), act.service(1201), act.service(1202), act.service(1203), act.service(1204));
    expect(before.cart).toBe(1);
    const state = play(world, before, act.service(1207));
    expect(last(state).outcome).toEqual({ type: 'turnedBack', room: 1207, reason: 'linenShort' });
    expect(resultsOf(world, state)).toEqual([
      { kind: 'towels', text: E.towels(toClock(109), [1203, 1204], 2, 1) },
      { kind: 'linenShort', text: E.linenShort(1207, 1, 0) },
    ]);
    expect(E.linenShort(1207, 2, 1)).toBe('车里只剩 1 份，不够 1207 第一次开门要的 2 份，没进门');
    expect(E.linenShort(1207, 1, 0)).toBe('车里没有布草了，1207 第一次开门要 1 份，没进门');
  });

  it('退房房要 2 份：出发时车里正好 2 份，路上加送毛巾给了 1 份，那一句写要 2 份、只剩 1 份', () => {
    const world = eventWorld(
      { 1201: departure(), 1202: departure(), 1203: departure(), 1207: departure() },
      [{ type: 'extraTowels', at: 90 }],
    );
    const before = play(world, initial(world), act.call(), act.service(1201), act.service(1202), act.service(1203));
    expect(before.cart).toBe(2);
    expect(before.minute).toBe(94);
    const state = play(world, before, act.service(1207));
    expect(last(state).outcome).toEqual({ type: 'turnedBack', room: 1207, reason: 'linenShort' });
    expect(resultsOf(world, state)).toEqual([
      { kind: 'towels', text: E.towels(toClock(94), [1203, 1204], 2, 1) },
      { kind: 'linenShort', text: E.linenShort(1207, 2, 1) },
    ]);
  });

  it('加送毛巾以后来不及在 17:00 前敲门：写来不及，加送毛巾那一句在前', () => {
    const world = eventWorld({ 1207: stayover() }, [{ type: 'extraTowels', at: 500 }]);
    const { breakEarliest } = world.params.shift;
    const rested = play(world, waitUntil(world, initial(world), breakEarliest), act.break());
    const state = play(world, waitUntil(world, rested, 505), act.service(1207));
    expect(last(state).outcome).toEqual({ type: 'turnedBack', room: 1207, reason: 'hardStop' });
    expect(resultsOf(world, state)).toEqual([
      { kind: 'towels', text: E.towels('16:56', [1201, 1202], 2, 1) },
      { kind: 'tooLate', text: E.tooLate(1207, '17:00') },
    ]);
    expect(E.tooLate(1207, '17:00')).toBe('来不及在 17:00 前敲 1207 的门');
  });

  it('听到淋浴声：换掉这一步原来的那一句，写几点到门口、几点以后再来', () => {
    const world = eventWorld({ 1203: stayover() }, [{ type: 'showerNoise', room: 1203 }]);
    const state = play(world, initial(world), act.service(1203));
    expect(kindsOf(world, state)).toEqual(['shower']);
    expect(resultsOf(world, state)).toEqual([{ kind: 'shower', text: E.shower(1203, '08:32', '08:52') }]);
    expect(E.shower(1203, '08:32', '08:52')).toBe('08:32 到 1203 门口，里面有淋浴声，08:52 以后再来');
  });

  it('客人回来请你稍后再来：开门看到后面接一句，不写到 17:00 没做完；回来接着做完，写接着做完了，不再写开门看到', () => {
    const world = eventWorld({ 1203: stayover({ descriptionId: DESCRIBED }) }, [
      { type: 'guestReturns', room: 1203, afterWork: 8, outcome: 'comeBackLater' },
    ]);
    const back = play(world, initial(world), act.service(1203));
    const opened = openedText(viewOf(world, back), zhUi);
    expect(resultsOf(world, back)).toEqual([
      { kind: 'opened', text: opened },
      { kind: 'guestBack', text: E.guestBack(1203, '08:40', 8, '09:10') },
    ]);
    expect(justOpened(viewOf(world, back))?.id).toBe(1203);
    expect(E.guestBack(1203, '08:40', 8, '09:10')).toBe('08:40 1203 做到第 8 分钟，客人回来了，请你 09:10 以后再来');
    const resumed = play(world, waitUntil(world, back, 40), act.service(1203));
    expect(justOpened(viewOf(world, resumed))).toBeNull();
    expect(resultsOf(world, resumed)).toEqual([{ kind: 'resumed', text: E.resumed(1203, '09:17') }]);
    expect(E.resumed(1203, '09:17')).toBe('09:17 接着做完了 1203');
  });

  it('回来接着做，做到 17:00 还没做完：写接着做、到 17:00 还没做完', () => {
    const world = eventWorld({ 1203: stayover() }, [{ type: 'guestReturns', room: 1203, afterWork: 8, outcome: 'comeBackLater' }]);
    const back = play(world, initial(world), act.service(1203));
    const rested = play(world, waitUntil(world, back, world.params.shift.breakEarliest), act.break());
    const cut = play(world, waitUntil(world, rested, 505), act.service(1203));
    expect(last(cut).outcome).toMatchObject({ type: 'interrupted', reason: 'hardStop', room: 1203 });
    expect(resultsOf(world, cut)).toEqual([{ kind: 'resumed', text: E.resumedCut(1203, '17:00') }]);
    expect(E.resumedCut(1203, '17:00')).toBe('接着做 1203，到 17:00 还没做完');
  });

  it('客人回来说请继续：做完照旧，加一句', () => {
    const world = eventWorld({ 1203: stayover({ descriptionId: DESCRIBED }) }, [
      { type: 'guestReturns', room: 1203, afterWork: 5, outcome: 'continue' },
    ]);
    const state = play(world, initial(world), act.service(1203));
    expect(state.minute).toBe(17);
    expect(kindsOf(world, state)).toEqual(['opened', 'guestStays']);
    expect(resultsOf(world, state).at(-1)).toEqual({ kind: 'guestStays', text: E.guestStays(1203, '08:37') });
    expect(E.guestStays(1203, '08:37')).toBe('08:37 1203 的客人回来了，说请继续');
  });

  it('前台催房：打扫的那一步做完时加一句，写哪间、几点前做完', () => {
    const world = eventWorld({ 1201: departure(), 1207: stayover() }, [{ type: 'rushRequest', room: 1201, at: 10 }]);
    const state = play(world, initial(world), act.service(1207));
    const deadline = toClock(10 + world.params.events.rushRequest.minutesAllowed);
    // 1207 没有描述，开门看到写不出字，只剩催房那一句。
    expect(kindsOf(world, state)).toEqual(['opened', 'rush']);
    expect(resultsOf(world, state)).toEqual([{ kind: 'rush', text: E.rush(1201, deadline) }]);
    expect(E.rush(1201, '09:55')).toBe('前台催房：1201 的客人已经走了，09:55 前做完');
  });

  it('催的时候正在做催的那一间：这一步做完了，写已经做完了、赶上了，不叫人再去做', () => {
    // 08:40 前台催 1201（时限是 10 加 minutesAllowed），这时 1201 正在做（3 到 33），这一步做完。
    const world = eventWorld({ 1201: departure() }, [{ type: 'rushRequest', room: 1201, at: 10 }]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    const deadline = 10 + world.params.events.rushRequest.minutesAllowed;
    expect(viewOf(world, state).rooms.find((room) => room.id === 1201)?.doneAt).toBe(33);
    expect(resultsOf(world, state)).toEqual([{ kind: 'rush', text: E.rushDone(1201, toClock(deadline), '09:03', true) }]);
    expect(E.rushDone(1201, '09:55', '09:03', true)).toBe('前台催房：1201 的客人已经走了，要 09:55 前做完；09:03 已经做完了，赶上了');
  });

  it('时限比一步短时（参数里改短）：这一步做完了却超了时，写才做完、超时了；还没做、已经过了时限，写已经超时了', () => {
    const { standard } = HAND_PARAMS;
    const short = { ...standard, events: { ...standard.events, rushRequest: { ...standard.events.rushRequest, minutesAllowed: 5 } } };
    const setup = { 1201: departure(), 1205: stayover(), 1207: stayover() };
    const rush: ScheduledEvent[] = [{ type: 'rushRequest', room: 1201, at: 10 }];
    // 1201 在 3 到 33 做，10 催，时限 15。
    const late = controlledWorld(setup, { params: short, events: rush });
    const cleaned = play(late, initial(late), act.call(), act.service(1201));
    expect(resultsOf(late, cleaned)).toEqual([{ kind: 'rush', text: E.rushDone(1201, '08:45', '09:03', false) }]);
    expect(E.rushDone(1201, '08:45', '09:03', false)).toBe('前台催房：1201 的客人已经走了，要 08:45 前做完；09:03 才做完，超时了');
    // 去做 1207（4 到 19），10 催 1201，这一步结束时已经过了 15 的时限。
    const passed = controlledWorld(setup, { params: short, events: rush });
    const elsewhere = play(passed, initial(passed), act.service(1207));
    expect(resultsOf(passed, elsewhere)).toEqual([{ kind: 'rush', text: E.rushPassed(1201, '08:45') }]);
    expect(E.rushPassed(1201, '08:45')).toBe('前台催房：1201 的客人已经走了，要 08:45 前做完，已经超时了');
  });

  it('催房两种说法的边界：正好在时限做完算赶上；这一步正好在时限结束、还没做完算超时，晚一分钟的时限照常叫人去做', () => {
    const { standard } = HAND_PARAMS;
    const allowing = (minutesAllowed: number) => ({
      ...standard,
      events: { ...standard.events, rushRequest: { ...standard.events.rushRequest, minutesAllowed } },
    });
    const setup = { 1201: departure(), 1205: stayover(), 1207: stayover() };
    const rush: ScheduledEvent[] = [{ type: 'rushRequest', room: 1201, at: 10 }];
    // 1201 在 3 到 33 做：时限 10 加 23 正好是 33。
    const exact = controlledWorld(setup, { params: allowing(23), events: rush });
    const cleaned = play(exact, initial(exact), act.call(), act.service(1201));
    expect(resultsOf(exact, cleaned)).toEqual([{ kind: 'rush', text: E.rushDone(1201, '09:03', '09:03', true) }]);
    // 做 1207 的这一步在 19 结束：时限 10 加 9 正好是 19，已经超时；10 加 10 是 20，还来得及。
    const atEnd = controlledWorld(setup, { params: allowing(9), events: rush });
    expect(resultsOf(atEnd, play(atEnd, initial(atEnd), act.service(1207)))).toEqual([
      { kind: 'rush', text: E.rushPassed(1201, '08:49') },
    ]);
    const after = controlledWorld(setup, { params: allowing(10), events: rush });
    expect(resultsOf(after, play(after, initial(after), act.service(1207)))).toEqual([{ kind: 'rush', text: E.rush(1201, '08:50') }]);
  });

  it('催房落在电话里：电话那一句照旧（不再报催的那一间），催房另起一句', () => {
    const world = eventWorld({ 1201: departure(), 1202: departure() }, [{ type: 'rushRequest', room: 1201, at: 1 }]);
    const state = play(world, initial(world), act.call());
    expect(resultsOf(world, state)).toEqual([
      { kind: 'called', text: zhUi.preview.called([1202], []) },
      { kind: 'rush', text: E.rush(1201, toClock(1 + world.params.events.rushRequest.minutesAllowed)) },
    ]);
  });

  it('同一步里先报修再弹出失物：说明写做完那间房的时刻，不写弹出的时刻（晚报修的 2 分钟）', () => {
    const world = eventWorld({ 1201: departure() }, [
      { type: 'maintenance', room: 1201 },
      { type: 'lostProperty', room: 1201, valuable: false },
    ]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    const view = viewOf(world, state);
    expect(view.rooms.find((room) => room.id === 1201)?.doneAt).toBe(33);
    expect(view.prompts.map((prompt) => prompt.at)).toEqual([35]);
    expect(barHtml(world, state)).toContain(`<p class="ab-prompt-text" tabindex="-1">${E.lostProperty(1201, '09:03')}</p>`);
  });

  it('做完最后一间能做的房间时弹出失物：那一步先要回应，不写收工的样子；回应完的那一步再写一次，带上收工的样子，不再闪', () => {
    // 只写了 1201，别的都是整班不摘牌的请勿打扰房：做完 1201 就是最后一间能做的。
    const world = controlledWorld({ 1201: departure() }, { events: [{ type: 'lostProperty', room: 1201, valuable: false }] });
    const cleaned = play(world, initial(world), act.call(), act.service(1201));
    const view = viewOf(world, cleaned);
    const hung = view.rooms.filter((room) => room.doneAt === null).map((room) => room.id);
    const total = view.rooms.length;
    expect(resultsOf(world, cleaned).at(-1)).toEqual({ kind: 'doneAll', text: zhUi.preview.doneAll(total, hung, [], null) });
    expect(planOf(world, cleaned).lines.find((line) => line.kind === 'doneAll')?.mark).toBe(true);
    const answered = play(world, cleaned, act.respond('register'));
    expect(kindsOf(world, answered)).toEqual(['registered', 'doneAll']);
    // 还没休息：收工的样子是休息过才能收工。
    expect(resultsOf(world, answered).at(-1)).toEqual({
      kind: 'doneAll',
      text: zhUi.preview.doneAll(total, hung, [], zhUi.preview.breakFirst),
    });
    const plan = planOf(world, answered);
    expect(plan.lines.find((line) => line.kind === 'doneAll')?.mark).toBe(false);
    expect(plan.rings).toEqual([]);
    // 回应以后接着等一下：不再写。
    expect(kindsOf(world, play(world, answered, act.wait(5)))).toEqual([]);
  });

  it('做完最后一间时排着两件：回应完第一件还有一件要回应，不写都做完了；两件都回应完才写', () => {
    const world = controlledWorld(
      { 1201: departure() },
      { events: [{ type: 'lostProperty', room: 1201, valuable: false }, { type: 'impostor', at: 0 }] },
    );
    const cleaned = play(world, initial(world), act.call(), act.service(1201));
    expect(viewOf(world, cleaned).prompts.map((prompt) => prompt.type)).toEqual(['lostProperty', 'impostor']);
    const first = play(world, cleaned, act.respond('register'));
    expect(kindsOf(world, first)).toEqual(['registered']);
    const second = play(world, first, act.respond('refuse'));
    expect(kindsOf(world, second)).toEqual(['refusedImpostor', 'doneAll']);
  });

  it('报修：做完以后花 2 分钟，加一句', () => {
    const world = eventWorld({ 1207: stayover({ descriptionId: DESCRIBED }) }, [{ type: 'maintenance', room: 1207 }]);
    const state = play(world, initial(world), act.service(1207));
    expect(state.minute).toBe(21);
    expect(kindsOf(world, state)).toEqual(['opened', 'maintenance']);
    expect(resultsOf(world, state).at(-1)).toEqual({ kind: 'maintenance', text: E.maintenance(1207, 2) });
    expect(E.maintenance(1207, 2)).toBe('1207 要报修，花了 2 分钟');
  });

  it('回应以后：登记完失物、不管失物记了违规、请对方用自己的房卡开门，各一句', () => {
    const world = eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable: false }]);
    const popped = play(world, initial(world), act.call(), act.service(1201));
    expect(resultsOf(world, play(world, popped, act.respond('register')))).toEqual([{ kind: 'registered', text: E.registered('09:06') }]);
    const ignored = play(world, popped, act.respond('ignore'));
    expect(ignored.violation).toBe(true);
    expect(resultsOf(world, ignored)).toEqual([{ kind: 'ignored', text: E.ignored }]);
    expect([E.registered('09:06'), E.reported('09:08'), E.ignored]).toEqual([
      '09:06 登记完失物',
      '09:08 登记完失物，也报给了主管',
      '不管失物，记了违规',
    ]);
  });

  it('一步里几种事件的句子按时刻先后（日志里就是这个顺序），排在这一步自己的那一句后面、原来就有的几句前面；每一句的种类都不同', () => {
    // 打完电话去 1201，08:33 在门位 1（就是 1201 的门口）被叫住，08:35 开门，09:00 前台催 1202，09:05 做完、报修到 09:07。
    // 1201 是贵宾房，赶上了时限。
    const world = eventWorld({ 1201: departure({ vipDeadline: 270 }), 1202: departure() }, [
      { type: 'extraTowels', at: 0 },
      { type: 'maintenance', room: 1201 },
      { type: 'rushRequest', room: 1202, at: 30 },
    ]);
    const state = play(world, initial(world), act.call(), act.service(1201));
    expect(last(state).events.map((record) => [record.type, record.at])).toEqual([
      ['extraTowels', 3],
      ['rushRequest', 30],
      ['maintenance', 35],
    ]);
    const kinds = kindsOf(world, state);
    expect(kinds).toEqual(['opened', 'towels', 'rush', 'maintenance', 'vipInTime']);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(resultsOf(world, state).map((line) => line.kind)).toEqual(['towels', 'rush', 'maintenance', 'vipInTime']);
  });
});

describe('任务单和时间轴', () => {
  it('听到淋浴声：任务单写听到淋浴声、几点以后再来；时间轴的小点按这个原因写；做不了的原因不说是谁说的', () => {
    const world = eventWorld({ 1203: stayover() }, [{ type: 'showerNoise', room: 1203 }]);
    const state = play(world, initial(world), act.service(1203));
    expect(factsOf(world, state, 1203)).toEqual([{ code: 'comeBack', at: 22, cause: 'shower' }]);
    const html = screenHtml(world, state);
    expect(rowOf(html, 1203)).toContain(zhUi.taskSheet.comeBack.shower('08:52'));
    expect(timelineModel(viewOf(world, state), world.params, LINE).comeBacks).toEqual([{ room: 1203, at: 22, cause: 'shower' }]);
    expect(html).toContain(`data-cause="shower" title="${zhUi.timeline.comeBackTitle.shower(1203, '08:52')}"`);
    const reason = illegalReasonForView(viewOf(world, state), world.params, act.service(1203));
    expect(reason).toEqual({ code: 'comeBackLater', room: 1203, comeBackAt: 22, arrival: 3 });
    if (reason === null) throw new Error('应当做不了');
    expect(illegalText(reason, zhUi)).toBe('1203 要 08:52 以后才能进，现在出发 08:33 就到了');
  });

  it('客人回来请你稍后再来：任务单写客人回来了、几点以后再来，还有已做的分钟数；时间轴的小点也是', () => {
    const world = eventWorld({ 1203: stayover() }, [{ type: 'guestReturns', room: 1203, afterWork: 8, outcome: 'comeBackLater' }]);
    const state = play(world, initial(world), act.service(1203));
    expect(factsOf(world, state, 1203)).toEqual([
      { code: 'comeBack', at: 40, cause: 'guestBack' },
      { code: 'mess', level: 'normal', minutes: 15 },
      { code: 'workDone', minutes: 8, total: 15 },
    ]);
    const html = screenHtml(world, state);
    expect(rowOf(html, 1203)).toContain(zhUi.taskSheet.comeBack.guestBack('09:10'));
    expect(html).toContain(`title="${zhUi.timeline.comeBackTitle.guestBack(1203, '09:10')}"`);
    expect(zhUi.timeline.comeBackTitle.guestBack(1203, '09:10')).toBe('1203 客人回来了，说 09:10 以后再来');
  });

  it('后来又敲门被拒：回来时间的原因跟着换成最近的那一次', () => {
    // 1203 的客人 08:50 才出门：08:32 敲门被拒，09:00 再来；回来做到第 8 分钟客人回来了，请你 09:38 以后再来。
    const world = eventWorld({ 1203: stayover({ availableFrom: 20 }) }, [
      { type: 'guestReturns', room: 1203, afterWork: 8, outcome: 'comeBackLater' },
    ]);
    const refused = play(world, initial(world), act.service(1203));
    expect(factsOf(world, refused, 1203)).toContainEqual({ code: 'comeBack', at: 30, cause: 'refused' });
    const back = play(world, waitUntil(world, refused, 30), act.service(1203));
    expect(factsOf(world, back, 1203)).toContainEqual({ code: 'comeBack', at: 68, cause: 'guestBack' });
  });

  it('做完的那一行折起来时写报修了、登记了失物、没管失物（违规），在几点做完后面', () => {
    const world = eventWorld({ 1201: departure(), 1207: stayover() }, [
      { type: 'maintenance', room: 1207 },
      { type: 'lostProperty', room: 1201, valuable: false },
    ]);
    const repaired = play(world, initial(world), act.service(1207));
    expect(factsOf(world, repaired, 1207)).toEqual([
      { code: 'done', at: 19 },
      { code: 'maintenance' },
      { code: 'mess', level: 'normal', minutes: 15 },
    ]);
    const summary = (html: string, room: number): string => {
      const match = /<summary>([\s\S]*?)<\/summary>/.exec(rowOf(html, room));
      if (match?.[1] === undefined) throw new Error(`${room} 没有折起来`);
      return match[1];
    };
    expect(summary(screenHtml(world, repaired), 1207)).toContain(zhUi.taskSheet.maintenance);
    const popped = play(world, repaired, act.call(), act.service(1201));
    expect(factsOf(world, popped, 1201)).not.toContainEqual({ code: 'lostRegistered' });
    const registered = play(world, popped, act.respond('register'));
    expect(factsOf(world, registered, 1201)).toContainEqual({ code: 'lostRegistered' });
    expect(summary(screenHtml(world, registered), 1201)).toContain(zhUi.taskSheet.lostRegistered);
    const ignored = play(world, popped, act.respond('ignore'));
    expect(factsOf(world, ignored, 1201)).toContainEqual({ code: 'lostIgnored' });
    expect(summary(screenHtml(world, ignored), 1201)).toContain(zhUi.taskSheet.lostIgnored);
    expect(factText({ code: 'lostIgnored' }, zhUi)).toBe('没管失物（违规）');
  });

  it('前台催房：旗在贵宾的旗上面那一行，开工就留着，旗出来时时间轴不变高、贵宾的旗不挪行', () => {
    const world = eventWorld({ 1201: departure(), 1202: departure({ vipDeadline: 270 }), 1207: stayover() }, [
      { type: 'rushRequest', room: 1201, at: 10 },
    ]);
    const start = initial(world);
    const rushed = play(world, start, act.service(1207));
    const before = timelineModel(viewOf(world, start), world.params, LINE);
    const after = timelineModel(viewOf(world, rushed), world.params, LINE);
    expect(before.flags.map(({ room, kind, lane }) => ({ room, kind, lane }))).toEqual([{ room: 1202, kind: 'vip', lane: 0 }]);
    expect(after.flags.map(({ room, kind, at, lane }) => ({ room, kind, at, lane }))).toEqual([
      { room: 1202, kind: 'vip', at: 270, lane: 0 },
      { room: 1201, kind: 'rush', at: 10 + world.params.events.rushRequest.minutesAllowed, lane: 1 },
    ]);
    expect(after.lanes).toBe(before.lanes);
    const height = (html: string): string | undefined => /class="tl-track" style="height:(\d+)px"/.exec(html)?.[1];
    expect(height(screenHtml(world, rushed))).toBe(height(screenHtml(world, start)));
  });

  it('休息那一段从到达服务间算起：加送毛巾停下的 2 分钟在前面', () => {
    const world = eventWorld({ 1207: stayover() }, [{ type: 'extraTowels', at: 100 }]);
    const cleaned = play(world, initial(world), act.service(1207));
    const rested = play(world, waitUntil(world, cleaned, 116), act.break());
    // 10:26 从门位 4 出发，就在门位 4 被叫住，停 2 分钟，走 4 分钟：10:32 到服务间，休息到 11:02。
    expect(last(rested).walk).toBe(4);
    expect(timelineModel(viewOf(world, rested), world.params, LINE).breakTaken).toEqual({ from: 122, to: 152 });
    expect(resultsOf(world, rested)).toEqual([
      { kind: 'rested', text: zhUi.preview.rested('11:02') },
      { kind: 'towels', text: E.towels('10:26', [1207, 1208], 2, 1) },
    ]);
  });
});

describe('赶车的那一条', () => {
  const world = eventWorld({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable: false }]);
  const popped = play(world, initial(world), act.call(), act.service(1201));

  /** 主界面里大字和小字的字（去掉标签），时间轴上有没有余量那一段。 */
  function barOf(state: State): { slack: string; odds: string; gap: boolean } {
    const html = screenHtml(world, state);
    const text = (name: string): string => {
      const match = new RegExp(`<p class="${name}[^"]*">([\\s\\S]*?)</p>`).exec(html);
      if (match?.[1] === undefined) throw new Error(`主界面里没有 ${name}`);
      return match[1].replace(/<[^>]+>/g, '');
    };
    return { slack: text('bb-slack'), odds: text('bb-odds'), gap: /class="tl-(?:gap|early)/.test(html) };
  }

  it('弹出要回应的事件时照常写余量和把握；没管失物记了违规以后写不算赶上，时间轴上没有余量那一段；登记了的照常', () => {
    const usual = (state: State) => {
      const bar = busBar(viewOf(world, state), world.params, LINE);
      if (bar === null) throw new Error('班次还没结束');
      const { which, before, number, after } = slackText(bar, zhUi);
      return { slack: `${which === '' ? '' : `${which} `}${before}${number}${after}`, odds: oddsText(bar, zhUi), gap: true };
    };
    const registered = play(world, popped, act.respond('register'));
    for (const state of [popped, registered]) expect(barOf(state)).toEqual(usual(state));
    const ignored = play(world, popped, act.respond('ignore'));
    expect(ignored.violation).toBe(true);
    const { violation } = zhUi.bus.bar;
    expect(barOf(ignored)).toEqual({ slack: violation, odds: zhUi.bus.line('16:00'), gap: false });
    // 以后也一直是这样：做了别的事照旧。
    expect(barOf(play(world, ignored, act.wait(5)))).toEqual({ slack: violation, odds: zhUi.bus.line('16:00'), gap: false });
  });
});

describe('动效', () => {
  it('路上被叫住：圆点在那个门位停一下（停的长短照走路的比例），那一句在停下时出现，指针到门口的时刻含停下的分钟', () => {
    const world = eventWorld({ 1207: stayover({ descriptionId: DESCRIBED }) }, [{ type: 'extraTowels', at: 0 }]);
    const state = play(world, initial(world), act.service(1207));
    const plan = planOf(world, state);
    // 走 4 分钟加停 2 分钟，按每分钟 40 毫秒是 240 毫秒；做 15 分钟是 120 毫秒。
    expect(plan.arrive).toBe(240);
    expect(plan.end).toBe(360);
    expect(plan.walk.map((point) => point.at)).toEqual([0, 40, 120, 160, 200, 240]);
    expect(plan.walk[1]?.point).toEqual(plan.walk[2]?.point);
    expect(plan.lines).toEqual([
      { kind: 'opened', at: 240, mark: false },
      { kind: 'towels', at: 40, mark: false },
    ]);
    expect(plan.clock.arrive).toBe(percentOf(6, 510));
    const dot = tracksOf(plan).find((track) => track.target === '.fp-you');
    expect(dot?.keyframes.map((frame) => frame['offset'])).toEqual([0, 40 / 240, 120 / 240, 160 / 240, 200 / 240, 1]);
  });

  it('休息时被叫住：休息那一段从到门口（含停下的分钟）起画', () => {
    const world = eventWorld({ 1207: stayover() }, [{ type: 'extraTowels', at: 100 }]);
    const rested = play(world, waitUntil(world, play(world, initial(world), act.service(1207)), 116), act.break());
    const plan = planOf(world, rested);
    expect(plan.rest).toBe(true);
    expect(plan.arrive).toBe(240);
    expect(plan.clock.arrive).toBe(percentOf(122, 510));
    const rest = tracksOf(plan).find((track) => track.target === '.tl-break');
    expect(rest).toMatchObject({ delay: 240, duration: plan.end - 240 });
  });

  it('听到淋浴声：圆点走到门口时出现那一句，方块不填', () => {
    const world = eventWorld({ 1203: stayover() }, [{ type: 'showerNoise', room: 1203 }]);
    const plan = planOf(world, play(world, initial(world), act.service(1203)));
    expect(plan.arrive).toBe(120);
    expect(plan.lines).toEqual([{ kind: 'shower', at: 120, mark: false }]);
    expect(plan.filled).toBeNull();
  });

  it('客人回来请你稍后再来：指针滑到他回来的那一分钟，方块不填，那一句在结束时；回来接着做的那一步不重放开门看到', () => {
    const world = eventWorld({ 1203: stayover({ descriptionId: DESCRIBED }) }, [
      { type: 'guestReturns', room: 1203, afterWork: 8, outcome: 'comeBackLater' },
    ]);
    const back = play(world, initial(world), act.service(1203));
    const plan = planOf(world, back);
    expect(plan.filled).toBeNull();
    expect(plan.clock.to).toBe(percentOf(10, 510));
    expect(plan.lines).toEqual([
      { kind: 'opened', at: plan.arrive, mark: false },
      { kind: 'guestBack', at: plan.end, mark: false },
    ]);
    expect(tracksOf(plan).some((track) => track.target.includes('> rect'))).toBe(false);
    const resumed = planOf(world, play(world, waitUntil(world, back, 40), act.service(1203)));
    expect(resumed.lines).toEqual([{ kind: 'resumed', at: resumed.end, mark: false }]);
    expect(tracksOf(resumed).some((track) => track.target.includes('data-result="opened"'))).toBe(false);
    expect(resumed.filled).toBe(1203);
  });

  it('客人回来说请继续：那一句在他回来的那一分钟出现（到门口和做完之间）', () => {
    const world = eventWorld({ 1203: stayover({ descriptionId: DESCRIBED }) }, [
      { type: 'guestReturns', room: 1203, afterWork: 5, outcome: 'continue' },
    ]);
    const plan = planOf(world, play(world, initial(world), act.service(1203)));
    // 到门口 120 毫秒，做 15 分钟折 120 毫秒，第 5 分钟是 160 毫秒。
    expect(plan.lines.find((line) => line.kind === 'guestStays')).toEqual({ kind: 'guestStays', at: 160, mark: false });
  });

  it('报修：方块填到打扫做完的那一刻，状态图标那时出现；指针接着滑报修的分钟，那一句在结束时', () => {
    const world = eventWorld({ 1207: stayover() }, [{ type: 'maintenance', room: 1207 }]);
    const plan = planOf(world, play(world, initial(world), act.service(1207)));
    // 走 4 分钟 160 毫秒；做 15 分钟加报修 2 分钟共 17 分钟，折 120 毫秒；打扫做完在第 15 分钟。
    expect(plan.arrive).toBe(160);
    expect(plan.end).toBe(280);
    expect(plan.done).toBeCloseTo(160 + (15 * 120) / 17, 9);
    const tracks = tracksOf(plan);
    const fill = tracks.find((track) => track.target === '.fp-room[data-room="1207"] > rect');
    expect(fill?.delay).toBe(160);
    expect((fill?.delay ?? 0) + (fill?.duration ?? 0)).toBeCloseTo(plan.done, 9);
    expect(tracks.find((track) => track.target === '.fp-room[data-room="1207"] > .fp-room-icon')?.delay).toBe(plan.done);
    expect(plan.lines.find((line) => line.kind === 'maintenance')).toEqual({ kind: 'maintenance', at: 280, mark: false });
  });

  it('弹出要回应的事件的那一步：事件那一块在放完时淡入；催房那一句在结束时，事件都不强调', () => {
    const world = eventWorld({ 1201: departure(), 1202: departure() }, [
      { type: 'lostProperty', room: 1201, valuable: false },
      { type: 'rushRequest', room: 1202, at: 20 },
    ]);
    const plan = planOf(world, play(world, initial(world), act.call(), act.service(1201)));
    expect(plan.prompt).toBe(true);
    expect(plan.lines).toEqual([
      { kind: 'opened', at: plan.arrive, mark: false },
      { kind: 'rush', at: plan.end, mark: false },
    ]);
    const prompt = tracksOf(plan).filter((track) => track.target === '.ab-prompt');
    expect(prompt).toEqual([
      { target: '.ab-prompt', keyframes: [{ opacity: 0 }, { opacity: 1 }], delay: plan.end, duration: 120, easing: 'ease-out', fill: 'backwards' },
    ]);
    expect(plan.rings).toEqual([]);
  });

  it('回应：不走路；登记 3 分钟指针滑过去，0 分钟的不动；回应完还有下一件，事件那一块在放完时淡入', () => {
    const world = eventWorld({ 1201: departure() }, [
      { type: 'lostProperty', room: 1201, valuable: false },
      { type: 'impostor', at: 0 },
    ]);
    const both = play(world, initial(world), act.call(), act.service(1201));
    const registered = planOf(world, play(world, both, act.respond('register')));
    expect(registered.walk).toEqual([]);
    expect(registered.arrive).toBe(0);
    expect(registered.end).toBe(120);
    expect(registered.prompt).toBe(true);
    expect(registered.lines).toEqual([{ kind: 'registered', at: 120, mark: false }]);
    expect(tracksOf(registered).map((track) => track.target)).toEqual([
      '.tl-now, .tl-now-dot',
      '.bb-now',
      '.ab-result[data-result="registered"]',
      '.ab-prompt',
    ]);
    const ignored = planOf(world, play(world, both, act.respond('ignore')));
    expect(ignored.end).toBe(0);
    expect(tracksOf(ignored).map((track) => track.target)).toEqual(['.ab-result[data-result="ignored"]', '.ab-prompt']);
    const lastOne = planOf(world, play(world, both, act.respond('ignore'), act.respond('refuse')));
    expect(lastOne.prompt).toBe(false);
    expect(lastOne.lines).toEqual([{ kind: 'refusedImpostor', at: lastOne.end, mark: false }]);
  });
});
