import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

const MessageContext = createContext(null);

const TITLES = {
  error: 'Something went wrong',
  success: 'Done',
  info: 'Notice',
  confirm: 'Please confirm',
};

function DialogView({ dialog, onClose }) {
  const titleId = useId();
  const bodyId = useId();
  const actionRef = useRef(null);
  const isConfirm = dialog.kind === 'confirm';

  useEffect(() => {
    actionRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose(isConfirm ? false : true);
      }
    }

    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [dialog, isConfirm, onClose]);

  const tone = dialog.tone || (isConfirm ? 'confirm' : 'info');
  const title = TITLES[tone] || TITLES.info;

  return createPortal(
    <div
      className="app-message-overlay"
      onClick={() => onClose(isConfirm ? false : true)}
    >
      <div
        className={`app-message-dialog tone-${tone}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="app-message-head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="app-message-close"
            aria-label="Dismiss"
            onClick={() => onClose(isConfirm ? false : true)}
          >
            ×
          </button>
        </div>
        <div id={bodyId} className="app-message-body">
          {dialog.body || dialog.message}
        </div>
        <div className="app-message-actions">
          {isConfirm ? (
            <>
              <button
                type="button"
                className="app-message-cancel"
                onClick={() => onClose(false)}
              >
                Cancel
              </button>
              <button
                ref={actionRef}
                type="button"
                className="app-message-confirm"
                onClick={() => onClose(true)}
              >
                Confirm
              </button>
            </>
          ) : (
            <button
              ref={actionRef}
              type="button"
              className="app-message-dismiss"
              onClick={() => onClose(true)}
            >
              Dismiss
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function MessageProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const confirmResolver = useRef(null);
  const dialogRef = useRef(null);
  dialogRef.current = dialog;

  const finishConfirm = useCallback((result) => {
    const resolve = confirmResolver.current;
    confirmResolver.current = null;
    if (resolve) resolve(Boolean(result));
  }, []);

  const close = useCallback(
    (result = true) => {
      const current = dialogRef.current;
      if (!current) return;
      if (current.kind === 'confirm') {
        finishConfirm(result);
      } else {
        current.onDismiss?.();
      }
      setDialog(null);
    },
    [finishConfirm],
  );

  const show = useCallback((payload) => {
    if (dialogRef.current?.kind === 'confirm') return;
    setDialog({ kind: 'message', ...payload });
  }, []);

  const hideIfOwner = useCallback((owner) => {
    setDialog((current) => {
      if (!current || current.kind === 'confirm' || current.owner !== owner) {
        return current;
      }
      return null;
    });
  }, []);

  const confirm = useCallback(
    (message) =>
      new Promise((resolve) => {
        if (confirmResolver.current) confirmResolver.current(false);
        confirmResolver.current = resolve;
        setDialog({
          kind: 'confirm',
          tone: 'confirm',
          message: String(message || ''),
        });
      }),
    [],
  );

  return (
    <MessageContext.Provider value={{ show, hideIfOwner, confirm, close }}>
      {children}
      {dialog ? <DialogView dialog={dialog} onClose={close} /> : null}
    </MessageContext.Provider>
  );
}

function useMessageContext() {
  const ctx = useContext(MessageContext);
  if (!ctx) {
    throw new Error('Message dialogs require MessageProvider');
  }
  return ctx;
}

export function useConfirm() {
  return useMessageContext().confirm;
}

export function AppMessage({
  message = '',
  tone = 'error',
  children,
  onDismiss,
}) {
  const { show, hideIfOwner } = useMessageContext();
  const owner = useId();
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const hasBody = children != null && children !== false;
  const text = String(message || '').trim();
  const visible = Boolean(text || hasBody);

  useEffect(() => {
    if (!visible) {
      hideIfOwner(owner);
      return undefined;
    }
    show({
      owner,
      tone,
      message: text,
      body: hasBody ? children : null,
      onDismiss: () => onDismissRef.current?.(),
    });
    return () => hideIfOwner(owner);
  }, [visible, text, tone, hasBody, owner, show, hideIfOwner]);

  return null;
}
