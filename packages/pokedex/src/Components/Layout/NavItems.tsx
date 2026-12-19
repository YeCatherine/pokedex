import React from 'react';
import { NavLink } from 'react-router-dom';
import { ASK_AVAILABLE, DROPS_AVAILABLE } from '../../config';
import { AskIcon, CollectionIcon, CompareIcon, DescribeIcon, ExploreIcon, NearbyIcon } from './icons';

/** The app's sections, shared by the header and the mobile bottom bar. Ask needs the API adapter. */
export const SECTIONS = [
  { to: '/', label: 'Explore', icon: <ExploreIcon />, end: true },
  ...(ASK_AVAILABLE ? [{ to: '/ask', label: 'Ask', icon: <AskIcon />, end: false }] : []),
  { to: '/describe', label: 'Describe', icon: <DescribeIcon />, end: false },
  ...(DROPS_AVAILABLE ? [{ to: '/nearby', label: 'Nearby', icon: <NearbyIcon />, end: false }] : []),
  { to: '/collection', label: 'Collection', icon: <CollectionIcon />, end: false },
  { to: '/compare', label: 'Compare', icon: <CompareIcon />, end: false }
];

const NavItems: React.FC<{ className: string; withIcons?: boolean }> = ({ className, withIcons = false }) => (
  <ul className={className}>
    {SECTIONS.map((section) => (
      <li key={section.to}>
        <NavLink to={section.to} end={section.end} className="nav-item">
          {withIcons && section.icon}
          <span>{section.label}</span>
        </NavLink>
      </li>
    ))}
  </ul>
);

export default NavItems;
