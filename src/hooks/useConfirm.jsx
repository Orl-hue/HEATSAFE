import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../lib/icons.jsx';
import '../confirmation.css';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const pending = useRef(null);
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const detailId = useId();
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
      <dialog ref={dialog} className={`confirmation-dialog${request.variant === 'logout' ? ' confirmation-logout' : ''}`} aria-labelledby={titleId} aria-describedby={`${descriptionId}${request.detail ? ` ${detailId}` : ''}`}
        onCancel={event => { event.preventDefault(); finish(false); }} onClose={() => finish(false)}
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const buttons = event.currentTarget.querySelectorAll('button');
          const first = buttons[0], last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }}>
        {request.variant === 'logout' ? <div className="confirmation-heading">
          <span className="confirmation-symbol" aria-hidden="true"><Icon name="logout" /></span>
          <div><span className="confirmation-eyebrow">Session control</span><h2 id={titleId}>{request.title}</h2></div>
        </div> : <h2 id={titleId}>{request.title}</h2>}
        <p id={descriptionId}>{request.message}</p>
        {request.detail && <div className="confirmation-notice" id={detailId}>
          <span aria-hidden="true"><Icon name="alert" /></span><p>{request.detail}</p>
        </div>}
        <div className="confirmation-actions">
          <button ref={cancelButton} type="button" className="tb-btn ghost" onClick={() => finish(false)}>Cancel</button>
          <button type="button" className={`tb-btn${request.danger ? ' confirmation-danger' : ''}`} onClick={() => finish(true)}>
            {request.confirmLabel || 'Confirm changes'}
            {request.variant === 'logout' && <span className="confirmation-action-icon" aria-hidden="true"><Icon name="logout" /></span>}
          </button>
        </div>
      </dialog>, document.body)}
  </ConfirmContext.Provider>;
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}
