import React, { useState } from 'react';
import { BrowserRouter as Router } from 'react-router-dom';
import { MyGlobalContext } from '../../Services/Context';
import Header from './Header';
import Footer from './Footer';
import BottomNav from './BottomNav';
import ScrollMemory from './ScrollMemory';

type Props = {
  className?: string;
  children: React.ReactNode;
};

/** App shell: header, the routed page, footer and the mobile section bar. */
const Layout: React.FC<Props> = ({ className = '', children }) => {
  const [language, setLanguage] = useState<string>('en');

  return (
    <MyGlobalContext.Provider value={{ language, setLanguage }}>
      <Router basename={'/pokedex'}>
        <ScrollMemory/>
        <div className={`app-shell ${className}`.trim()}>
          <a className="skip-link" href="#main">Skip to content</a>
          <Header/>
          <main id="main" tabIndex={-1}>{children}</main>
          <Footer/>
          <BottomNav/>
        </div>
      </Router>
    </MyGlobalContext.Provider>
  );
};

export default Layout;
