import React, { useEffect, useState } from 'react';
import { Button } from '../../Components/UI/kit';
import { mappingOf, Role, ROLE_LABELS, rolesOf } from './model';
import type { CatalogueInfo, CatalogueMapping } from './types';

const ROLES = Object.keys(ROLE_LABELS) as Role[];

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
  const [roles, setRoles] = useState(() => rolesOf(info.mapping, info.columns));
  const [problem, setProblem] = useState('');
  useEffect(() => {
    setRoles(rolesOf(info.mapping, info.columns));
    setProblem('');
  }, [info]);

  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    const next = mappingOf(roles);
    if ('problem' in next) {
      setProblem(next.problem);
      return;
    }
    setProblem('');
    onApply(next.mapping);
  };

  return (
    <section className="catalogue-mapping" aria-labelledby="catalogue-mapping-title">
      <h2 id="catalogue-mapping-title">How the columns were read</h2>
      <p className="catalogue-muted">
        {info.inferred ? 'Read automatically from the column names and values.' : 'The mapping you chose.'} Name is what
        answers cite; searchable text and categories are searched; numbers and categories can filter (“under 200”,
        “tents”); the id must be unique.
      </p>
      <form onSubmit={apply} className="catalogue-mapping__form">
        <table className="catalogue-table">
          <caption className="visually-hidden">Column roles</caption>
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Role</th>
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
                      aria-label={`Role of column ${column}`}
                      value={roles[column]}
                      onChange={(e) => setRoles({ ...roles, [column]: e.target.value as Role })}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    ROLE_LABELS[roles[column]]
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
            Apply mapping
          </Button>
        ) : (
          <p className="catalogue-muted">Upload the file again to change how its columns are read.</p>
        )}
      </form>
    </section>
  );
};

export default MappingEditor;
