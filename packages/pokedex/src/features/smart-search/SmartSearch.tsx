import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ASK_EXAMPLES } from '@pokedex/core';
import { ASK_AVAILABLE, DESKTOP, GRAPHQL_URL } from '../../config';
import { AgentIcon, AskIcon, CloseIcon, DescribeIcon, SearchIcon } from '../../Components/Layout/icons';
import { clearRefine } from '../ask/refine';
import DescribePanel, { DESCRIBE_EXAMPLES } from '../describe/DescribePanel';
import AskPanel from './ask/AskPanel';
import AgentPanel from './agent/AgentPanel';
import FindPanel from './find/FindPanel';
import { buildOptions, findStatus, type FindOption } from './find/options';
import { SERVER_FIND, useLocalFind, useServerFind } from './find/useFind';
import SmartDialog from './SmartDialog';
import { smartSearch, useSmartSearchState, type SmartMode } from './store';
import { useSmartSearchShortcuts } from './shortcuts';
import { useI18n, type MessageKey } from '../../i18n';
import './smart-search.css';

/** The routes that are deep links into the popup. */
const ROUTE_MODES: Record<string, SmartMode> = { '/ask': 'ask', '/describe': 'describe' };

const MODES: SmartMode[] = ['find', 'ask', 'describe', 'agent'];

const MODE_LABEL: Record<SmartMode, MessageKey> = {
  find: 'smart.mode.find',
  ask: 'smart.mode.ask',
  describe: 'smart.mode.describe',
  agent: 'smart.mode.agent'
};
const MODE_ICON: Record<SmartMode, React.ReactNode> = {
  find: <SearchIcon />,
  ask: <AskIcon />,
  describe: <DescribeIcon />,
  agent: <AgentIcon />
};
const FIELD_LABEL: Record<SmartMode, MessageKey> = {
  find: 'smart.field.find',
  ask: 'smart.field.ask',
  describe: 'smart.field.describe',
  agent: 'smart.field.agent'
};
const PLACEHOLDER: Record<SmartMode, MessageKey> = {
  find: 'smart.placeholder.find',
  ask: 'smart.placeholder.ask',
  describe: 'smart.placeholder.describe',
  agent: 'smart.placeholder.agent'
};
const SUBMIT_LABEL: Record<Exclude<SmartMode, 'find'>, MessageKey> = {
  ask: 'smart.submit.ask',
  describe: 'smart.submit.describe',
  agent: 'smart.submit.agent'
};
/** Example tasks stay in English: they are what the search service understands best. */
const AGENT_EXAMPLES = ['Compare the fastest water and fire types', 'Which grass types evolve with an item?'];

/** The agent needs the API on the web; the desktop engine has no tools to call. */
const AGENT_AVAILABLE = !DESKTOP && Boolean(GRAPHQL_URL);

const Unavailable: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="smart-unavailable" role="note">
    <p className="smart-unavailable__title">{title}</p>
    <p>{children}</p>
  </div>
);

/**
 * Smart search: one popup for finding a species (instant, on this device,
 * plus the search service when there is one), asking a grounded question,
 * describing a creature by its looks, and, when the API offers it, running
 * the tool-using agent. Opens from the toolbar, ⌘K / Ctrl+K and "/", the
 * /ask and /describe deep links (bound to the URL) and ?smart=<query>
 * (Ask when the build has the service, else Find).
 */
