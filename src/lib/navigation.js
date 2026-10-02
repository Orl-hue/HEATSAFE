// Move focus without navigating: Enter/Space still activate the focused button.
export function focusNavigationButton(event) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const offsets = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
  if (!(event.key in offsets) && event.key !== 'Home' && event.key !== 'End') return;
  const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
  const index = buttons.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + offsets[event.key] + buttons.length) % buttons.length;
  buttons[next]?.focus();
}
