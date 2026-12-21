import React from 'react';
import { BrowserRouter as Router } from 'react-router-dom';
import Header from './Header';
import Footer from './Footer';
import BottomNav from './BottomNav';
import ScrollMemory from './ScrollMemory';
import { OfflineBanner, ToastProvider } from '../ui/kit';
import UpdatePrompt from './UpdatePrompt';
import useSavedCollection from '../../offline/useSavedCollection';
import { I18nProvider, useI18n } from '../../i18n';

type Props = {
  className?: string;
  /** Shown under the header on every page, inside the router (the static demo's note and tour). */
  notice?: React.ReactNode;
  children: React.ReactNode;
};

/** App shell: header, the routed page, footer and the mobile section bar. */
const Shell: React.FC<Props> = ({ className = '', notice, children }) => {
  const { t } = useI18n();
  useSavedCollection();

  return (
    <ToastProvider>
      <UpdatePrompt />
      <Router basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <ScrollMemory />
        <div className={`app-shell ${className}`.trim()}>
          <a className="skip-link" href="#main">
            {t('shell.skipToContent')}
          </a>
          <Header />
          <OfflineBanner message={t('shell.offline')} />
          {notice}
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <Footer />
          <BottomNav />
        </div>
      </Router>
    </ToastProvider>
  );
};

/** The language (I18nProvider) wraps everything, the toasts included. */
const Layout: React.FC<Props> = (props) => (
  <I18nProvider>
    <Shell {...props} />
  </I18nProvider>
);

export default Layout;
