import React from 'react';
import { useI18n } from '../../i18n';
import type { CatalogueInfo } from './types';

/** Every row the file could not use as it was, and what was done with it. */
const RowErrors: React.FC<{ info: CatalogueInfo }> = ({ info }) => {
  const { t, plural } = useI18n();
  if (info.errorCount === 0) return null;
  const shown = info.errors.length;
  return (
    <section className="catalogue-errors" aria-labelledby="catalogue-errors-title">
      <h2 id="catalogue-errors-title">{t('rowErrors.title')}</h2>
      <p className="catalogue-muted">
        {plural('rowErrors.skipped', info.skippedRows)}{' '}
        {shown < info.errorCount ? t('rowErrors.first', { shown, total: info.errorCount }) : t('rowErrors.rest')}
      </p>
      <table className="catalogue-table">
        <caption className="visually-hidden">{t('rowErrors.caption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('rowErrors.row')}</th>
            <th scope="col">{t('rowErrors.column')}</th>
            <th scope="col">{t('rowErrors.problem')}</th>
            <th scope="col">{t('rowErrors.result')}</th>
          </tr>
        </thead>
        <tbody>
          {info.errors.map((e, i) => (
            <tr key={`${e.row}-${e.column ?? ''}-${i}`}>
              <td>{e.row}</td>
              <td>{e.column ? <code>{e.column}</code> : '—'}</td>
              {/* The server's own words about the row. */}
              <td lang="en">{e.message}</td>
              <td>{t(e.action === 'skipped' ? 'rowErrors.skippedRow' : 'rowErrors.kept')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

export default RowErrors;
