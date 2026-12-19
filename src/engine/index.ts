// 引擎的对外入口。界面、策略、模拟器和回放都从这里导入，不要直接引用内部文件。
// rules、observe 和 score 已实现（按 View 判定的 legalActionsForView 和 illegalReasonForView 在 rules 里，非法动作原因的
// 类型 IllegalReason 在 types 里）。事件的规则在 rules 里；generate 现在还不掷事件，掷事件的 generateEvents 单独导出，
// 界面能显示、能回应事件以后才由 generate 调用（docs/TASKS.md 阶段 2）。按 View 还原 State 的 stateOfView 在 observe 里。
// drive 是共用驱动函数 runShift：让一个幽灵做完一班，模拟器、界面里的幽灵和全知内部新手的走法都用它。
// recall 从 View 的日志推出界面要替玩家记着的关键事实（最近一次打电话的时刻、请勿打扰房最近一次确认仍挂牌的时刻）。

export * from './types';
export * from './params';
export * from './clock';
export * from './layout';
export * from './rng';
export * from './generate';
export * from './rules';
export * from './observe';
export * from './score';
export * from './drive';
export * from './recall';
