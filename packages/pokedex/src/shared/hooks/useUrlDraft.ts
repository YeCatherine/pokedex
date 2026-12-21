import { useEffect, useRef, useState } from 'react';

/**
 * A text field's draft that follows a URL value: it starts as the value and
 * is replaced only when the value changes later (back/forward, an example
 * link). It is never reset on mount, so text typed before effects run (a
 * fast user on a slow device) is kept.
 */
const useUrlDraft = (value: string) => {
  const [draft, setDraft] = useState(value);
  const seen = useRef(value);
  useEffect(() => {
    if (seen.current !== value) {
      seen.current = value;
      setDraft(value);
    }
  }, [value]);
  return [draft, setDraft] as const;
};

export default useUrlDraft;