const SmartSearch: React.FC = () => {
  const store = useSmartSearchState();
  const i18n = useI18n();
  const { t } = i18n;
  const location = useLocation();
  const navigate = useNavigate();
  const [urlParams, setUrlParams] = useSearchParams();
  const routeMode = ROUTE_MODES[location.pathname] ?? null;
  const smartParam = urlParams.get('smart');
  const mode = MODES.includes(store.mode) ? store.mode : 'find';

  const [localParams, setLocalParams] = useState(() => new URLSearchParams());
  const [agentQ, setAgentQ] = useState('');
  const [draft, setDraft] = useState('');
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(true);
  // Set while the popup itself moves between the deep-link routes.
  const switching = useRef(false);

  // On /ask and /describe the popup reads and writes the URL; elsewhere it keeps its own state.
  const bound = routeMode !== null && routeMode === mode;
  const params = bound ? urlParams : localParams;
  const setParams = useCallback(
    (next: URLSearchParams) => (bound ? setUrlParams(next) : setLocalParams(next)),
    [bound, setUrlParams]
  );
  const submitted = mode === 'agent' ? agentQ : (params.get('q') ?? '');

  useSmartSearchShortcuts(useCallback(() => smartSearch.open({ mode: 'find' }), []));

  // Deep links open the popup. Any other move to a new page (a match or a
  // source followed, Back) closes it, and the new page keeps focus.
  const lastPath = useRef<string | null>(null);
  useEffect(() => {
    const before = lastPath.current;
    lastPath.current = location.pathname;
    if (switching.current) switching.current = false;
    else if (routeMode)
      smartSearch.open({ mode: routeMode, query: new URLSearchParams(location.search).get('q') ?? '' });
    else if (before !== null && smartSearch.get().open) {
      restoreFocus.current = false;
      smartSearch.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of page opens or closes it
  }, [location.pathname]);

  const lastSmart = useRef<string | null>(null);
  useEffect(() => {
    const before = lastSmart.current;
    lastSmart.current = smartParam;
    // "Ask AI" on Explore hands its query here: an answer when the build can ask, else Find.
    if (smartParam !== null && smartParam !== before)
      smartSearch.open({ mode: ASK_AVAILABLE ? 'ask' : 'find', query: smartParam });
    else if (smartParam === null && before !== null) smartSearch.close();
  }, [smartParam]);

  // Every opening starts from the query it was opened with. A layout effect,
  // so it lands before the first paint: text typed into the fresh field is never reset.
  useLayoutEffect(() => {
    if (!store.open) return;
    setDraft(store.query);
    setActive(-1);
    const asked = store.query && (store.mode === 'ask' || store.mode === 'describe');
    setLocalParams(new URLSearchParams(asked ? { q: store.query } : {}));
    setAgentQ(store.mode === 'agent' ? store.query : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new session, not every state change
  }, [store.session]);

  // The field follows the submitted question when it changes from outside (back/forward, an example).
  useEffect(() => {
    if (mode === 'ask' || mode === 'describe') setDraft(submitted);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the question only
  }, [submitted]);

  // Find: instant local results, the search service when there is one.
  const findQuery = mode === 'find' && store.open ? draft : '';
  const local = useLocalFind(findQuery);
  const server = useServerFind(findQuery);
  const actions = useMemo(() => [...(ASK_AVAILABLE ? (['ask'] as const) : []), 'describe' as const], []);
  const options = useMemo(
    () => buildOptions(findQuery, local.groups, server, actions, i18n),
    [findQuery, local.groups, server, actions, i18n]
  );
  useEffect(() => setActive(-1), [findQuery]);

  const baseId = useId();
  const titleId = `${baseId}-title`;
  const hintId = `${baseId}-hint`;
  const listboxId = `${baseId}-results`;
  const panelId = `${baseId}-panel`;
  const tabId = (m: SmartMode) => `${baseId}-tab-${m}`;
  const optionId = (option: FindOption) => `${listboxId}-${option.id}`;

  const dismiss = () => {
    smartSearch.close();
    if (routeMode) navigate('/');
    else if (smartParam !== null) {
      const next = new URLSearchParams(urlParams);
      next.delete('smart');
      setUrlParams(next, { replace: true });
    }
  };

  /** A result was chosen: go there; the new page keeps focus. */
  const follow = (to: string) => {
    restoreFocus.current = false;
    smartSearch.close();
    navigate(to);
  };

  /** Runs `query` in `target` mode (the field's text by default). */
  const run = (target: SmartMode, query: string) => {
    const q = query.trim();
    const writes = (next: URLSearchParams) => (routeMode === target ? setUrlParams(next) : setLocalParams(next));
    if (target === 'ask') writes(clearRefine(new URLSearchParams({ q })));
    if (target === 'describe') writes(new URLSearchParams(q ? { q } : {}));
    if (target === 'agent') setAgentQ(q);
  };

  const switchMode = (next: SmartMode, carry = draft) => {
    if (next === mode) return;
    const q = carry.trim();
    if (routeMode) {
      // From a deep link: Ask and Describe keep their own URL (which carries the
      // question); Find and Agent leave it for the Explore page.
      switching.current = true;
      if (ROUTE_MODES[`/${next}`]) navigate(`/${next}${q ? `?q=${encodeURIComponent(q)}` : ''}`, { replace: true });
      else {
        navigate('/', { replace: true });
        if (next === 'agent') setAgentQ(q);
      }
    } else if (next !== 'find' && q) run(next, q);
    smartSearch.setMode(next);
    setDraft(carry);
  };

  const choose = (option: FindOption | undefined) => {
    if (!option) return;
    if (option.group === 'actions') switchMode(option.action);
    else follow(`/pokemon/${option.name}`);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === 'find') {
      choose(options[active >= 0 ? active : 0]);
      return;
    }
    if (!draft.trim()) {
      input.current?.focus();
      return;
    }
    run(mode, draft);
  };

  const onFieldKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (mode !== 'find' || !options.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i < 0 ? (step > 0 ? 0 : options.length - 1) : (i + step + options.length) % options.length));
    }
  };

  const onTabKeyDown = (event: React.KeyboardEvent) => {
    const index = MODES.indexOf(mode);
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % MODES.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + MODES.length) % MODES.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = MODES.length - 1;
    if (next === null) return;
    event.preventDefault();
    switchMode(MODES[next]);
    document.getElementById(tabId(MODES[next]))?.focus();
  };

  const examples = (list: readonly string[]) => (
    <>
      {t('smart.try')}{' '}
      {list.map((example, i) => (
        <React.Fragment key={example}>
          {i > 0 && t('answer.list')}
          {/* Example queries stay English: the search reads English. */}
          <button
            type="button"
            lang="en"
            className="smart-example"
            onClick={() => {
              setDraft(example);
              run(mode, example);
              input.current?.focus();
            }}
          >
            {example}
          </button>
        </React.Fragment>
      ))}
    </>
  );

  const unavailable = (mode === 'ask' && !ASK_AVAILABLE) || (mode === 'agent' && !AGENT_AVAILABLE);
  const findStatusText = mode === 'find' ? findStatus(findQuery, options, local.ready, i18n) : '';
  const activeOption = mode === 'find' && active >= 0 ? options[active] : undefined;

  return (
    <SmartDialog
      open={store.open}
      onDismiss={dismiss}
      labelledBy={titleId}
      initialFocus={input}
      restoreFocus={restoreFocus}
    >
      <h2 id={titleId} className="visually-hidden">
        {t('smart.title')}
      </h2>
      <form role="search" className="smart-field" onSubmit={submit} aria-labelledby={titleId}>
        <span className="smart-field__icon" aria-hidden="true">
          {MODE_ICON[mode]}
        </span>
        <label htmlFor={`${baseId}-q`} className="visually-hidden">
          {t(FIELD_LABEL[mode])}
        </label>
        <input
          ref={input}
          id={`${baseId}-q`}
          className="smart-field__input"
          type="search"
          name="q"
          value={draft}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          placeholder={t(PLACEHOLDER[mode])}
          aria-describedby={hintId}
          {...(mode === 'find'
            ? {
                role: 'combobox',
                'aria-autocomplete': 'list' as const,
                'aria-expanded': options.length > 0,
                'aria-controls': listboxId,
                'aria-activedescendant': activeOption ? optionId(activeOption) : undefined
              }
            : {})}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onFieldKeyDown}
        />
        {mode !== 'find' && (
          <button type="submit" className="forma-button smart-field__submit" data-variant="primary" data-size="md">
            {t(SUBMIT_LABEL[mode])}
          </button>
        )}
        <button type="button" className="smart-close forma-focusable" aria-label={t('smart.close')} onClick={dismiss}>
          <span className="smart-close__key" data-key={t('smart.footer.esc')} aria-hidden="true" />
          <CloseIcon />
        </button>
      </form>

      <div role="tablist" aria-label={t('smart.modes')} className="smart-modes">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            id={tabId(m)}
            aria-selected={m === mode}
            aria-controls={panelId}
            tabIndex={m === mode ? 0 : -1}
            className="smart-mode forma-focusable"
            onClick={() => switchMode(m)}
            onKeyDown={onTabKeyDown}
          >
            <span aria-hidden="true">{MODE_ICON[m]}</span>
            {t(MODE_LABEL[m])}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={panelId} aria-labelledby={tabId(mode)} className="smart-panel">
        <p id={hintId} className="smart-hint">
          {mode === 'find' && t('smart.hint.find')}
          {mode === 'ask' && ASK_AVAILABLE && examples(ASK_EXAMPLES)}
          {mode === 'describe' && (
            <>
              {t('smart.hint.describe')} {examples(DESCRIBE_EXAMPLES)}
            </>
          )}
          {mode === 'agent' && AGENT_AVAILABLE && (
            <>
              {t('smart.hint.agent')} {examples(AGENT_EXAMPLES)}
            </>
          )}
        </p>

        {mode === 'find' && (
          <>
            <p className="ask-status" role="status" aria-live="polite">
              {findStatusText}
            </p>
            {local.failed && (
              <p className="notice notice--warning" role="alert">
                {t('smart.localFailed')}
                {SERVER_FIND ? ` ${t('smart.localFailedServer')}` : ''}
              </p>
            )}
            <FindPanel
              listboxId={listboxId}
              options={options}
              active={active}
              onActivate={setActive}
              onChoose={choose}
              optionId={optionId}
            />
          </>
        )}
        {mode === 'ask' &&
          (unavailable ? (
            <Unavailable title={t('smart.askUnavailable.title')}>{t('smart.askUnavailable.body')}</Unavailable>
          ) : (
            <AskPanel params={params} setParams={setParams} />
          ))}
        {mode === 'describe' && <DescribePanel q={submitted} />}
        {mode === 'agent' &&
          (unavailable ? (
            <Unavailable title={t('smart.agentUnavailable.title')}>{t('smart.agentUnavailable.body')}</Unavailable>
          ) : (
            <AgentPanel q={submitted} />
          ))}
      </div>

      <p className="smart-footer" aria-hidden="true">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> {t('smart.footer.move')}
        </span>
        <span>
          <kbd>↵</kbd> {t('smart.footer.open')}
        </span>
        <span>
          <kbd>{t('smart.footer.esc')}</kbd> {t('smart.footer.close')}
        </span>
      </p>
    </SmartDialog>
  );
};

export default SmartSearch;
