import { GlobalWindow } from "happy-dom";

const win = new GlobalWindow();

// In Happy-DOM, nodeName getters are defined on specific leaf prototypes (Element, Text, Comment),
// while Node.prototype has a dummy getter returning "". DOMPurify caches Node.prototype.nodeName,
// so we delegate to the prototype chain's specific getter or tagName.
Object.defineProperty(win.Node.prototype, "nodeName", {
  get(this: object) {
    let proto = Object.getPrototypeOf(this);
    while (proto && proto !== win.Node.prototype) {
      const desc = Object.getOwnPropertyDescriptor(proto, "nodeName");
      if (desc?.get) {
        return desc.get.call(this);
      }
      proto = Object.getPrototypeOf(proto);
    }
    return (this as { tagName?: string }).tagName || "";
  },
  configurable: true,
});

Object.assign(globalThis, {
  window: win,
  document: win.document,
  Element: win.Element,
  HTMLTemplateElement: win.HTMLTemplateElement,
  Node: win.Node,
  NodeFilter: win.NodeFilter,
  DOMParser: win.DOMParser,
  HTMLBodyElement: win.HTMLBodyElement,
});
