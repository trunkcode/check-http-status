'use strict';

// Links and texts are cut to a few hundred characters, so a small part of a huge element is enough.
const MAX_TEXT_NODES = 1000;

let parser;

// parse5 is an ES module; import() also loads it on Node.js versions without require(esm).
async function loadParser() {
  parser = parser || await import('parse5');
}

// A <template> keeps its children in `content`.
const childrenOf = (node) => (node.content || node).childNodes || [];

// Depth-first in document order. Not recursive: pages can be nested thousands of levels deep.
function* walk(root) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    yield node;

    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push(children[i]);
    }
  }
}

function attr(element, name) {
  const found = element.attrs.find((item) => item.name === name);
  return found && found.value;
}

// The element's text and the first image `alt` in it.
function content(element) {
  const parts = [];
  let alt;
  let count = 0;

  const stack = [element];
  while (stack.length && count++ < MAX_TEXT_NODES) {
    const node = stack.pop();
    if (node.nodeName === '#text') {
      parts.push(node.value);
      continue;
    } else if (alt === undefined && node.nodeName === 'img') {
      alt = attr(node, 'alt');
    }

    const children = childrenOf(node);
    for (let i = Math.min(children.length, MAX_TEXT_NODES) - 1; i >= 0; i--) {
      stack.push(children[i]);
    }
  }

  return { alt, 'text': parts.join('').replace(/\s+/g, ' ').trim() };
}

/**
 * Finds elements in document order. `groups` maps a name to tag names, e.g.
 * `{ links: ['a', 'area'] }`. Call `loadParser()` first.
 */
function parseHtml(html, groups) {
  const found = {};
  const groupOf = new Map();
  for (const [group, tagNames] of Object.entries(groups)) {
    found[group] = [];
    tagNames.forEach((tagName) => groupOf.set(tagName, group));
  }

  for (const node of walk(parser.parse(html))) {
    if (groupOf.has(node.tagName)) {
      found[groupOf.get(node.tagName)].push(node);
    }
  }

  return found;
}

module.exports = {
  attr,
  content,
  loadParser,
  parseHtml
};
