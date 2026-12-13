import { useCallback, useEffect, useRef, useState } from 'react';
import { File, Paths } from 'expo-file-system';
import { profileNamespace } from '../profile/profileModel';

export const alertKey = (id: number) => `alert-${id}`;
export const adminKey = (id: number) => `admin-${id}`;

/**
 * Notices the farmer deleted. The Backend has no delete, so this device remembers them and
 * leaves them out; other devices and the web admin still have them.
 */
export function useHiddenNotices(userId: string) {
  const [hidden, setHidden] = useState<Set<string>>();
  const current = useRef(new Set<string>());

  const file = useCallback(
    () => new File(Paths.document, `aegis-hidden-notices-${profileNamespace(userId)}.json`),
    [userId],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      let keys: string[] = [];
      try {
        const source = file();
        if (source.exists) keys = JSON.parse(await source.text()) as string[];
      } catch {
        // An unreadable list only means deleted notices show again.
      }
      if (!active) return;
      current.current = new Set([...keys, ...current.current]);
      setHidden(current.current);
    })();
    return () => {
      active = false;
    };
  }, [file]);

  /** Returns false when the deletion could not be saved and would come back next time. */
  const hide = useCallback(
    (keys: string[]) => {
      current.current = new Set([...current.current, ...keys]);
      setHidden(current.current);
      try {
        file().write(JSON.stringify([...current.current]));
        return true;
      } catch {
        return false;
      }
    },
    [file],
  );

  return { hidden, hide };
}
