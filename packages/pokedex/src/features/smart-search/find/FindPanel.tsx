import React from 'react';
import { SPRITE_BASE_URL } from '../../../config';
import { AskIcon, DescribeIcon } from '../../../Components/Layout/icons';
import { FindGroupId, FindOption, GROUP_LABEL } from './options';
import { useT } from '../../../i18n';

type Props = {
  listboxId: string;
  options: FindOption[];
  active: number;
  onActivate: (index: number) => void;
  onChoose: (option: FindOption) => void;
  optionId: (option: FindOption) => string;
};

const GROUPS: FindGroupId[] = ['species', 'looks', 'server', 'actions'];

/** Find mode's grouped results: a listbox the field drives with aria-activedescendant. */
const FindPanel: React.FC<Props> = ({ listboxId, options, active, onActivate, onChoose, optionId }) => {
  const t = useT();
  if (!options.length) return null;
  return (
    <div role="listbox" id={listboxId} aria-label={t('smart.results')} className="smart-results">
      {GROUPS.map((group) => {
        const items = options.filter((o) => o.group === group);
        if (!items.length) return null;
        const headerId = `${listboxId}-${group}`;
        return (
          <ul key={group} role="group" aria-labelledby={headerId} className="smart-group">
            <li role="presentation" id={headerId} className="smart-group__label">
              {t(GROUP_LABEL[group])}
            </li>
            {items.map((option) => {
              const index = options.indexOf(option);
              const selected = index === active;
              return (
                // The field drives the options with aria-activedescendant (arrows, Enter); a click also chooses.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                <li
                  key={option.id}
                  id={optionId(option)}
                  role="option"
                  aria-selected={selected}
                  className="smart-option"
                  data-active={selected || undefined}
                  onMouseMove={() => !selected && onActivate(index)}
                  // Keep focus in the field; a click chooses.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onChoose(option)}
                >
                  {option.group === 'actions' ? (
                    <>
                      <span className="smart-option__icon" aria-hidden="true">
                        {option.action === 'ask' ? <AskIcon /> : <DescribeIcon />}
                      </span>
                      <span className="smart-option__name smart-option__name--action">{option.label}</span>
                    </>
                  ) : (
                    <>
                      {option.spriteId != null ? (
                        <img
                          className="smart-option__img"
                          src={`${SPRITE_BASE_URL}/${option.spriteId}.png`}
                          alt=""
                          width={40}
                          height={40}
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span className="smart-option__icon" aria-hidden="true" />
                      )}
                      <span className="smart-option__text">
                        <span className="smart-option__name">{option.name}</span>
                        {option.detail && <span className="smart-option__detail">{option.detail}</span>}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        );
      })}
    </div>
  );
};

export default FindPanel;
