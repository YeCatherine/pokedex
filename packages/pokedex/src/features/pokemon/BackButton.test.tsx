import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import BackButton from './BackButton';

const ListPage = () => {
  const navigate = useNavigate();
  return (
    <>
      <h1>List</h1>
      <button type="button" onClick={() => navigate('/pokemon/x')}>
        open
      </button>
    </>
  );
};

describe('BackButton', () => {
  test('steps back through history after in-app navigation', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<ListPage />} />
          <Route
            path="/pokemon/:name"
            element={
              <>
                <h1>Detail</h1>
                <BackButton />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByRole('heading', { name: 'Detail' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to Explore' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'List' })).toBeInTheDocument();
  });

  test('links to Explore on the first page of a visit', () => {
    render(
      <MemoryRouter initialEntries={['/pokemon/x']}>
        <BackButton />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Back to Explore' })).toHaveAttribute('href', '/');
  });
});
