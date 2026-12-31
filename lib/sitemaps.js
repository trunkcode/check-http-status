'use strict';

const { bodyToText } = require('./request');

const MAX_SITEMAPS = 500;

// Supports <urlset>, <sitemapindex> and gzipped sitemaps.
async function fetchSitemaps(sitemapUrls, request, onError = () => {}) {
  const queue = [...sitemapUrls];
  const seenSitemaps = new Set();
  const pages = new Map();

  while (queue.length && seenSitemaps.size < MAX_SITEMAPS) {
    const batch = queue.splice(0, 5).filter((url) => !seenSitemaps.has(url));
    batch.forEach((url) => seenSitemaps.add(url));

    await Promise.all(batch.map(async (sitemapUrl) => {
      try {
        const { locs, isIndex } = await fetchSitemap(sitemapUrl, request);
        for (const loc of locs) {
          if (isIndex) {
            queue.push(loc);
          } else if (!pages.has(loc)) {
            pages.set(loc, sitemapUrl);
          }
        }
      } catch (error) {
        onError(sitemapUrl, error.message);
      }
    }));
  }

  return [...pages].map(([url, sitemap]) => ({
    'sitemap': sitemap,
    'url': url
  }));
}

const XML_ENTITIES = { 'amp': '&', 'apos': '\'', 'gt': '>', 'lt': '<', 'quot': '"' };

function decodeXml(value) {
  return value.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|apos|gt|lt|quot));/gi, (match, decimal, hex, name) => {
    if (name) {
      return XML_ENTITIES[name.toLowerCase()];
    }

    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

// Reads the <loc> of every <url> or <sitemap>. One pass, so a broken file can't slow it down.
function parseSitemap(xml) {
  const entries = [];
  let isIndex = false;
  let inEntry = false;
  let loc = null;
  let position = 0;

  while (position < xml.length) {
    const open = xml.indexOf('<', position);
    if (loc !== null) {
      loc += decodeXml(xml.slice(position, open === -1 ? xml.length : open));
    }
    if (open === -1) {
      break;
    }

    const special = [['<!--', '-->'], ['<![CDATA[', ']]>']].find(([start]) => xml.startsWith(start, open));
    const [start, end] = special || ['<', '>'];
    const close = xml.indexOf(end, open + start.length);
    if (close === -1) {
      break;
    }

    const inside = xml.slice(open + start.length, close);
    position = close + end.length;
    if (special) {
      loc = loc !== null && start === '<![CDATA[' ? loc + inside : loc;
      continue;
    }

    const name = inside.split(/[\s/]/, 1)[0] || inside.slice(0, 20).trim();
    if (name === 'sitemapindex') {
      isIndex = true;
    } else if (name === 'url' || name === 'sitemap') {
      inEntry = true;
    } else if (inside === '/url' || inside === '/sitemap') {
      inEntry = false;
    } else if (name === 'loc' && inEntry && !inside.endsWith('/')) {
      loc = '';
    } else if (/^\/loc\s*$/.test(name) && loc !== null) {
      entries.push(loc.trim());
      loc = null;
    }
  }

  return { 'entries': entries.filter(Boolean), isIndex };
}

async function fetchSitemap(sitemapUrl, request) {
  let url = sitemapUrl;
  let response;

  for (let hops = 0; hops <= 10; hops++) {
    response = await request(url, {
      'readBody': true
    });

    if (response.status >= 300 && response.status < 400 && response.location) {
      url = new URL(response.location, url).href;
      continue;
    }

    break;
  }

  if (response.status !== 200) {
    throw new Error(`HTTP ${response.status}`);
  }

  const xml = bodyToText(response.body);
  if (!/<(urlset|sitemapindex)[\s>]/i.test(xml)) {
    throw new Error('Not a sitemap XML file');
  }

  const { isIndex, entries } = parseSitemap(xml);
  const locs = entries
    .map((loc) => {
      try {
        return new URL(loc, url).href;
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  return {
    'isIndex': isIndex,
    'locs': locs
  };
}

module.exports = fetchSitemaps;
module.exports.parseSitemap = parseSitemap;
