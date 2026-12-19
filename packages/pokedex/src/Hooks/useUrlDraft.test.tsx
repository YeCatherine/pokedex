import { act, renderHook } from '@testing-library/react';
import useUrlDraft from './useUrlDraft';

describe('useUrlDraft', () => {
  test('keeps text typed before effects run, and follows later URL changes', () => {
    const { result, rerender } = renderHook(({ q }) => useUrlDraft(q), { initialProps: { q: '' } });
    act(() => result.current[1]('typed early'));
    rerender({ q: '' });
    expect(result.current[0]).toBe('typed early');
    rerender({ q: 'from a link' });
    expect(result.current[0]).toBe('from a link');
  });
});
