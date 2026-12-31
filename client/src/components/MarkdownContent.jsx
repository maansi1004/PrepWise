import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

function CodeBlock({ lang, code }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts; fail silently.
    }
  };

  return (
    <div className="md-code-wrap">
      <div className="md-code-bar">
        <span className="md-code-lang">{lang || 'snippet'}</span>
        <button
          type="button"
          className="md-copy-btn"
          aria-label="Copy code snippet"
          onClick={handleCopy}
        >
          {copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
        </button>
      </div>
      <pre className="md-pre"><code>{code}</code></pre>
    </div>
  );
}

// Safe inline Markdown tokenizer (no dangerouslySetInnerHTML -> zero XSS risk).
function renderInline(text) {
  if (!text) return null;
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*[^*\s][^*\n]*\*)/g;
  const parts = text.split(pattern);
  if (parts.length === 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 3) {
      return <code key={idx} className="md-inline-code">{part.slice(1, -1)}</code>;
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 5) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('[') && part.includes('](') && part.endsWith(')')) {
      const splitIdx = part.indexOf('](');
      const label = part.slice(1, splitIdx);
      const href = part.slice(splitIdx + 2, -1);
      if (/^https?:\/\//i.test(href)) {
        return (
          <a key={idx} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        );
      }
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 3) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

// Splits text into fenced code blocks and structured Markdown paragraphs/lists/headings.
function parseBlocks(raw) {
  const blocks = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let cursor = 0;
  let match;

  while ((match = fenceRegex.exec(raw)) !== null) {
    if (match.index > cursor) {
      blocks.push({ type: 'prose', text: raw.slice(cursor, match.index) });
    }
    blocks.push({
      type: 'code',
      lang: match[1]?.trim() || '',
      code: match[2].replace(/\r?\n$/, ''),
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < raw.length) {
    blocks.push({ type: 'prose', text: raw.slice(cursor) });
  }
  return blocks;
}

function ProseSection({ text }) {
  const lines = text.split(/\r?\n/);
  const elements = [];
  let listItems = [];
  let listKind = null; // 'ul' | 'ol'
  let paraLines = [];

  const flushPara = () => {
    if (!paraLines.length) return;
    const joined = paraLines.join('\n');
    elements.push(
      <p key={`p-${elements.length}`} className="md-p">
        {renderInline(joined)}
      </p>,
    );
    paraLines = [];
  };

  const flushList = () => {
    if (!listItems.length) return;
    const Tag = listKind === 'ol' ? 'ol' : 'ul';
    elements.push(
      <Tag key={`l-${elements.length}`} className="md-list">
        {listItems}
      </Tag>,
    );
    listItems = [];
    listKind = null;
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      return;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushPara();
      flushList();
      const level = headingMatch[1].length;
      const cls = `md-h md-h${level}`;
      elements.push(
        <div key={`h-${idx}`} className={cls}>
          {renderInline(headingMatch[2])}
        </div>,
      );
      return;
    }

    const checkMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (checkMatch) {
      flushPara();
      if (listKind && listKind !== 'ul') flushList();
      listKind = 'ul';
      const checked = checkMatch[1].toLowerCase() === 'x';
      listItems.push(
        <li key={`li-${idx}`} className={checked ? 'md-check done' : 'md-check'}>
          <span className="md-check-box" aria-hidden="true">{checked ? '☑' : '☐'}</span>
          <span>{renderInline(checkMatch[2])}</span>
        </li>,
      );
      return;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      flushPara();
      if (listKind && listKind !== 'ul') flushList();
      listKind = 'ul';
      listItems.push(<li key={`li-${idx}`}>{renderInline(bulletMatch[1])}</li>);
      return;
    }

    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      flushPara();
      if (listKind && listKind !== 'ol') flushList();
      listKind = 'ol';
      listItems.push(<li key={`li-${idx}`}>{renderInline(orderedMatch[1])}</li>);
      return;
    }

    const quoteMatch = trimmed.match(/^>\s+(.+)$/);
    if (quoteMatch) {
      flushPara();
      flushList();
      elements.push(
        <blockquote key={`q-${idx}`} className="md-quote">
          {renderInline(quoteMatch[1])}
        </blockquote>,
      );
      return;
    }

    flushList();
    paraLines.push(line);
  });

  flushPara();
  flushList();

  return elements;
}

export default function MarkdownContent({ text, className = 'resource-content' }) {
  if (!text) return null;

  // Fast path for plain text without markdown syntax so simple notes keep zero wrapper overhead.
  const hasMarkdownSyntax = /(```|`[^`\n]+`|\*\*[^*\n]+\*\*|^#{1,3}\s|^[-*]\s|^\d+\.\s|^>\s|\[[^\]]+\]\(https?:\/\/)/m.test(
    text,
  );
  if (!hasMarkdownSyntax) {
    return <p className={className}>{text}</p>;
  }

  const blocks = parseBlocks(text);
  return (
    <div className={`${className} md-rich`}>
      {blocks.map((b, i) =>
        b.type === 'code' ? (
          <CodeBlock key={i} lang={b.lang} code={b.code} />
        ) : (
          <ProseSection key={i} text={b.text} />
        ),
      )}
    </div>
  );
}
