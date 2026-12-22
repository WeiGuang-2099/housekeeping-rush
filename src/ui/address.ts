/**
 * 网址的浏览器这一侧（docs/DESIGN.md 技术架构的"网址"）：读地址栏、改正网址、新增和改写历史记录、监听前进后退、
 * 复制链接、生成随机种子。规则都在 link.ts 的纯函数里，这里只是接到浏览器上的胶水。
 *
 * 1. 浏览器对象由参数传进来（BrowserHost，默认是 window）。默认值在调用时才求，所以在 Node 里导入这个文件不出错；
 *    测试传一个假的，不改全局变量。src/ui 和 App.tsx 里碰浏览器全局对象的只有这几个胶水文件（tests/ui-boundary.test.ts
 *    的第 7 条），这里是网址和剪贴板的那一个。这些函数默认读 window，拿得到这一班的种子，所以只有入口（App.tsx、
 *    main.tsx）能导入这个文件（同一个测试的第 8 条），主界面和部件拿不到。
 * 2. 历史记录：改正网址用 replaceState，不新增记录（否则后退会回到没带种子的网址，又随机出另一班），history.state 原样传回去；
 *    网址已经规范时不改写。换到另一班（结算页的再来一班、回首页）用 pushState 新增一条；首页换难度用 replaceState 改写
 *    这一条（replaceLink），后退不会一档一档退回去。打开页面时另外记下网址本来带没带有效的种子（openLanding）：没带的话
 *    首页可以选难度，带了就只开这一班（shift.ts 开头第 2 条）。前进、后退时 popstate 触发，重新读地址栏
 *    （要改正就 replaceState），交给 App 派发 reducer 的 open：同一班（只差 # 后面）原样不动，另一班从 08:30 开始。
 *    进度不在网址里，刷新、后退到上一班都从 08:30 重来。
 * 3. 这些函数只在三处调用：main.tsx 启动时（在渲染之前读一次网址）、effect 里（订阅 popstate）、事件处理函数里
 *    （复制链接、再来一班、回首页、首页换难度）。渲染时不调用：严格模式会把渲染和 useReducer 的初始化函数调两次，在那里生成随机种子，
 *    网址和世界就对不上了。
 * 4. 复制链接：复制的是按正在玩的这一班生成的链接（shareHref），不是地址栏原样。在函数体里同步调用 writeText，
 *    前面不 await 任何东西：Safari 只认用户手势里同步发起的剪贴板写入。不安全的 http（例如用局域网 IP 打开）和一些
 *    内置浏览器里没有剪贴板接口，失败时给 false，界面提示从地址栏复制。复制挑战（结算页）也一样，只是写进去的是
 *    App 用这个链接拼成的一段话。
 */

import { hasSeed, linkHref, randomSeed, resolveLink, SEED_LENGTH, shareHref, type ShiftLink } from './link';

/** 用到的那一小部分 window。 */
export interface BrowserHost {
  readonly location: { readonly href: string };
  readonly history: {
    readonly state: unknown;
    pushState(data: unknown, unused: string, url: string): void;
    replaceState(data: unknown, unused: string, url: string): void;
  };
  /** 不安全的 http（例如用局域网 IP 打开）和一些内置浏览器里没有 clipboard。 */
  readonly navigator: { readonly clipboard?: { writeText(text: string): Promise<void> } };
  addEventListener(type: 'popstate', listener: () => void): void;
  removeEventListener(type: 'popstate', listener: () => void): void;
}

/** 新的随机种子：crypto.getRandomValues 取 SEED_LENGTH 个 32 位整数（不安全的 http 里也能用），用 randomSeed 写成字符。 */
export function newSeed(): string {
  return randomSeed(crypto.getRandomValues(new Uint32Array(SEED_LENGTH)));
}

/** 读地址栏得到这一班；不是规范写法就 replaceState 改正，history.state 原样传回去。启动和前进后退时用。 */
export function openAddress(host: BrowserHost = window, makeSeed: () => string = newSeed): ShiftLink {
  const link = resolveLink(new URL(host.location.href).search, makeSeed);
  const href = linkHref(host.location.href, link);
  if (href !== host.location.href) host.history.replaceState(host.history.state, '', href);
  return link;
}

/** 打开页面时得到的：这一班，和首页能不能选难度（网址本来没带有效的种子）。 */
export interface Landing {
  readonly link: ShiftLink;
  readonly picking: boolean;
}

/** 打开页面时读地址栏（main.tsx 在渲染之前调用一次）：先看网址本来带没带有效的种子，再同 openAddress 得到这一班。 */
export function openLanding(host: BrowserHost = window, makeSeed: () => string = newSeed): Landing {
  const picking = !hasSeed(new URL(host.location.href).search);
  return { link: openAddress(host, makeSeed), picking };
}

/** 首页换了难度：replaceState 改写这一条记录（不新增），history.state 原样传回去，网址是 linkHref(host.location.href, link)。 */
export function replaceLink(link: ShiftLink, host: BrowserHost = window): void {
  host.history.replaceState(host.history.state, '', linkHref(host.location.href, link));
}

/** 换到另一班（结算页的再来一班、回首页）：pushState 新增一条记录，state 为 null，网址是 linkHref(host.location.href, link)。 */
export function pushLink(link: ShiftLink, host: BrowserHost = window): void {
  host.history.pushState(null, '', linkHref(host.location.href, link));
}

/** 监听 popstate：每次调用 openAddress，把得到的这一班交给 onLink；返回取消监听的函数。 */
export function watchAddress(
  onLink: (link: ShiftLink) => void,
  host: BrowserHost = window,
  makeSeed: () => string = newSeed,
): () => void {
  const listener = (): void => onLink(openAddress(host, makeSeed));
  host.addEventListener('popstate', listener);
  return () => host.removeEventListener('popstate', listener);
}

/**
 * 把 shareHref(host.location.href, link) 写进剪贴板：成功为 true；没有 clipboard、被拒绝、同步抛错都是 false，
 * 自己不抛错，promise 也不会失败。writeText 在函数体里同步调用（见文件开头第 4 条）。
 */
export function copyLink(link: ShiftLink, host: BrowserHost = window): Promise<boolean> {
  return copyComposed(link, (href) => href, host);
}

/**
 * 复制挑战（docs/DESIGN.md 技术架构的"本机成绩"）：compose 拿这一班的分享链接（shareHref，同 copyLink）拼成一段话，
 * 写进剪贴板。结果同 copyLink；compose 抛错也是 false。compose 和 writeText 都在函数体里同步调用。
 */
export function copyChallenge(
  link: ShiftLink,
  compose: (href: string) => string,
  host: BrowserHost = window,
): Promise<boolean> {
  return copyComposed(link, compose, host);
}

/** copyLink 和 copyChallenge 共用：把 compose(分享链接) 写进剪贴板，规则见 copyLink。 */
function copyComposed(link: ShiftLink, compose: (href: string) => string, host: BrowserHost): Promise<boolean> {
  try {
    const clipboard = host.navigator.clipboard;
    if (clipboard === undefined) return Promise.resolve(false);
    return clipboard.writeText(compose(shareHref(host.location.href, link))).then(
      () => true,
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}
