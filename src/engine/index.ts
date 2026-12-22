// 引擎的对外入口。界面、策略、模拟器和回放都从这里导入，不要直接引用内部文件。
// rules、observe 和 score 已实现（按 View 判定的 legalActionsForView 和 illegalReasonForView 在 rules 里，非法动作原因的
// 类型 IllegalReason 在 types 里）。事件的规则在 rules 里；generate 调用 generateEvents 把事件掷进世界，
// generateEvents 也单独导出（测试给受控的房间掷事件）。按 View 还原 State 的 stateOfView 在 observe 里。
// drive 是共用驱动函数 runShift：让一个幽灵做完一班，模拟器、界面里的幽灵和全知内部新手的走法都用它。
// recall 从 View 的日志推出界面要替玩家记着的关键事实（最近一次打电话的时刻、请勿打扰房最近一次确认仍挂牌的时刻）。
// draws 是隐藏信息一项一项的抽法，分布都是公开的：generate 按种子掷世界用它，老手从 View 抽"可能的世界"也用它。

export * from './types';
export * from './params';
export * from './clock';
export * from './layout';
export * from './rng';
export * from './draws';
export * from './generate';
export * from './rules';
export * from './observe';
export * from './score';
export * from './drive';
export * from './recall';
