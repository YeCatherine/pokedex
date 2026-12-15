import React from 'react';
import { ButtonLink, EmptyState } from '../UI/kit';

const Page404: React.FC = () => (
  <div className="page not-found">
    <EmptyState
      level={1}
      title="Page Not Found"
      description="There is nothing at this address."
      action={<ButtonLink to="/">Back to Explore</ButtonLink>}
    />
  </div>
);

export default Page404;
