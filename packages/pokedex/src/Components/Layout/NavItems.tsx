import React from 'react';
import { NavLink } from 'react-router-dom';
import { CollectionIcon, CompareIcon, ExploreIcon } from './icons';

/** The app's sections, shared by the header and the mobile bottom bar. */
export const SECTIONS = [
  { to: '/', label: 'Explore', icon: <ExploreIcon />, end: true },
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
