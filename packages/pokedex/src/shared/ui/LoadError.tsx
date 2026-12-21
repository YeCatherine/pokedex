import React from 'react';
import { Button, PageState } from './kit';
import { DataError } from '@pokedex/core';
import { useT } from '../../i18n';

interface LoadErrorProps {
  title: string;
  error: DataError;
  onRetry?: () => void;
}

/** A page that failed to load, with what went wrong and a retry. */
const LoadError: React.FC<LoadErrorProps> = ({ title, error, onRetry }) => {
  const t = useT();
  return (
    <div className="load-error" data-error-kind={error.kind}>
      <PageState
        tone="danger"
        title={title}
        description={t(`error.${error.kind}`)}
        action={
          onRetry && (
            <Button variant="secondary" onPress={onRetry}>
              {t('common.tryAgain')}
            </Button>
          )
        }
      />
    </div>
  );
};

export default LoadError;
