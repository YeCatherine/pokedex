import React from 'react';
import { NavLink } from 'react-router';
import { CAMERA_AVAILABLE, CATALOGUE_AVAILABLE, DROPS_AVAILABLE, OPS_AVAILABLE } from '../../config';
import { CollectionIcon, CompareIcon, DataIcon, ExploreIcon, NearbyIcon, OpsIcon } from '../ui/icons';
import { navLabel, navLabelEn, useT, type NavKey } from '../../i18n';
import CameraIcon from '../../features/camera/CameraIcon';

/** A section: its route, its i18n key and its English label (for code without a translator). */
type Section = { to: string; key: NavKey; label: string; icon: React.ReactNode; end: boolean };

const section = (to: string, key: NavKey, icon: React.ReactNode, end = false): Section => ({
  to,
  key,
  label: navLabelEn(key),
  icon,
  end
});

/**
 * The app's sections, shared by the header and the mobile bottom bar. Ask and
 * Describe live in Smart search (the toolbar's search action); /ask and
 * /describe stay as deep links into it.
 */
export const SECTIONS: Section[] = [
  section('/', 'explore', <ExploreIcon />, true),
  ...(DROPS_AVAILABLE ? [section('/nearby', 'nearby', <NearbyIcon />)] : []),
  section('/collection', 'collection', <CollectionIcon />),
  section('/compare', 'compare', <CompareIcon />),
  ...(CAMERA_AVAILABLE ? [section('/camera', 'camera', <CameraIcon />)] : []),
  ...(CATALOGUE_AVAILABLE ? [section('/data', 'data', <DataIcon />)] : []),
  ...(OPS_AVAILABLE ? [section('/ops', 'ops', <OpsIcon />)] : [])
];

const NavItems: React.FC<{ className: string; withIcons?: boolean; afterFirst?: React.ReactNode }> = ({
  className,
  withIcons = false,
  afterFirst
}) => {
  const t = useT();
  return (
    <ul className={className}>
      {SECTIONS.map((item, i) => (
        <React.Fragment key={item.to}>
          <li>
            <NavLink
              to={item.to}
              end={item.end}
              className="nav-item"
              // The bottom bar scrolls sideways when the sections do not fit, and
              // browsers do not scroll it to a focused tab (WCAG 2.4.11).
              onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
            >
              {withIcons && item.icon}
              <span>{t(navLabel(item.key))}</span>
            </NavLink>
          </li>
          {i === 0 && afterFirst && <li>{afterFirst}</li>}
        </React.Fragment>
      ))}
    </ul>
  );
};

export default NavItems;
