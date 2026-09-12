import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../confirmation.css';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const pending = useRef(null);
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const confirm = useCallback(options => {
    // A second click must not replace the pending action or approve it twice.
    if (pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      pending.current = resolve;
      setRequest(options);
    });
  }, []);
  const finish = useCallback(approved => {
    const resolve = pending.current;
    if (!resolve) return;
    pending.current = null;
    dialog.current?.close();
    setRequest(null);
    resolve(approved === true);
  }, []);
  useEffect(() => {
    if (!request) return;
    dialog.current.showModal();
    cancelButton.current?.focus();
  }, [request]);
  useEffect(() => () => {
    pending.current?.(false);
    pending.current = null;
  }, []);

  return <ConfirmContext.Provider value={confirm}>
    {children}
    {request && createPortal(
      <dialog ref={dialog} className="confirmation-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
        onCancel={event => { event.preventDefault(); finish(false); }} onClose={() => finish(false)}
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const buttons = event.currentTarget.querySelectorAll('button');
          const first = buttons[0], last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }}>
        <h2 id={titleId}>{request.title}</h2>
        <p id={descriptionId}>{request.message}</p>
        <div className="confirmation-actions">
          <button ref={cancelButton} type="button" className="tb-btn ghost" onClick={() => finish(false)}>Cancel</button>
          <button type="button" className={`tb-btn${request.danger ? ' confirmation-danger' : ''}`} onClick={() => finish(true)}>{request.confirmLabel || 'Confirm changes'}</button>
        </div>
      </dialog>, document.body)}
  </ConfirmContext.Provider>;
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}
