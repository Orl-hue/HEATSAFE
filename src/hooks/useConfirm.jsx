import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../lib/icons.jsx';
import '../confirmation.css';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const [actionError, setActionError] = useState('');
  const working = useRef(false);
  const pending = useRef(null);
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  const returnFocus = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const detailId = useId();
  const confirm = useCallback(options => {
    // A second click must not replace the pending action or approve it twice.
    if (pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      pending.current = resolve;
      returnFocus.current = document.activeElement;
      setActionError('');
      setBusyAction(null);
      setRequest(options);
    });
  }, []);
  const finish = useCallback(approved => {
    const resolve = pending.current;
    if (!resolve || working.current) return;
    pending.current = null;
    dialog.current?.close();
    setRequest(null);
    resolve(approved);
    requestAnimationFrame(() => {
      const target = returnFocus.current;
      if (target?.isConnected && target.getClientRects().length) target.focus();
      else target?.closest('.nav-actions-menu')?.querySelector('#navbar-actions-toggle')?.focus();
      returnFocus.current = null;
    });
  }, []);
  async function selectAction(action, button) {
    if (working.current || !pending.current) return;
    if (!action.onSelect) { finish(action.value); return; }
    working.current = true;
    setBusyAction(action.label);
    setActionError('');
    try {
      await action.onSelect();
      working.current = false;
      finish(action.value);
    } catch (error) {
      setActionError(error.message || 'Unable to save changes. You are still signed in.');
      requestAnimationFrame(() => button?.focus());
    } finally {
      working.current = false;
      setBusyAction(null);
    }
  }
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
      <dialog ref={dialog} className={`confirmation-dialog${request.variant === 'logout' ? ' confirmation-logout' : ''}`} aria-busy={Boolean(busyAction)} aria-labelledby={titleId} aria-describedby={`${descriptionId}${request.detail ? ` ${detailId}` : ''}`}
        onCancel={event => { event.preventDefault(); finish(false); }} onClose={() => finish(false)}
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const buttons = event.currentTarget.querySelectorAll('button:not(:disabled)');
          if (!buttons.length) { event.preventDefault(); return; }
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
        {actionError && <p className="confirmation-error" role="alert">{actionError}</p>}
        <div className="confirmation-actions">
          {(request.actions || [
            { label: 'Cancel', value: false, ghost: true },
            { label: request.confirmLabel || 'Confirm changes', value: true, danger: request.danger, icon: request.variant === 'logout' ? 'logout' : null }
          ]).map(action => <button key={action.label} ref={action.value === false ? cancelButton : undefined} type="button"
            className={`tb-btn${action.ghost ? ' ghost' : ''}${action.danger ? ' confirmation-danger' : ''}`}
            disabled={Boolean(busyAction)} onClick={event => selectAction(action, event.currentTarget)}>
            {busyAction === action.label ? <><span className="nav-spinner" aria-hidden="true" />{action.busyLabel || 'Saving changes…'}</> : <>
              {action.label}{action.icon && <span className="confirmation-action-icon" aria-hidden="true"><Icon name={action.icon} /></span>}
            </>}
          </button>)}
        </div>
      </dialog>, document.body)}
  </ConfirmContext.Provider>;
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}
