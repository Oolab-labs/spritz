'use strict';

// Linear-time lookups in XML that arrived from an unauthenticated device on the LAN.
//
// These replace two regexes in dlna.js that went QUADRATIC on crafted input:
//   tag:    /<name[^>]*>([\s\S]*?)<\/name>/i
//   blocks: /<name>[\s\S]*?<\/name>/gi
// With an opening tag repeated and no closing tag, the engine restarted its lazy scan to the end of
// the string from every opening tag. One friendlyName lookup on a 1 MB description took ~14 s, in
// the main process (2026-12 security review, M2). Each lookup here is a fixed number of literal
// searches, every one moving forward, so the cost is linear in the input.
//
// Same answers as those regexes, including their quirks — `<friendlyNameX>` matches tag
// 'friendlyName' because of `[^>]*` — pinned by test/dlna-linear-parse.test.js against the regexes
// themselves on generated documents. This is not an XML parser and does not try to be one.

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// First match of a literal, case-insensitively, at or after `from`. A pattern with no quantifiers
// is a plain forward search.
function find(xml, literal, from) {
  const re = new RegExp(esc(literal), 'gi');
  re.lastIndex = from;
  const m = re.exec(xml);
  return m ? { at: m.index, end: m.index + m[0].length } : null;
}

// Text of the first <name ...>…</name>, trimmed; null if there is none.
//
// Why only the FIRST opening tag needs trying: if no closing tag follows it, none follows any later
// one either, and if its '>' is missing, every later one lacks it too. That is exactly what the
// regex spent quadratic time discovering.
function tag(xml, name) {
  const s = String(xml);
  const open = find(s, '<' + name, 0);
  if (!open) return null;
  const gt = s.indexOf('>', open.end);
  if (gt === -1) return null;
  const close = find(s, '</' + name + '>', gt + 1);
  return close ? s.slice(gt + 1, close.at).trim() : null;
}

// Every <name>…</name> block (exact opening tag, no attributes), whole, in order.
function blocks(xml, name) {
  const s = String(xml), out = [];
  let from = 0;
  for (;;) {
    const open = find(s, '<' + name + '>', from);
    if (!open) break;
    const close = find(s, '</' + name + '>', open.end);
    if (!close) break; // no later opening tag can be closed either
    out.push(s.slice(open.at, close.end));
    from = close.end;
  }
  return out;
}

module.exports = { tag, blocks };
