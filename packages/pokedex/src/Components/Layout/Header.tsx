import React from 'react';
import { Link } from 'react-router-dom';
import LanguageSwitcher from '../UI/LanguageSwitcher';
import ThemeToggle from '../../theme/ThemeToggle';
import NavItems from './NavItems';
import { LOGO_URL } from '../../config';

const Header: React.FC = () => (
  <header className="app-header">
    <div className="app-header__inner">
      <Link to="/" className="brand">
        <img alt="Pokédex home" className="class-logo" src={LOGO_URL} width={160} height={40} />
      </Link>
      <nav aria-label="Main" className="app-header__nav">
        <NavItems className="nav-list" />
      </nav>
      <div className="app-header__tools">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
    </div>
  </header>
);

export default Header;
