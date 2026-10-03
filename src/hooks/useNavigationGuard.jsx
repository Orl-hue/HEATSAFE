import React, { createContext, useContext, useEffect, useRef } from 'react';
import { useConfirm } from './useConfirm.jsx';

const GuardContext = createContext(null);
export function NavigationGuardProvider({ children }) {
  const confirm = useConfirm();
  const drafts = useRef(new Set());
  const approvedLink = useRef(false);
  const leaving = useRef(null);
  const getDrafts = () => [...drafts.current].map(ref => ref.current).filter(draft => draft.dirty);
  const dirty = () => getDrafts().length > 0;
  const saveDrafts = async () => {
    const pending = getDrafts();
    const blocked = pending.find(draft => draft.reviewReason || !draft.save);
    if (blocked) throw new Error(blocked.reviewReason || 'Review and save your changes before logging out.');
    for (const draft of pending) await draft.save();
  };
  const allowLeave = () => {
    if (!dirty()) return Promise.resolve(true);
    if (leaving.current) return leaving.current;
    const pending = getDrafts();
    const busy = pending.some(draft => draft.busy);
    const review = pending.find(draft => draft.reviewReason || !draft.save);
    leaving.current = confirm({
      title: busy ? 'An operation is still in progress' : 'Save changes before leaving?',
      message: busy ? 'Wait for the current operation to finish before leaving this page.' : `You have unsaved changes: ${pending.map(draft => draft.label || 'Settings').join(', ')}.`,
      detail: review?.reviewReason || 'Save your changes or choose to leave without saving.',
      actions: busy ? [{ label: 'Cancel', value: false, ghost: true }] : [
        { label: 'Cancel', value: false, ghost: true },
        { label: 'Leave without saving', value: true, ghost: true },
        review ? { label: 'Review changes', value: false, icon: 'arrowright' }
          : { label: 'Save and leave', value: true, onSelect: saveDrafts, busyLabel: 'Saving changes…', icon: 'arrowright' }
      ]
    }).finally(() => { leaving.current = null; });
    return leaving.current;
  };
  const guardRef = useRef(allowLeave);
  guardRef.current = allowLeave;
  useEffect(() => {
    const unload = event => { if (dirty() && !approvedLink.current) { event.preventDefault(); event.returnValue = ''; } };
    const click = event => {
      const link = event.target.closest?.('a[href]');
      if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        link.target === '_blank' || link.hasAttribute('download') || link.getAttribute('href').startsWith('#') || !dirty()) return;
      event.preventDefault(); event.stopPropagation();
      guardRef.current().then(approved => {
        if (!approved) return;
        approvedLink.current = true;
        window.location.assign(link.href);
      });
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, []);
  return <GuardContext.Provider value={{ drafts, allowLeave, getDrafts, saveDrafts }}>{children}</GuardContext.Provider>;
}
export const useNavigationGuard = () => useContext(GuardContext);
export function useUnsavedChanges(dirty, options = {}) {
  const { drafts } = useNavigationGuard();
  const ref = useRef(dirty);
  ref.current = { dirty, ...options };
  useEffect(() => { drafts.current.add(ref); return () => drafts.current.delete(ref); }, [drafts]);
}
