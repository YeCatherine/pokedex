import React from 'react';
import { BUILD_ID } from '../../config';
import { useT } from '../../i18n';

/** The project's name: the same in every language, so it is not translated. */
const BRAND = 'Pokédex Mission';

const Footer: React.FC = () => {
  const t = useT();
  return (
    <footer className="app-footer">
      <a href="https://github.com/YeCatherine/pokedex">{BRAND}</a>
      <span>{t('footer.source')}</span>
      {BUILD_ID && <span className="app-build">{t('footer.build', { id: BUILD_ID })}</span>}
    </footer>
  );
};

export default Footer;
