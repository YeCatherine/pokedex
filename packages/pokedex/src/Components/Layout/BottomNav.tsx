import React from 'react';
import NavItems from './NavItems';

/** Section tabs along the bottom edge on small screens. */
const BottomNav: React.FC = () => (
  <nav aria-label="Sections" className="bottom-nav">
    <NavItems className="bottom-nav__list" withIcons />
  </nav>
);

export default BottomNav;
