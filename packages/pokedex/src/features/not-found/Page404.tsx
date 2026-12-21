import React from 'react';
import { ButtonLink, PageState } from '../../shared/ui/kit';
import { useT } from '../../i18n';

const Page404: React.FC = () => {
  const t = useT();
  return (
    <div className="page not-found">
      <PageState
        title={t('notFound.title')}
        description={t('notFound.description')}
        action={<ButtonLink to="/">{t('common.backToExplore')}</ButtonLink>}
      />
    </div>
  );
};

export default Page404;
