import React, { Suspense, useState } from 'react';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import { ErrorBoundary, Page404 } from '@monorepo/components';
import Layout from '@/components/04-Templates/Layout/Layout';
import { formSearchType } from '@monorepo/components/src/types';
import { DEFAULT_SEARCH_PARAMS } from '@/constants';
import { PageContext } from '@/context';
import RandomPokemon from '@/components/02-Organisms/RandomPokemon/RandomPokemon';
import RightSidebar from '@/components/04-Templates/RightSidebar/RightSidebar';
import { DEFAULT_LANGUAGE, MyGlobalContext } from '@/context/LanguageContext';
import './App.css';
import pokemonLogo from './assets/pokemon-logo.png';

const PokemonList = React.lazy(() => import('@/components/05-Pages/PokemonList/PokemonList'));

const PokemonMovePage = React.lazy(
  () => import('@/components/05-Pages/PokemonMovePage/PokemonMovePage'),
);
const PokemonPage = React.lazy(() => import('@/components/05-Pages/PokemonPage/PokemonPage'));
const PokemonTable = React.lazy(() => import('@/components/05-Pages/PokemonTable/PokemonTable'));

/**
 * Main App.
 *
 * @return {JSX.Element}
 * @constructor
 */
const App = () => {
  const [formState, setFormState] = useState<formSearchType>(DEFAULT_SEARCH_PARAMS);
  const [language, setLanguage] = useState<string>(DEFAULT_LANGUAGE);

  return (
    <ErrorBoundary>
      <PageContext.Provider value={{ formState, setFormState }}>
        <MyGlobalContext.Provider value={{ language, setLanguage }}>
          <Suspense>
            <Router>
              <Routes>
                <Route
                  path="/"
                  element={
                    <Layout title="homepage" logo={pokemonLogo} sidebar={<RightSidebar />}>
                      <PokemonList />
                    </Layout>
                  }
                />
                <Route
                  path="/pokemon/:name"
                  element={
                    <Layout sidebar={<RightSidebar />}>
                      <PokemonPage />
                    </Layout>
                  }
                />
                <Route
                  path="/move/:name"
                  element={
                    <Layout sidebar={<RightSidebar />}>
                      <PokemonMovePage />
                    </Layout>
                  }
                />
                <Route
                  path="/captured"
                  element={
                    <Layout sidebar={<RandomPokemon />}>
                      <PokemonTable />
                    </Layout>
                  }
                />
                <Route element={<Page404 />} />
              </Routes>
            </Router>
          </Suspense>
        </MyGlobalContext.Provider>
      </PageContext.Provider>
    </ErrorBoundary>
  );
};

export default App;
