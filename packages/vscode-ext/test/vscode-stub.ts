export class EventEmitter<T = void> {
  private listeners: ((e: T) => void)[] = [];
  readonly event = (listener: (e: T) => void) => { this.listeners.push(listener); return { dispose: () => {} }; };
  fire(e: T) { for (const l of this.listeners) l(e); }
  dispose() {}
}
export class TreeItem {
  label?: string; description?: string | boolean; tooltip?: string | undefined; contextValue?: string; iconPath?: unknown; command?: unknown;
  constructor(label: string, public collapsibleState?: number) { this.label = label; }
}
export class ThemeIcon { constructor(public id: string) {} }
export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
export const ViewColumn = { One: 1 };
export const window = {
  createTreeView: (id: string, opts: unknown) => ({ id, opts, dispose: () => {} }),
  createWebviewPanel: (...args: unknown[]) => ({
    webview: { html: "", onDidReceiveMessage: (_cb: (m: unknown) => void) => ({ dispose: () => {} }) },
    onDidDispose: (_cb: () => void) => ({ dispose: () => {} }),
    reveal: () => {},
    dispose: () => {},
  }),
  showInformationMessage: (_msg: string) => Promise.resolve(undefined),
};
export const commands = {
  registerCommand: (_id: string, _cb: (...a: unknown[]) => void) => ({ dispose: () => {} }),
};
