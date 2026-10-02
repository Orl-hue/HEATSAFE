import React, { createContext, useContext, useEffect, useRef } from 'react';

const GuardContext = createContext(null);
const message = 'You have unsaved changes. Leave this page and discard those changes?';
export function NavigationGuardProvider({ children }) {
  const drafts = useRef(new Set());
  const approvedLink = useRef(false);
  const getDrafts = () => [...drafts.current].map(ref => ref.current).filter(draft => draft.dirty);
  const dirty = () => getDrafts().length > 0;
  const saveDrafts = async () => {
    const pending = getDrafts();
    const blocked = pending.find(draft => draft.reviewReason || !draft.save);
    if (blocked) throw new Error(blocked.reviewReason || 'Review and save your changes before logging out.');
    for (const draft of pending) await draft.save();
  };
  const allowLeave = () => !dirty() || window.confirm(message);
  useEffect(() => {
    const unload = event => { if (dirty() && !approvedLink.current) { event.preventDefault(); event.returnValue = ''; } };
    const click = event => {
      const link = event.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download') || link.getAttribute('href').startsWith('#')) return;
      if (!allowLeave()) { event.preventDefault(); event.stopPropagation(); }
      else { approvedLink.current = true; setTimeout(() => { approvedLink.current = false; }, 1000); }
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
