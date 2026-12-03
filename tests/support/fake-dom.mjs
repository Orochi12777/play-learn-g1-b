export class FakeText {
  constructor(text, ownerDocument) {
    this.nodeType = 3;
    this.nodeName = '#text';
    this.tagName = '#text';
    this.ownerDocument = ownerDocument || null;
    this.parentNode = null;
    this.data = text === null || text === undefined ? '' : String(text);
  }

  get textContent() {
    return this.data;
  }

  set textContent(value) {
    this.data = value === null || value === undefined ? '' : String(value);
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }
}

function splitSelector(selector) {
  return String(selector)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function matchesSimple(node, selector) {
  if (!node || node.nodeType !== 1) {
    return false;
  }
  if (selector === '*') {
    return true;
  }
  const attribute = selector.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
  if (attribute) {
    const name = attribute[1];
    if (!node.hasAttribute(name)) {
      return false;
    }
    return attribute[2] === undefined || node.getAttribute(name) === attribute[2];
  }
  if (selector.startsWith('#')) {
    return node.id === selector.slice(1);
  }
  if (selector.startsWith('.')) {
    return node.classList.contains(selector.slice(1));
  }
  return node.tagName === selector.toUpperCase();
}

export function matches(node, selector) {
  return splitSelector(selector).some((part) => matchesSimple(node, part));
}

export class FakeElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this.nodeName = this.tagName;
    this.ownerDocument = ownerDocument || null;
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = Object.create(null);
    this.style = Object.create(null);
    this.hidden = false;
    this.disabled = false;
    this.id = '';
    this.className = '';
    this.type = '';
    this.src = '';
    this.alt = '';
    this.draggable = false;
    this._text = '';
    this._src = '';
    Object.defineProperty(this, 'src', {
      enumerable: true,
      configurable: true,
      get() {
        return this._src;
      },
      set(value) {
        this._src = value === null || value === undefined ? '' : String(value);
        this.attributes.set('src', this._src);
      },
    });
    const element = this;
    this.classList = {
      add(...names) {
        const values = new Set(element.className.split(/\s+/).filter(Boolean));
        for (const name of names) {
          values.add(name);
        }
        element.className = [...values].join(' ');
      },
      remove(...names) {
        const values = new Set(element.className.split(/\s+/).filter(Boolean));
        for (const name of names) {
          values.delete(name);
        }
        element.className = [...values].join(' ');
      },
      toggle(name, force) {
        const has = element.classList.contains(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next) {
          element.classList.add(name);
        } else {
          element.classList.remove(name);
        }
        return next;
      },
      contains(name) {
        return element.className.split(/\s+/).filter(Boolean).includes(name);
      },
    };
  }

  get children() {
    return this.childNodes.filter((child) => child.nodeType === 1);
  }

  get textContent() {
    if (this.childNodes.length > 0) {
      return this.childNodes.map((child) => child.textContent).join('');
    }
    return this._text;
  }

  set textContent(value) {
    for (const child of this.childNodes) {
      child.parentNode = null;
    }
    this.childNodes = [];
    this._text = value === null || value === undefined ? '' : String(value);
  }

  append(...values) {
    for (let value of values) {
      if (value === null || value === undefined) {
        continue;
      }
      if (typeof value === 'string' || typeof value === 'number') {
        value = new FakeText(value, this.ownerDocument);
      }
      if (value.parentNode) {
        value.parentNode.removeChild(value);
      }
      value.parentNode = this;
      this.childNodes.push(value);
    }
    return this;
  }

  prepend(...values) {
    for (let value of values.reverse()) {
      if (typeof value === 'string' || typeof value === 'number') {
        value = new FakeText(value, this.ownerDocument);
      }
      if (value.parentNode) {
        value.parentNode.removeChild(value);
      }
      value.parentNode = this;
      this.childNodes.unshift(value);
    }
    return this;
  }

  replaceChildren(...values) {
    for (const child of this.childNodes) {
      child.parentNode = null;
    }
    this.childNodes = [];
    this._text = '';
    this.append(...values);
    return this;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index === -1) {
      return null;
    }
    this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  setAttribute(name, value) {
    const text = String(value);
    this.attributes.set(String(name), text);
    if (name === 'id') {
      this.id = text;
    } else if (name === 'class') {
      this.className = text;
    } else if (name === 'src') {
      this._src = text;
    }
  }

  getAttribute(name) {
    return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(String(name));
  }

  removeAttribute(name) {
    this.attributes.delete(String(name));
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) || [];
    const index = list.indexOf(handler);
    if (index !== -1) {
      list.splice(index, 1);
    }
  }

  dispatchEvent(event) {
    const value = event || {};
    if (!value.type) {
      throw new Error('event type is required');
    }
    if (!value.target) {
      value.target = this;
    }
    let node = this;
    while (node) {
      value.currentTarget = node;
      for (const handler of [...(node.listeners.get(value.type) || [])]) {
        handler.call(node, value);
      }
      if (!value.bubbles || value.cancelBubble) {
        break;
      }
      node = node.parentNode;
    }
    return !value.defaultPrevented;
  }

  click() {
    if (this.disabled) {
      return;
    }
    this.dispatchEvent({ type: 'click', bubbles: true });
  }

  focus() {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) {
          continue;
        }
        if (matches(child, selector)) {
          found.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return found;
  }
}

export class FakeDocument {
  constructor() {
    this.readyState = 'complete';
    this.activeElement = null;
    this.created = [];
    this.documentElement = new FakeElement('html', this);
    this.body = new FakeElement('body', this);
    this.documentElement.append(this.body);
    this.listeners = new Map();
  }

  createElement(tagName) {
    const element = new FakeElement(tagName, this);
    this.created.push(element);
    return element;
  }

  createElementNS(namespaceURI, tagName) {
    const element = new FakeElement(tagName, this);
    element.namespaceURI = namespaceURI;
    this.created.push(element);
    return element;
  }

  createTextNode(text) {
    const node = new FakeText(text, this);
    this.created.push(node);
    return node;
  }

  getElementById(id) {
    return (
      this.created.find((node) => node.nodeType === 1 && node.id === id) || null
    );
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) || [];
    const index = list.indexOf(handler);
    if (index !== -1) {
      list.splice(index, 1);
    }
  }
}

export function createFakeDom() {
  const document = new FakeDocument();
  const container = document.createElement('div');
  document.body.append(container);
  return { document, container };
}
