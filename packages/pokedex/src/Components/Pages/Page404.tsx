import React from 'react';
import { ButtonLink, PageState } from '../UI/kit';

const Page404: React.FC = () => (
  <div className="page not-found">
    <PageState
      title="Page Not Found"
      description="There is nothing at this address."
      action={<ButtonLink to="/">Back to Explore</ButtonLink>}
    />
  </div>
);

export default Page404;
