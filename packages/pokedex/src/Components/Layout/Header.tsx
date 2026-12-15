import React from 'react';
import LanguageSwitcher from '../UI/LanguageSwitcher';
import { Link } from 'react-router-dom';
import { Image } from 'react-bootstrap';
import { LOGO_URL } from '../../config';

const Header: React.FC = () => {
  return (
    <nav
      className="navbar navbar-expand-md navbar-light bg-opacity-25 bg-dark fixed-top">
      <Link to={'/'}
            className="navbar-brand col-sm-3 col-md-2 mr-0 align-items-center">
        <Image alt="Homepage" className="class-logo"
               src={LOGO_URL}
        />
      </Link>
      <LanguageSwitcher/>
    </nav>
  );
};
export default Header;
