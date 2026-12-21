import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../Components/UI/kit';
import { useI18n } from '../../../i18n';
import { useAgentStream } from './useAgentStream';
import { finalNote, stepStatus, stepSummary } from './agentModel';

/** Agent mode: the plan, each tool step as it runs, then the streamed, grounded answer, with Stop. */
const AgentPanel: React.FC<{ q: string }> = ({ q }) => {
  const i18n = useI18n();
  const { t } = i18n;
  const { state, error, announcement, stop } = useAgentStream(q);
  const note = useRef<HTMLParagraphElement>(null);
  const stopped = Boolean(state?.stopped);
  // The Stop button goes away when pressed: keep keyboard focus on the result.
  useEffect(() => {
    if (stopped) note.current?.focus();
  }, [stopped]);
  const answer = state?.final?.answer ?? null;
  const why = state ? finalNote(state, t) : null;

  return (
    <div className="smart-panel__body agent-panel">
      <p className="ask-status" role="status" aria-live="polite">
        {announcement}
      </p>
      {error && (
        <p className="notice notice--warning" role="alert">
          {error}
        </p>
      )}
      {state?.plan && state.plan.steps.length > 0 && (
        <section aria-labelledby="agent-plan-title" className="agent-plan">
          <h3 id="agent-plan-title">{t('agent.plan')}</h3>
          <ol>
            {state.plan.steps.map((step, i) => (
              <li key={`${i}-${step.tool}`}>
                <span className="agent-step__tool">{step.tool}</span> <span lang="en">{step.why}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {state && state.steps.length > 0 && (
        <ol className="agent-steps" aria-label={t('agent.steps')}>
          {state.steps.map((step) => (
            <li key={step.id} className="agent-step" data-status={step.status}>
              <span className="agent-step__status">{stepStatus(step, t)}</span>
              <span className="agent-step__tool">{step.tool}</span>
              {stepSummary(step, i18n) && (
                <span className="agent-step__summary" lang={step.result?.ok === false ? 'en' : undefined}>
                  {stepSummary(step, i18n)}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {state?.streaming && (
        <section className="ask-answer ask-answer--draft" aria-labelledby="agent-answer-title" aria-busy="true">
          <h3 id="agent-answer-title">{t('answer.title')}</h3>
          <p className="ask-answer__text" lang={state.draft ? 'en' : undefined}>
            {state.draft || t('agent.working')}
            <span className="ask-answer__caret" aria-hidden="true" />
          </p>
          <p className="ask-answer__meta">{t('agent.draftNote')}</p>
          <Button variant="secondary" size="sm" onPress={stop}>
            {t('answer.stop')}
          </Button>
        </section>
      )}
      {stopped && (
        <p ref={note} tabIndex={-1} className="ask-answer__note">
          {t('agent.stoppedNote')}
        </p>
      )}
      {!stopped && why && (
        <p className="ask-answer__note" lang={state?.final?.refusal ? 'en' : undefined}>
          {why}
        </p>
      )}
      {state && !state.streaming && answer && (
        <section className="ask-answer" aria-labelledby="agent-answer-title">
          <h3 id="agent-answer-title">{t('answer.title')}</h3>
          <p className="ask-answer__text" lang="en">
            {answer.text}
          </p>
          <p className="ask-answer__meta">
            {answer.source === 'model'
              ? t('agent.byModel', { model: answer.model ?? t('agent.aLocalModel') })
              : t('agent.fromTools')}
          </p>
          {answer.cited.length > 0 && (
            <p className="ask-answer__sources">
              {t('answer.sources')}{' '}
              {answer.cited.map((name, i) => (
                <React.Fragment key={name}>
                  {i > 0 && t('answer.list')}
                  <Link to={`/pokemon/${name}`}>{name}</Link>
                </React.Fragment>
              ))}
            </p>
          )}
        </section>
      )}
    </div>
  );
};

export default AgentPanel;
