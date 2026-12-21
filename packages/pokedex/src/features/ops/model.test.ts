import { describe, expect, test } from 'vitest';
import { createTranslator, DICTIONARIES } from '../../i18n/translate';
import { countRows, formatMs, formatRate, formatUsd, health, isEmpty, label, latencyRow, NOT_MEASURED } from './model';
import { summary } from './fixtures';

describe('ops formatting', () => {
  test('latency reads with its unit, and a missing value says so', () => {
    expect(formatMs(0.42)).toBe('0.4 ms');
    expect(formatMs(412.3)).toBe('412 ms');
    expect(formatMs(1234)).toBe('1.23 s');
    expect(formatMs(null)).toBe(NOT_MEASURED);
  });

  test('rates are percentages, and null is not zero', () => {
    expect(formatRate(0.3333)).toBe('33.3%');
    expect(formatRate(0)).toBe('0%');
    expect(formatRate(1)).toBe('100%');
    expect(formatRate(null)).toBe(NOT_MEASURED);
  });

  test('cost is dollars, with small amounts kept visible', () => {
    expect(formatUsd(0)).toBe('$0');
    expect(formatUsd(0.000225)).toBe('$0.000225');
    expect(formatUsd(1.5)).toBe('$1.50');
    expect(formatUsd(null)).toBe(NOT_MEASURED);
  });

  test('a latency row has a readable stage name', () => {
    expect(latencyRow('firstToken', { count: 3, p50: 420, p95: 1310 })).toEqual({
      key: 'firstToken',
      label: 'First words of the answer',
      count: 3,
      p50: '420 ms',
      p95: '1.31 s'
    });
  });

  test('the agent route has a readable name, in every language', () => {
    expect(label('agent')).toBe('Agent (streamed)');
    const de = createTranslator('de', DICTIONARIES.de);
    expect(label('agent', de)).toBe(DICTIONARIES.de['ops.label.agent']);
    expect(label('agent', de)).not.toBe('agent');
  });

  test('count rows are largest first', () => {
    expect(countRows({ facts: 1, model: 3 }).map((r) => r.label)).toEqual(['Model', 'Facts (no model)']);
  });
});

describe('health line', () => {
  test('says the AI answers normally when errors and fallbacks are low', () => {
    const s = summary();
    s.search.summary!.answers.fallbackRate = 0.1;
    expect(health(s)).toEqual({ tone: 'ok', text: 'Answering normally.' });
  });

  test('warns when a quarter of the answers fell back to the facts', () => {
    expect(health(summary())).toEqual({
      tone: 'warning',
      text: 'Answering, with 0% errors and 25% fallbacks to the facts.'
    });
  });

  test('is critical when the service does not answer or errors are high', () => {
    expect(health(summary({ search: { status: 'unavailable', summary: null } })).tone).toBe('critical');
    const s = summary();
    s.search.summary!.errors.rate = 0.2;
    expect(health(s)).toEqual({ tone: 'critical', text: '20% of requests failed.' });
  });

  test('is neutral without search or before any question', () => {
    expect(health(summary({ search: { status: 'not-configured', summary: null } })).tone).toBe('neutral');
    const s = summary();
    s.search.summary!.requests.total = 0;
    expect(health(s).text).toBe('Search is up; no questions asked yet.');
  });

  test('is empty only when neither the API nor search saw a request', () => {
    expect(isEmpty(summary())).toBe(false);
    const s = summary({ search: { status: 'ok', summary: null } });
    s.api.requests.total = 0;
    expect(isEmpty(s)).toBe(true);
  });
});
