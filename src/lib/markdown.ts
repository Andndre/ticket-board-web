export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; tokens: InlineToken[] }
  | { type: 'em'; tokens: InlineToken[] }
  | { type: 'del'; tokens: InlineToken[] }
  | { type: 'link'; label: string; href: string };

export interface ListItem {
  checked: boolean | null;
  indent: number;
  tokens: InlineToken[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: number; tokens: InlineToken[] }
  | { type: 'paragraph'; tokens: InlineToken[] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'blockquote'; lines: InlineToken[][] }
  | { type: 'hr' }
  | { type: 'list'; ordered: boolean; items: ListItem[] }
  | { type: 'table'; headers: InlineToken[][]; rows: InlineToken[][][] };

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../')
  );
}

const INLINE_RE_SOURCE =
  '(`[^`\\n]+`)|(\\[([^\\]]+)\\]\\(([^)\\s]+)\\))|(\\*\\*([^*\\n]+?)\\*\\*)|(~~([^~\\n]+?)~~)|(\\*([^*\\n]+?)\\*)|((?<![A-Za-z0-9_])_([^_\\n]+?)_(?![A-Za-z0-9_]))';

export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const inlineRe = new RegExp(INLINE_RE_SOURCE, 'g');
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = inlineRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }

    if (match[1]) {
      // `inline code`
      tokens.push({ type: 'code', text: match[1].slice(1, -1) });
    } else if (match[2]) {
      // [label](href)
      const label = match[3];
      const href = match[4];
      if (isSafeHref(href)) {
        tokens.push({ type: 'link', label, href });
      } else {
        tokens.push({ type: 'text', text: match[0] });
      }
    } else if (match[5]) {
      // **strong**
      tokens.push({ type: 'strong', tokens: parseInline(match[6]) });
    } else if (match[7]) {
      // ~~del~~
      tokens.push({ type: 'del', tokens: parseInline(match[8]) });
    } else if (match[9]) {
      // *em*
      tokens.push({ type: 'em', tokens: parseInline(match[10]) });
    } else if (match[11]) {
      // _em_
      tokens.push({ type: 'em', tokens: parseInline(match[12]) });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return tokens;
}

const TASK_ITEM_RE = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
const BULLET_ITEM_RE = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED_ITEM_RE = /^(\s*)\d+\.\s+(.*)$/;
const HEADING_LINE_RE = /^(#{1,6})\s+(.*)$/;
const HR_LINE_RE = /^\s*(?:---+|===+|\*\*\*+|___+)\s*$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

export function parseMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^\s*```(.*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].trim().split(/\s+/)[0] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (HR_LINE_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(HEADING_LINE_RE);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        tokens: parseInline(headingMatch[2].trim()),
      });
      i++;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: InlineToken[][] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(parseInline(lines[i].replace(/^\s*>\s?/, '')));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Markdown table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      TABLE_SEP_RE.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line).map((cell) => parseInline(cell));
      i += 2; // skip header + separator
      const rows: InlineToken[][][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]).map((cell) => parseInline(cell)));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered / Checklist list
    if (TASK_ITEM_RE.test(line) || BULLET_ITEM_RE.test(line)) {
      const items: ListItem[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const taskMatch = cur.match(TASK_ITEM_RE);
        if (taskMatch) {
          items.push({
            checked: taskMatch[2].toLowerCase() === 'x',
            indent: Math.floor(taskMatch[1].length / 2),
            tokens: parseInline(taskMatch[3]),
          });
          i++;
          continue;
        }
        const bulletMatch = cur.match(BULLET_ITEM_RE);
        if (bulletMatch) {
          items.push({
            checked: null,
            indent: Math.floor(bulletMatch[1].length / 2),
            tokens: parseInline(bulletMatch[2]),
          });
          i++;
          continue;
        }
        break;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list
    if (ORDERED_ITEM_RE.test(line)) {
      const items: ListItem[] = [];
      while (i < lines.length) {
        const ordMatch = lines[i].match(ORDERED_ITEM_RE);
        if (!ordMatch) break;
        items.push({
          checked: null,
          indent: Math.floor(ordMatch[1].length / 2),
          tokens: parseInline(ordMatch[2]),
        });
        i++;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph (collect contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^\s*```/.test(lines[i]) &&
      !HEADING_LINE_RE.test(lines[i]) &&
      !HR_LINE_RE.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !TASK_ITEM_RE.test(lines[i]) &&
      !BULLET_ITEM_RE.test(lines[i]) &&
      !ORDERED_ITEM_RE.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length === 0) {
      // Safety guard: guarantee forward progress even on unexpected line syntax
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({
      type: 'paragraph',
      tokens: parseInline(paraLines.join(' ')),
    });
  }

  return blocks;
}
