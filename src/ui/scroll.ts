/**
 * 滚动页面。
 *
 * 回到页面顶上（scrollToTop）：App 在切屏（主界面和结算页之间）和开新的一班（再玩这一局、再来一班、前进后退到另一班）以后调用，
 * 新的一屏从页头看起。手机上收工还车时页面多半滚在下面（任务单在平面图下面），不滚回去就会落在结算页的中间。
 *
 * 往下滚几个像素（scrollDown）：结算页上一拖回放的进度条，轨迹图就换成那一分钟的图，手机上矮一截；跟着滚这么多，进度条还在
 * 手指下面。
 *
 * 浏览器对象由参数传进来（ScrollHost，默认是 window）。默认值在调用时才求，所以在 Node 里导入这个文件不出错；测试传一个假的。
 * src/ui 和 App.tsx 里碰浏览器全局对象的只有几个胶水文件（tests/ui-boundary.test.ts 的第 7 条），这里是滚动的那一个。
 * 只在 effect 里调用，渲染时不调用。
 */

/** 用到的那一小部分 window。 */
export interface ScrollHost {
  scrollTo(x: number, y: number): void;
}

/** 滚到页面的左上角。 */
export function scrollToTop(host: ScrollHost = window): void {
  host.scrollTo(0, 0);
}

/** scrollDown 用到的那一小部分 window。 */
export interface ScrollByHost {
  scrollBy(x: number, y: number): void;
}

/** 往下滚 y 像素，负数往上；0 就不动。 */
export function scrollDown(y: number, host: ScrollByHost = window): void {
  if (y !== 0) host.scrollBy(0, y);
}
