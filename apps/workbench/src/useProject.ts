import {useEffect, useState, useSyncExternalStore} from 'react';
import {planner, request} from './api';
import {ProjectStore} from './project-store';
import {blankProfile, type Profile} from './types';

const SESSION_KEY = 'campusweave:project';

async function startingProfile(name: string, reference: boolean): Promise<Profile> {
  if (!reference) return blankProfile(name);
  const data = await planner<Profile | {profile: Profile}>('reference', {});
  return 'schema_version' in data ? data : data.profile;
}

/** Connects the project store to React: it loads once, saves shortly after an edit and warns before edits are lost. */
export function useProject() {
  const [store] = useState(
    () =>
      new ProjectStore({
        request,
        profile: startingProfile,
        confirm: question => window.confirm(question),
        remembered: () => sessionStorage.getItem(SESSION_KEY),
        remember: id => sessionStorage.setItem(SESSION_KEY, id),
      }),
  );
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => void store.start(), [store]);
  useEffect(() => {
    if (!store.autosaves) return;
    const timer = setTimeout(() => void store.flush().catch(() => {}), 650);
    return () => clearTimeout(timer);
  }, [store, state.project]);
  useEffect(() => {
    const listener = (event: BeforeUnloadEvent) => {
      if (!store.unsaved) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, [store]);
  return {...state, store};
}
