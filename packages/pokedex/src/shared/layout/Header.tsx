import React from 'react';
import { Link } from 'react-router-dom';
import LanguageSwitcher from '../../i18n/LanguageSwitcher';
import NavItems from './NavItems';
import { LOGO_URL } from '../../config';
import { useT } from '../../i18n';
import SmartSearchButton from '../../features/smart-search/SmartSearchButton';
import MoreMenu from '../../features/smart-search/MoreMenu';

const Header: React.FC = () => {
  const t = useT();
  return (
    <header className="app-header">
      <div className="app-header__inner">
        <Link to="/" className="brand">
          <img alt={t('shell.home')} className="class-logo" src={LOGO_URL} width={160} height={40} />
        </Link>
        <nav aria-label={t('shell.mainNav')} className="app-header__nav">
          <NavItems className="nav-list" />
        </nav>
        {/* Smart search, then ⋮ More options with the language and the theme. */}
        <div className="app-header__tools">
          <SmartSearchButton />
          <MoreMenu language={<LanguageSwitcher />} />
        </div>
      </div>
    </header>
  );
};

export default Header;
