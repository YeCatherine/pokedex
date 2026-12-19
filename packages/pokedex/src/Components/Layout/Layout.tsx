import React, { useState } from 'react';
import { BrowserRouter as Router } from 'react-router-dom';
import { MyGlobalContext } from '../../Services/Context';
import Header from './Header';
import Footer from './Footer';
import BottomNav from './BottomNav';
import ScrollMemory from './ScrollMemory';
import { OfflineBanner, ToastProvider } from '../UI/kit';
import UpdatePrompt from './UpdatePrompt';
import useSavedCollection from '../../offline/useSavedCollection';

const OFFLINE_MESSAGE = "You're offline. Your captured species are still available.";

type Props = {
  className?: string;
  children: React.ReactNode;
};

/** App shell: header, the routed page, footer and the mobile section bar. */
const Layout: React.FC<Props> = ({ className = '', children }) => {
  const [language, setLanguage] = useState<string>('en');
  useSavedCollection();

  return (
    <MyGlobalContext.Provider value={{ language, setLanguage }}>
      <ToastProvider>
        <UpdatePrompt />
        <Router basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <ScrollMemory />
          <div className={`app-shell ${className}`.trim()}>
            <a className="skip-link" href="#main">
              Skip to content
            </a>
            <Header />
            <OfflineBanner message={OFFLINE_MESSAGE} />
            <main id="main" tabIndex={-1}>
              {children}
            </main>
            <Footer />
            <BottomNav />
          </div>
        </Router>
      </ToastProvider>
    </MyGlobalContext.Provider>
  );
};

export default Layout;
