import React from 'react';
import { BUILD_ID } from '../../config';

const Footer: React.FC = () => (
  <footer className="app-footer">
    <a href="https://github.com/YeCatherine/pokedex">Pokédex Mission</a>
    <span>Creature data from PokeAPI.</span>
    {BUILD_ID && <span className="app-build">Build {BUILD_ID}</span>}
  </footer>
);

export default Footer;
