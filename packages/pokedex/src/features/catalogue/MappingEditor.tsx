import React, { useEffect, useState } from 'react';
import { Button } from '../../Components/UI/kit';
import { useT } from '../../i18n';
import { mappingOf, Role, roleLabel, ROLES, rolesOf } from './model';
import type { CatalogueInfo, CatalogueMapping } from './types';

/**
 * How each column was read, and a way to change it. Applying sends the same
 * file again with the edited mapping; without the file (after a reload) the
 * mapping is shown read-only.
 */
const MappingEditor: React.FC<{
  info: CatalogueInfo;
  canEdit: boolean;
  busy: boolean;
  onApply: (mapping: CatalogueMapping) => void;
}> = ({ info, canEdit, busy, onApply }) => {
  const t = useT();
  const [roles, setRoles] = useState(() => rolesOf(info.mapping, info.columns));
  const [problem, setProblem] = useState('');
  useEffect(() => {
    setRoles(rolesOf(info.mapping, info.columns));
    setProblem('');
  }, [info]);

  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    const next = mappingOf(roles, t);
    if ('problem' in next) {
      setProblem(next.problem);
      return;
    }
    setProblem('');
    onApply(next.mapping);
  };

  return (
    <section className="catalogue-mapping" aria-labelledby="catalogue-mapping-title">
      <h2 id="catalogue-mapping-title">{t('mapping.title')}</h2>
      <p className="catalogue-muted">
        {t(info.inferred ? 'mapping.inferred' : 'mapping.chosen')} {t('mapping.explain')}
      </p>
      <form onSubmit={apply} className="catalogue-mapping__form">
        <table className="catalogue-table">
          <caption className="visually-hidden">{t('mapping.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('mapping.column')}</th>
              <th scope="col">{t('mapping.role')}</th>
            </tr>
          </thead>
          <tbody>
            {info.columns.map((column) => (
              <tr key={column}>
                <th scope="row">
                  <code>{column}</code>
                </th>
                <td>
                  {canEdit ? (
                    <select
                      className="forma-input"
                      aria-label={t('mapping.roleOf', { column })}
                      value={roles[column]}
                      onChange={(e) => setRoles({ ...roles, [column]: e.target.value as Role })}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(r, t)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    roleLabel(roles[column], t)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {problem && (
          <p className="notice notice--warning" role="alert">
            {problem}
          </p>
        )}
        {canEdit ? (
          <Button variant="secondary" type="submit" disabled={busy}>
            {t('mapping.apply')}
          </Button>
        ) : (
          <p className="catalogue-muted">{t('mapping.readOnly')}</p>
        )}
      </form>
    </section>
  );
};

export default MappingEditor;
