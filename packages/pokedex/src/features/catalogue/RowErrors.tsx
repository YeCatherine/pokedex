import React from 'react';
import type { CatalogueInfo } from './types';

/** Every row the file could not use as it was, and what was done with it. */
const RowErrors: React.FC<{ info: CatalogueInfo }> = ({ info }) => {
  if (info.errorCount === 0) return null;
  const shown = info.errors.length;
  return (
    <section className="catalogue-errors" aria-labelledby="catalogue-errors-title">
      <h2 id="catalogue-errors-title">Rows with problems</h2>
      <p className="catalogue-muted">
        {info.skippedRows === 1 ? '1 row was' : `${info.skippedRows} rows were`} left out;{' '}
        {shown < info.errorCount
          ? `showing the first ${shown} of ${info.errorCount} problems.`
          : 'the others are in, as noted.'}
      </p>
      <table className="catalogue-table">
        <caption className="visually-hidden">Problems by row</caption>
        <thead>
          <tr>
            <th scope="col">Row</th>
            <th scope="col">Column</th>
            <th scope="col">Problem</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {info.errors.map((e, i) => (
            <tr key={`${e.row}-${e.column ?? ''}-${i}`}>
              <td>{e.row}</td>
              <td>{e.column ? <code>{e.column}</code> : '—'}</td>
              <td>{e.message}</td>
              <td>{e.action === 'skipped' ? 'Left out' : 'Kept'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

export default RowErrors;
