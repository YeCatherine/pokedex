import React, { useEffect, useState } from 'react';
import IPokemonData from '../../Types/IPokemonData';
import { getIdFromURL } from '../../Services/Common';
import PokemonListService from '../../Services/PokemonListService';
import PokemonCard from './PokemonCard';

/**
 * Item of chain evolution sequence.
 */
interface IEvolutionChainItem {
  species: IPokemonData | null;
  evolves_to: Array<IEvolutionChainItem>;
}

interface IEvolutionComponent {
  pokemon: IPokemonData;
  pokemonSpecies: IPokemonData;
}

/** The first line of the species' evolution chain; hidden when it has one stage. */
const EvolutionChain: React.FC<IEvolutionComponent> = ({ pokemonSpecies }) => {
  const [evolution, setEvolution] = useState<Array<IPokemonData>>([]);

  useEffect(() => {
    const evolutionId = pokemonSpecies.evolution_chain?.url ? getIdFromURL(pokemonSpecies.evolution_chain.url) : undefined;
    if (typeof evolutionId === 'undefined') {
      return undefined;
    }
    let current = true;
    PokemonListService.getEvolutionChain(evolutionId)
      .then((response: any) => {
        const stages: Array<IPokemonData> = [];
        let item: IEvolutionChainItem | undefined = response.data.chain;
        while (item?.species) {
          stages.push(item.species);
          item = item.evolves_to[0];
        }
        if (current) setEvolution(stages);
      })
      .catch((e: unknown) => {
        console.log(e);
      });
    return () => {
      current = false;
    };
  }, [pokemonSpecies]);

  if (evolution.length <= 1) {
    return null;
  }
  return (
    <section className="panel evolution-chain" aria-labelledby="evolution-title">
      <h2 id="evolution-title">Evolution chain</h2>
      <ol className="evolution-list">
        {evolution.map((stage) => (
          <li key={stage.name}>
            <PokemonCard pokemon={stage}/>
          </li>
        ))}
      </ol>
    </section>
  );
};

export default EvolutionChain;
