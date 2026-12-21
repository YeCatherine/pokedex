import React from 'react';
import NavItems from './NavItems';
import SmartSearchButton from '../../features/smart-search/SmartSearchButton';
import { useT } from '../../i18n';

/** Section tabs along the bottom edge on small screens, with Smart search next to Explore. */
const BottomNav: React.FC = () => {
  const t = useT();
  return (
    <nav aria-label={t('shell.sectionsNav')} className="bottom-nav">
      <NavItems className="bottom-nav__list" withIcons afterFirst={<SmartSearchButton variant="bar" />} />
    </nav>
  );
};

export default BottomNav;
