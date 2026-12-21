import type { ReactNode } from 'react';

function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const INLINE_TOKEN_REGEX =
  /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s<>)\]]+)/g;

export function parseInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;
  INLINE_TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = INLINE_TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-slate-900 dark:text-zinc-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[11px] text-slate-800 dark:bg-zinc-700/80 dark:text-zinc-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const splitIdx = token.indexOf('](');
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all font-medium text-blue-600 underline decoration-blue-600/30 underline-offset-2 hover:text-blue-700 dark:text-blue-400 dark:decoration-blue-400/30 dark:hover:text-blue-300"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(label);
      }
    } else if (isSafeHttpUrl(token)) {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all font-medium text-blue-600 underline decoration-blue-600/30 underline-offset-2 hover:text-blue-700 dark:text-blue-400 dark:decoration-blue-400/30 dark:hover:text-blue-300"
        >
          {token}
        </a>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

export type MarkdownBlock =
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string };

export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ kind: 'list', items: listItems });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length <= 2 ? 2 : 3;
      blocks.push({ kind: 'heading', level, text: headingMatch[2].trim() });
      continue;
    }

    const listMatch = line.match(/^[-*•]\s+(.+)$/);
    if (listMatch) {
      listItems.push(listMatch[1].trim());
      continue;
    }

    flushList();
    blocks.push({ kind: 'paragraph', text: line });
  }

  flushList();
  return blocks;
}

export function MarkdownLite({
  text,
  emptyText = '暂无更新说明',
  className = '',
}: {
  text?: string | null;
  emptyText?: string;
  className?: string;
}) {
  const normalized = (text || '').trim();
  if (!normalized) {
    return (
      <p className={`text-xs leading-relaxed text-slate-400 dark:text-zinc-500 ${className}`}>
        {emptyText}
      </p>
    );
  }

  const blocks = parseMarkdownBlocks(normalized);

  return (
    <div className={`space-y-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-300 ${className}`}>
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          return block.level === 2 ? (
            <h4
              key={`b-${index}`}
              className="pt-1 text-[13px] font-semibold text-slate-900 dark:text-zinc-100"
            >
              {parseInlineMarkdown(block.text, `h2-${index}`)}
            </h4>
          ) : (
            <h5
              key={`b-${index}`}
              className="pt-0.5 text-xs font-semibold text-slate-800 dark:text-zinc-200"
            >
              {parseInlineMarkdown(block.text, `h3-${index}`)}
            </h5>
          );
        }

        if (block.kind === 'list') {
          return (
            <ul key={`b-${index}`} className="list-disc space-y-1 pl-4">
              {block.items.map((item, itemIdx) => (
                <li key={`li-${index}-${itemIdx}`} className="break-words">
                  {parseInlineMarkdown(item, `li-${index}-${itemIdx}`)}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={`b-${index}`} className="break-words">
            {parseInlineMarkdown(block.text, `p-${index}`)}
          </p>
        );
      })}
    </div>
  );
}
