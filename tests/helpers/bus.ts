/**
 * 赶车这一块的测试共用的小酒店：12 楼只有写明的几间房（挨着排，每两间一个门位，1201 和 1202 在门位 1），七种事件一件也不会
 * 发生，没有贵宾时限（要的话写在房间上）。手写规则在这里没有别的事可做，直奔剩下的房间，做完走回去还车，所以每个抽出来的场景
 * 几点下班都能手算。tests/odds.test.ts、tests/ui-bus.test.ts、tests/ui-door.test.ts 和 tests/ui-door-render.test.tsx 共用。
 * 最后的 plainText、textsIn 从画出来的 HTML 里读字，tests/ui-bus-bar.test.tsx 也用。
 *
 * 手算用的数（标准档）：走一个门位 1 分钟；退房房整洁 24、普通 30、灾难 48 分钟，续住房 12、15、24；电话 2，还车 5。只剩 1201 一间
 * 退房房时，t 从服务间出发，整洁的 t + 31 还完车，普通的 t + 37，灾难的 t + 55；住一晚的三种各占四成、五成、一成，聚会或带小孩
 * 的半成、三成半、六成（PARAMS 的 departureClues）。
 */

import { initial, type Minute, type Params, type RoomId, type State, type World } from '../../src/engine';
import { act, play, waitUntil } from './drive';
import { controlledWorld, HAND_PARAMS, hotel, type RoomSetup } from './world';

const { events } = HAND_PARAMS.standard;

/** 七种事件一件也不会发生的参数。 */
export const NO_EVENTS: Params['events'] = {
  showerNoise: { ...events.showerNoise, chancePerStayover: 0 },
  guestReturns: { ...events.guestReturns, chancePerStayover: 0 },
  rushRequest: { ...events.rushRequest, chancePerShift: 0 },
  extraTowels: { ...events.extraTowels, chancePerShift: 0 },
  maintenance: { ...events.maintenance, chancePerRoom: 0 },
  lostProperty: { ...events.lostProperty, chancePerDeparture: 0 },
  impostor: { ...events.impostor, chancePerShift: 0 },
};

/** 每间续住房里都有淋浴声的参数：续住房的门第一次怎么也开不了。 */
export const ALWAYS_SHOWER: Params['events'] = { ...NO_EVENTS, showerNoise: { ...events.showerNoise, chancePerStayover: 1 } };

/** 只有 rooms 这几间房、没有意外的小酒店，照标准档，要改的写在 extra 里。 */
export function quietWorld(rooms: Record<RoomId, RoomSetup>, extra: Partial<Params> = {}): World {
  return controlledWorld(rooms, { params: hotel(Object.keys(rooms).map(Number), { events: NO_EVENTS, ...extra }) });
}

/** 休息过、问过退房（标准档 150 休息完，HAND_PARAMS 的电话 2 分钟），在服务间等到 minute。 */
export function readyAt(world: World, minute: Minute): State {
  const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break(), act.call());
  return waitUntil(world, rested, minute);
}

/** html 里的字，去掉标签。 */
export function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/**
 * html 里每个带 name 这个类名的元素里面的字（去掉标签），按出现的顺序。html 由 react-dom/server 画出来，标签都成对
 * （tests/helpers/markup.ts 的说明），没有 input、br 这些空元素。
 */
export function textsIn(html: string, name: string): string[] {
  const texts: string[] = [];
  /** 现在还没结束的元素，从外到里：带这个类名的记它是 texts 里的第几个，别的为 null。 */
  const open: (number | null)[] = [];
  for (const [token] of html.matchAll(/<[^>]*>|[^<]+/g)) {
    if (token.startsWith('</')) {
      open.pop();
    } else if (token.startsWith('<')) {
      const classes = /\bclass="([^"]*)"/.exec(token)?.[1] ?? '';
      open.push(classes.split(' ').includes(name) ? texts.push('') - 1 : null);
    } else {
      for (const index of open) if (index !== null) texts[index] = `${texts[index] ?? ''}${token}`;
    }
  }
  return texts;
}
