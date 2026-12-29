// Shows the light Markdown that AI models write (bold, italics, code, headings, bullets) without ever parsing HTML.
export function rich(el, text) {
  const out = [],
    tidy = text.replace(/^(\s*)[-*+]\s+/gm, '$1• ').replace(
      /^#{1,6}\s+(.+?)\s*#*$/gm,
      (_, h) => `**${h.replaceAll('**', '')}**`
    );
  let at = 0;
  for (
    const m of tidy.matchAll(/\*\*(\S(?:.*?\S)?)\*\*|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])|`([^`\n]+)`/g)
  ) {
    out.push(tidy.slice(at, m.index));
    const n = document.createElement(m[1] ? 'strong' : m[2] ? 'em' : 'code');
    n.textContent = m[1] || m[2] || m[3];
    out.push(n);
    at = m.index + m[0].length;
  }
  el.replaceChildren(...out, tidy.slice(at));
  return el;
}
