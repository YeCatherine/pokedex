import React from 'react';
import { NavLink } from 'react-router-dom';
import { ASK_AVAILABLE, CATALOGUE_AVAILABLE, DROPS_AVAILABLE, OPS_AVAILABLE } from '../../config';
import {
  AskIcon,
  CollectionIcon,
  CompareIcon,
  DataIcon,
  DescribeIcon,
  ExploreIcon,
  NearbyIcon,
  OpsIcon
} from './icons';

/** The app's sections, shared by the header and the mobile bottom bar. Ask needs the API adapter. */
export const SECTIONS = [
  { to: '/', label: 'Explore', icon: <ExploreIcon />, end: true },
  ...(ASK_AVAILABLE ? [{ to: '/ask', label: 'Ask', icon: <AskIcon />, end: false }] : []),
  { to: '/describe', label: 'Describe', icon: <DescribeIcon />, end: false },
  ...(DROPS_AVAILABLE ? [{ to: '/nearby', label: 'Nearby', icon: <NearbyIcon />, end: false }] : []),
  { to: '/collection', label: 'Collection', icon: <CollectionIcon />, end: false },
  { to: '/compare', label: 'Compare', icon: <CompareIcon />, end: false },
  ...(CATALOGUE_AVAILABLE ? [{ to: '/data', label: 'Your data', icon: <DataIcon />, end: false }] : []),
  ...(OPS_AVAILABLE ? [{ to: '/ops', label: 'Ops', icon: <OpsIcon />, end: false }] : [])
];

const NavItems: React.FC<{ className: string; withIcons?: boolean }> = ({ className, withIcons = false }) => (
  <ul className={className}>
    {SECTIONS.map((section) => (
      <li key={section.to}>
        <NavLink
          to={section.to}
          end={section.end}
          className="nav-item"
          // The bottom bar scrolls sideways when the sections do not fit, and
          // browsers do not scroll it to a focused tab (WCAG 2.4.11).
          onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
        >
          {withIcons && section.icon}
          <span>{section.label}</span>
        </NavLink>
      </li>
    ))}
  </ul>
);

export default NavItems;
