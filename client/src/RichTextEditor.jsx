import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  const rootRef = useRef(null);
  const editorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [mention, setMention] = useState(null);
  const [menuPos, setMenuPos] = useState(null);
  /** True only while highlight mode is still armed (should almost never stick). */
  const [hlArmed, setHlArmed] = useState(false);
  const syncing = useRef(false);

  const HIGHLIGHT_HEX = '#F6C945';

  function normalizeCssColor(raw) {
    const v = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '');
    if (!v || v === 'transparent' || v === 'false' || v === 'none') return '';
    if (v === 'rgba(0,0,0,0)') return '';
    const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
    if (hex) {
      let h = hex[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      return `#${h.slice(0, 6)}`;
    }
    const rgb = v.match(/^rgba?\((\d+),(\d+),(\d+)/);
    if (rgb) {
      const toHex = (n) => Number(n).toString(16).padStart(2, '0');
      return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
    }
    return v;
  }

  /** Only Soft Plum gold counts as highlight-armed — not editor white/black backgrounds. */
  function isHighlightColorValue(raw) {
    const normalized = normalizeCssColor(raw);
    return normalized === HIGHLIGHT_HEX.toLowerCase();
  }

  function readHighlightCommandArmed() {
    try {
      const hi = document.queryCommandValue('hiliteColor');
      const back = document.queryCommandValue('backColor');
      return isHighlightColorValue(hi) || isHighlightColorValue(back);
    } catch {
      return false;
    }
  }

  /** Clear sticky hiliteColor/backColor so further typing is plain. */
  function clearHighlightCommandState() {
    document.execCommand('styleWithCSS', false, true);
    try {
      document.execCommand('hiliteColor', false, 'transparent');
    } catch {
      /* ignore */
    }
    try {
      document.execCommand('backColor', false, 'transparent');
    } catch {
      /* ignore */
    }
  }

  /** Place caret after a highlight wrapper so new text is outside it. */
  function placeCaretAfterHighlight(el, selection) {
    if (!el || !selection || selection.rangeCount === 0) return;
    let node = selection.getRangeAt(0).startContainer;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    const highlighted =
      node && typeof node.closest === 'function'
        ? node.closest('mark, span[style*="background"]')
        : null;
    if (!highlighted || !el.contains(highlighted)) return;

    const after = document.createRange();
    if (highlighted.nextSibling && highlighted.nextSibling.nodeType === Node.TEXT_NODE) {
      after.setStart(highlighted.nextSibling, 0);
    } else {
      const plain = document.createTextNode('');
      highlighted.after(plain);
      after.setStart(plain, 0);
    }
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
  }

  function syncHlArmedFromDom() {
    const el = editorRef.current;
    if (!el || document.activeElement !== el) {
      setHlArmed(false);
      return;
    }
    // Caret inside an existing highlight is content, not sticky HL mode.
    const selection = window.getSelection();
    if (selection?.rangeCount) {
      let node = selection.getRangeAt(0).startContainer;
      if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
      const inHighlight =
        node && typeof node.closest === 'function'
          ? node.closest('mark, span[style*="background"]')
          : null;
      if (inHighlight && el.contains(inHighlight)) {
        setHlArmed(false);
        return;
      }
    }
    setHlArmed(readHighlightCommandArmed());
  }

  function exitHighlightMode() {
    const el = editorRef.current;
    const selection = window.getSelection();
    if (el) el.focus();
    clearHighlightCommandState();
    placeCaretAfterHighlight(el, selection);
    // Clear again after moving caret — engines often re-arm on caret move.
    clearHighlightCommandState();
    setHlArmed(false);
  }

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

  useLayoutEffect(() => {
    if (!(open && suggestions.length > 0)) {
      setMenuPos(null);
      return undefined;
    }
    function place() {
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 220), Math.min(360, window.innerWidth - 16));
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      );
      const menuHeight = Math.min(220, suggestions.length * 52 + 16);
      const spaceAbove = rect.top - 8;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const openUp = spaceAbove >= menuHeight || spaceAbove >= spaceBelow;
      if (openUp) {
        setMenuPos({
          left,
          width,
          bottom: window.innerHeight - rect.top + 6,
          top: 'auto',
        });
      } else {
        setMenuPos({
          left,
          width,
          top: rect.bottom + 6,
          bottom: 'auto',
        });
      }
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, suggestions.length, value]);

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

  /**
   * HL toggle: with a selection, highlight it once then exit so typing is plain.
   * If highlight mode is still armed (stuck), a second click turns it off.
   */
  function toggleHighlight() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const selection = window.getSelection();
    const stillArmed = hlArmed || readHighlightCommandArmed();

    if (
      selection &&
      selection.rangeCount > 0 &&
      !selection.isCollapsed &&
      el.contains(selection.getRangeAt(0).commonAncestorContainer)
    ) {
      const range = selection.getRangeAt(0);

      // Wrap with a styled span (survives sanitize) so we never leave hiliteColor sticky.
      const wrap = document.createElement('span');
      wrap.style.backgroundColor = HIGHLIGHT_HEX;
      try {
        range.surroundContents(wrap);
      } catch {
        // Selection crosses element boundaries — fall back to execCommand apply.
        document.execCommand('styleWithCSS', false, true);
        document.execCommand('hiliteColor', false, HIGHLIGHT_HEX);
      }

      if (selection.rangeCount) selection.collapseToEnd();
      exitHighlightMode();
      emitHtml();
      updateMentionState();
      return;
    }

    // No usable selection: if still armed, second click turns highlight off.
    if (stillArmed) {
      exitHighlightMode();
      emitHtml();
      updateMentionState();
    }
  }

  function insertUser(user) {
    if (!mention || !editorRef.current) return;
    const token = `@${user.email.split('@')[0]} `;
    editorRef.current.focus();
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
  const showMenu = open && suggestions.length > 0 && menuPos;
  // Keep contentEditable selection when clicking toolbar controls.
  const keepSelection = { onMouseDown: (e) => e.preventDefault() };

  return (
    <div
      ref={rootRef}
      className={`rich-editor${open && suggestions.length > 0 ? ' mention-open' : ''}`}
    >
      <div className="rich-toolbar" role="toolbar" aria-label="Formatting">
        <button
          type="button"
          className="rich-tool"
          {...keepSelection}
          onClick={() => runCommand('bold')}
          title="Bold"
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className="rich-tool"
          {...keepSelection}
          onClick={() => runCommand('italic')}
          title="Italic"
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className="rich-tool"
          {...keepSelection}
          onClick={() => runCommand('underline')}
          title="Underline"
        >
          <span className="rich-u">U</span>
        </button>
        <button
          type="button"
          className={`rich-tool${hlArmed ? ' is-active' : ''}`}
          {...keepSelection}
          onClick={toggleHighlight}
          title={hlArmed ? 'Turn off highlight' : 'Highlight selection'}
          aria-pressed={hlArmed}
          aria-label={hlArmed ? 'Turn off highlight' : 'Highlight selection'}
        >
          HL
        </button>
        <button
          type="button"
          className="rich-tool"
          {...keepSelection}
          onClick={() => runCommand('fontSize', '4')}
          title="Larger text"
        >
          A+
        </button>
        <button
          type="button"
          className="rich-tool"
          {...keepSelection}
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
          syncHlArmedFromDom();
        }}
        onKeyUp={() => {
          updateMentionState();
          syncHlArmedFromDom();
        }}
        onClick={() => {
          updateMentionState();
          syncHlArmedFromDom();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setTimeout(() => setOpen(false), 180);
          setHlArmed(false);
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
      {showMenu &&
        createPortal(
          <ul
            className="mention-suggest mention-suggest-portal"
            role="listbox"
            style={{
              position: 'fixed',
              left: menuPos.left,
              width: menuPos.width,
              top: menuPos.top === 'auto' ? 'auto' : menuPos.top,
              bottom: menuPos.bottom === 'auto' ? 'auto' : menuPos.bottom,
              right: 'auto',
              zIndex: 1200,
            }}
          >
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
          </ul>,
          document.body,
        )}
    </div>
  );
}
