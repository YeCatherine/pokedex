import React from 'react';
import { useT } from '../../i18n';
import { smartSearch } from './store';

/**
 * /ask and /describe: deep links into the Smart search popup, which opens
 * on its own over this page and keeps the question in the URL. The page
 * only matters if the popup is closed some other way than leaving it.
 */
const SmartSearchRoute: React.FC<{ mode: 'ask' | 'describe' }> = ({ mode }) => {
  const t = useT();
  return (
    <div className="page smart-route">
      <div className="page-heading">
        <h1>{t(mode === 'ask' ? 'smart.route.ask' : 'smart.route.describe')}</h1>
      </div>
      <p>
        <button
          type="button"
          className="forma-button"
          data-variant="primary"
          data-size="md"
          onClick={() => smartSearch.open({ mode })}
        >
          {t('smart.open')}
        </button>
      </p>
    </div>
  );
};

export default SmartSearchRoute;
