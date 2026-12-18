import React from 'react';
import { Button, PageState } from './kit';
import { DataError, describeDataError } from '../../Services/DataError';

interface LoadErrorProps {
  title: string;
  error: DataError;
  onRetry?: () => void;
}

/** A page that failed to load, with what went wrong and a retry. */
const LoadError: React.FC<LoadErrorProps> = ({ title, error, onRetry }) => (
  <div className="load-error" data-error-kind={error.kind}>
    <PageState
      tone="danger"
      title={title}
      description={describeDataError(error.kind)}
      action={
        onRetry && (
          <Button variant="secondary" onPress={onRetry}>
            Try again
          </Button>
        )
      }
    />
  </div>
);

export default LoadError;
