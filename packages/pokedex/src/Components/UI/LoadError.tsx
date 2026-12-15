import React from 'react';
import { Alert, Button } from 'react-bootstrap';
import { DataError, describeDataError } from '../../Services/DataError';

interface LoadErrorProps {
  title: string;
  error: DataError;
  onRetry?: () => void;
}

/** A page section that failed to load, with what went wrong and a retry. */
const LoadError: React.FC<LoadErrorProps> = ({ title, error, onRetry }) => (
  <Alert variant="danger" className="load-error" data-error-kind={error.kind}>
    <h1 className="h4">{title}</h1>
    <p>{describeDataError(error.kind)}</p>
    {onRetry && (
      <Button variant="outline-danger" onClick={onRetry}>
        Try again
      </Button>
    )}
  </Alert>
);

export default LoadError;
