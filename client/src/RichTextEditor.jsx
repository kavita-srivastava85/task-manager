import { useEffect, useMemo, useRef, useState } from 'react';
import { plainTextFromHtml, sanitizeHtml } from './sanitizeHtml';

function getMentionQuery(text, caret) {
  const before = text.slice(0, caret);
  const match = before.match(/(^|[\s([{])@([^\s@]*)$/);
  if (!match) return null;
  return {
    start: before.length - match[2].length - 1,
    query: match[2],
  };
}

export default function RichTextEditor({
  value,
  onChange,
  users = [],
  rows = 4,
  required = false,
  placeholder,
  autoFocus = false,
  onEnterSubmit,
}) {
  const editorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [mention, setMention] = useState(null);
  const syncing = useRef(false);

  const suggestions = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return users
      .filter((u) => {
        const name = (u.displayName || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const local = email.split('@')[0];
        if (!q) return true;
        return name.includes(q) || email.includes(q) || local.includes(q);
      })
      .slice(0, 8);
  }, [mention, users]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el || syncing.current) return;
    const next = value || '';
    if (el.innerHTML !== next) {
      el.innerHTML = next;
    }
  }, [value]);

  useEffect(() => {
    if (autoFocus) editorRef.current?.focus();
  }, [autoFocus]);

  function emitHtml() {
    const el = editorRef.current;
    if (!el) return;
    syncing.current = true;
    const html = sanitizeHtml(el.innerHTML);
    onChange(html);
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  }

  function updateMentionState() {
    const el = editorRef.current;
    if (!el) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      setOpen(false);
      setMention(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!el.contains(range.startContainer)) {
      setOpen(false);
      setMention(null);
      return;
    }
    const pre = range.cloneRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.endContainer, range.endOffset);
    const textBefore = pre.toString();
    const found = getMentionQuery(textBefore, textBefore.length);
    setMention(found);
    setOpen(Boolean(found));
    setActive(0);
  }

  function runCommand(command, valueArg) {
    editorRef.current?.focus();
    document.execCommand(command, false, valueArg);
    emitHtml();
    updateMentionState();
  }

  function insertUser(user) {
    if (!mention || !editorRef.current) return;
    const token = `@${user.email.split('@')[0]} `;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const pre = range.cloneRange();
    pre.selectNodeContents(editorRef.current);
    pre.setEnd(range.endContainer, range.endOffset);
    const textBefore = pre.toString();
    const deleteCount = textBefore.length - mention.start;
    for (let i = 0; i < deleteCount; i += 1) {
      document.execCommand('delete');
    }
    document.execCommand('insertText', false, token);
    setOpen(false);
    setMention(null);
    emitHtml();
  }

  function onKeyDown(e) {
    const mentionMenuOpen = open && suggestions.length > 0;
    if (mentionMenuOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertUser(suggestions[active]);
        return;
      }
      if (e.key === 'Escape') {
        setOpen(false);
        return;
      }
    }

    if (
      typeof onEnterSubmit === 'function' &&
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing
    ) {
      e.preventDefault();
      const latest = sanitizeHtml(editorRef.current?.innerHTML || value || '');
      onEnterSubmit(latest);
    }
  }

  const minHeight = `${Math.max(2, rows) * 1.45}rem`;
  const plain = plainTextFromHtml(value || '');

  return (
    <div className="rich-editor">
      <div className="rich-toolbar" role="toolbar" aria-label="Formatting">
        <button type="button" className="rich-tool" onClick={() => runCommand('bold')} title="Bold">
          <strong>B</strong>
        </button>
        <button type="button" className="rich-tool" onClick={() => runCommand('italic')} title="Italic">
          <em>I</em>
        </button>
        <button
          type="button"
          className="rich-tool"
          onClick={() => runCommand('underline')}
          title="Underline"
        >
          <span className="rich-u">U</span>
        </button>
        <button
          type="button"
          className="rich-tool"
          onClick={() => runCommand('hiliteColor', '#fde68a')}
          title="Highlight"
        >
          HL
        </button>
        <button
          type="button"
          className="rich-tool"
          onClick={() => runCommand('fontSize', '4')}
          title="Larger text"
        >
          A+
        </button>
        <button
          type="button"
          className="rich-tool"
          onClick={() => runCommand('fontSize', '2')}
          title="Smaller text"
        >
          A-
        </button>
      </div>
      <div
        ref={editorRef}
        className="rich-surface"
        style={{ minHeight }}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder || 'Message'}
        data-placeholder={placeholder || ''}
        data-empty={plain ? 'false' : 'true'}
        onInput={() => {
          emitHtml();
          updateMentionState();
        }}
        onKeyUp={updateMentionState}
        onClick={updateMentionState}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setTimeout(() => setOpen(false), 150);
        }}
        suppressContentEditableWarning
      />
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          className="rich-required-proxy"
          value={plain}
          onChange={() => {}}
          required
        />
      )}
      {open && suggestions.length > 0 && (
        <ul className="mention-suggest" role="listbox">
          {suggestions.map((u, i) => (
            <li key={u.id}>
              <button
                type="button"
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertUser(u);
                }}
              >
                <span className="suggest-name">{u.displayName}</span>
                <span className="suggest-email">{u.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
