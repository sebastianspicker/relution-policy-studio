import {useEffect, useRef} from 'react';

/** The wizard forms on screen that hold something not saved. */
const forms = new Set<object>();
/** Where these forms are shown; Back changes the address before anybody can ask. */
let shownAt = '';

export const hasUnsavedAnswer = () => forms.size > 0;

/** Asks before a screen with an unsaved answer is left. After a yes the answer counts as given up. */
export function mayLeaveAnswer(): boolean {
  if (forms.size > 0 && !window.confirm('This answer is not saved. Leave the question without saving it?'))
    return false;
  forms.clear();
  return true;
}

function holdHistory(event: PopStateEvent) {
  if (mayLeaveAnswer()) return;
  event.stopImmediatePropagation();
  history.pushState(null, '', shownAt);
}

// Listeners of the window run in the order they were added. This one is added while the modules load, so before those of
// the screens, which would follow the new address and take the forms away.
if (typeof window !== 'undefined') window.addEventListener('popstate', holdHistory);

export function useUnsavedAnswer(unsaved: boolean) {
  const form = useRef({});
  useEffect(() => {
    if (!unsaved) return;
    forms.add(form.current);
    shownAt = location.href;
    return () => {
      forms.delete(form.current);
    };
  }, [unsaved]);
}
