import React from 'react';
import './App.css';
import Layout from './shared/layout/Layout';
import { Route, Routes } from 'react-router';
import PokemonList from './features/explore/PokemonList';
import PokemonPage from './features/pokemon/PokemonPage';
import PokemonMovePage from './features/pokemon/PokemonMovePage';
import CollectionPage from './features/collection/CollectionPage';
import Page404 from './features/not-found/Page404';
import ComparePage from './features/compare/ComparePage';
import SmartSearch from './features/smart-search/SmartSearch';
import SmartSearchRoute from './features/smart-search/SmartSearchRoute';
import NearbyPage from './features/nearby/NearbyPage';
import CataloguePage from './features/catalogue/CataloguePage';
import OpsPage from './features/ops/OpsPage';
import { CAMERA_AVAILABLE, DROPS_AVAILABLE, OPS_AVAILABLE } from './config';

/** Camera (photo search and card reader): its own chunk, loaded on first visit. */
const CameraPage = React.lazy(() => import('./features/camera/CameraPage'));

/**
 * The static GitHub Pages demo's note and guided tour (VITE_DEMO_TOUR=1).
 * The flag is compared right here so other builds drop the chunk, and
 * react-joyride with it.
 */
const DemoMode =
  import.meta.env.VITE_DEMO_TOUR === '1' ? React.lazy(() => import('./features/demo-tour/DemoMode')) : null;

function App() {
  return (
    <Layout
      notice={
        DemoMode && (
          <React.Suspense fallback={null}>
            <DemoMode />
          </React.Suspense>
        )
      }
    >
      {/* The popup renders into <body>; mounted here it sits inside the router. */}
      <SmartSearch />
      <Routes>
        <Route path="/" element={<PokemonList />} />
        {/* Deep links that open Smart search in Ask or Describe mode. */}
        <Route path="/ask" element={<SmartSearchRoute mode="ask" />} />
        <Route path="/describe" element={<SmartSearchRoute mode="describe" />} />
        {DROPS_AVAILABLE && <Route path="/nearby" element={<NearbyPage />} />}
        <Route path="/data" element={<CataloguePage />} />
        {OPS_AVAILABLE && <Route path="/ops" element={<OpsPage />} />}
        <Route path="/collection" element={<CollectionPage />} />
        <Route path="/compare" element={<ComparePage />} />
        {CAMERA_AVAILABLE && (
          <Route
            path="/camera"
            element={
              <React.Suspense fallback={null}>
                <CameraPage />
              </React.Suspense>
            }
          />
        )}
        <Route path="/pokemon/:name" element={<PokemonPage />} />
        <Route path="/move/:name" element={<PokemonMovePage />} />
        <Route path="*" element={<Page404 />} />
      </Routes>
    </Layout>
  );
}

export default App;
