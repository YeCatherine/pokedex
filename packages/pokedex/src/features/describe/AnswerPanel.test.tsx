import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AnswerPanel from './AnswerPanel';
import type { DescribeServerResult } from './useDescribeAnswer';

const result = (over: Partial<DescribeServerResult>): DescribeServerResult => ({
  hits: [
    { id: 1, name: 'fernlynx', description: 'Fernlynx: a small green creature.' },
    { id: 2, name: 'thornlynx', description: 'Thornlynx: a small green creature.' }
  ],
  answer: null,
  answerStatus: 'off',
  source: 'fixtures',
  traceId: 'a'.repeat(32),
  ...over
});

const show = (state: React.ComponentProps<typeof AnswerPanel>['state'], onRequest = vi.fn()) =>
  render(
    <MemoryRouter>
      <AnswerPanel state={state} onRequest={onRequest} />
    </MemoryRouter>
  );

describe('AnswerPanel', () => {
  test('asks only when the person requests it', async () => {
    const onRequest = vi.fn();
    show({ status: 'idle' }, onRequest);
    await userEvent.click(screen.getByRole('button', { name: 'Get a written answer' }));
    expect(onRequest).toHaveBeenCalledTimes(1);
  });

  test('shows a grounded answer with its citations linked', () => {
    show({
      status: 'done',
      q: 'leaf cat',
      result: result({
        answerStatus: 'ok',
        answer: {
          text: 'That is Fernlynx, a small leaf cat.',
          cited: ['fernlynx'],
          model: 'qwen3:1.7b',
          inputTokens: 290,
          outputTokens: 29,
          latencyMs: 428
        }
      })
    });
    expect(screen.getByRole('link', { name: 'Fernlynx' })).toHaveAttribute('href', '/pokemon/fernlynx');
    expect(screen.getByText(/Cites only matches it was shown: fernlynx/)).toBeInTheDocument();
  });

  test('explains a dropped (ungrounded) answer and still lists the matches', () => {
    show({ status: 'done', q: 'leaf cat', result: result({ answerStatus: 'ungrounded' }) });
    expect(screen.getByText(/named a creature it was not shown/)).toBeInTheDocument();
    expect(screen.getByText('Server matches (2)')).toBeInTheDocument();
  });
});
