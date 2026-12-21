import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, ButtonLink } from '../../shared/ui/kit';
import { ArrowLeftIcon } from '../../shared/ui/icons';
import { useT } from '../../i18n';

/**
 * Back within the app. After in-app navigation it steps back through the
 * browser history (so the previous page comes back with its scroll position
 * and filters). On the first page of a visit (a deep link, key "default")
 * there is no in-app entry to return to, so it links to Explore instead of
 * sending the visitor off the site.
 */
const BackButton: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const t = useT();
  if (location.key === 'default') {
    return (
      <ButtonLink variant="ghost" size="sm" to="/" iconStart={<ArrowLeftIcon />} className="back-control">
        {t('common.backToExplore')}
      </ButtonLink>
    );
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      iconStart={<ArrowLeftIcon />}
      onPress={() => navigate(-1)}
      className="back-control"
    >
      {t('common.back')}
    </Button>
  );
};

export default BackButton;
