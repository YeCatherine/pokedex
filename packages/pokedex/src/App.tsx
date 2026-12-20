import React from 'react';
import './App.css';
import Layout from './Components/Layout/Layout';
import { Route, Routes } from 'react-router-dom';
import PokemonList from './Components/Pages/PokemonList';
import PokemonPage from './Components/Pages/PokemonPage';
import PokemonMovePage from './Components/Pages/PokemonMovePage';
import CollectionPage from './Components/Pages/CollectionPage';
import Page404 from './Components/Pages/Page404';
import ComparePage from './Components/Pages/ComparePage';
import AskPage from './Components/Pages/AskPage';
import DescribePage from './features/describe/DescribePage';
import NearbyPage from './features/nearby/NearbyPage';
import CataloguePage from './features/catalogue/CataloguePage';
import OpsPage from './features/ops/OpsPage';
import { DROPS_AVAILABLE, OPS_AVAILABLE } from './config';

function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<PokemonList />} />
        <Route path="/ask" element={<AskPage />} />
        <Route path="/describe" element={<DescribePage />} />
        {DROPS_AVAILABLE && <Route path="/nearby" element={<NearbyPage />} />}
        <Route path="/data" element={<CataloguePage />} />
        {OPS_AVAILABLE && <Route path="/ops" element={<OpsPage />} />}
        <Route path="/collection" element={<CollectionPage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/pokemon/:name" element={<PokemonPage />} />
        <Route path="/move/:name" element={<PokemonMovePage />} />
        <Route path="*" element={<Page404 />} />
      </Routes>
    </Layout>
  );
}

export default App;
