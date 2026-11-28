import { useEffect, useSyncExternalStore } from 'react';

const preference = () => window.matchMedia('(prefers-reduced-motion: reduce)');
const subscribe = callback => {
  const media = preference();
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
};
export const useReducedMotionPreference = () => useSyncExternalStore(subscribe, () => preference().matches, () => true);

// Enhance new panels once, without remounting forms or replaying on telemetry polls.
// Queued content remains visible even before the observer runs.
const panels = [
  '.app .page-head', '.app .page .card', '.app .map-wrap', '.app .incident-card',
  '.app .metric-tile', '.app .ops-panel', '.app .report-card',
  '.app .operational-strip', '.app .feedback', '.app .inline-notice', '.app .action-record',
  '.login-intro', '.login-card', '.login-error', '.login-session-notice',
  '.hs-toolbar', '.hs-date', '.hs-device-strip', '.hs-condition', '.hs-notice',
  '.hs-section-heading', '.hs-card:not(.hs-metric):not(.hs-risk)', '.hs-table-wrap',
  '.hs-footer',
].join(', ');

export function useSystemMotion() {
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root || !('IntersectionObserver' in window)) return;
    const media = preference();
    const seen = new WeakSet();
    const queued = new Set();
    const reveal = element => {
      queued.delete(element);
      observer.unobserve(element);
      element.dataset.systemMotion = media.matches || element.matches(':focus-within') ? 'settled' : 'playing';
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) reveal(entry.target);
    }, { threshold: 0, rootMargin: '0px 0px -24px 0px' });
    const register = element => {
      if (seen.has(element)) return;
      seen.add(element);
      if (media.matches) return;
      // Only stagger siblings, with a small cap so controls are immediately usable.
      const siblings = [...element.parentElement.children].filter(child => child.matches(panels));
      element.style.setProperty('--motion-delay', `${Math.min(siblings.indexOf(element), 3) * 35}ms`);
      element.dataset.systemMotion = 'queued';
      queued.add(element);
      observer.observe(element);
    };
    const scan = node => {
      if (!(node instanceof Element)) return;
      if (node.matches(panels)) register(node);
      node.querySelectorAll(panels).forEach(register);
    };
    const mutations = new MutationObserver(records => {
      for (const record of records) record.addedNodes.forEach(scan);
      for (const element of queued) if (!element.isConnected) {
        observer.unobserve(element);
        queued.delete(element);
      }
    });
    const settle = event => {
      if (event.animationName?.startsWith('system-') && event.target.dataset.systemMotion === 'playing') {
        event.target.dataset.systemMotion = 'settled';
      }
    };
    const focus = event => {
      // Focus can arrive before the CSS animation starts, so animationcancel
      // alone cannot reliably settle a newly mounted form.
      for (let element = event.target; element && element !== root; element = element.parentElement) {
        if (!['queued', 'playing'].includes(element.dataset.systemMotion)) continue;
        observer.unobserve(element);
        queued.delete(element);
        element.dataset.systemMotion = 'settled';
      }
    };
    const changePreference = () => {
      if (media.matches) {
        observer.disconnect();
        queued.clear();
        root.querySelectorAll('[data-system-motion]').forEach(element => { element.dataset.systemMotion = 'settled'; });
      }
    };
    scan(root);
    mutations.observe(root, { childList: true, subtree: true });
    root.addEventListener('animationend', settle);
    root.addEventListener('animationcancel', settle);
    root.addEventListener('focusin', focus);
    media.addEventListener('change', changePreference);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      root.removeEventListener('animationend', settle);
      root.removeEventListener('animationcancel', settle);
      root.removeEventListener('focusin', focus);
      media.removeEventListener('change', changePreference);
      root.querySelectorAll('[data-system-motion]').forEach(element => { element.dataset.systemMotion = 'settled'; });
    };
  }, []);
}
