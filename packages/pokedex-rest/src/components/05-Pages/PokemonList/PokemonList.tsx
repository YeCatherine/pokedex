import React, { useEffect, useState } from 'react';
import { SearchBox, useLocalStorage } from '@monorepo/components';
import { pokemonListService } from '@/services';
import IPokemonData from '@/types/IPokemonData';
import Grid from '@mui/material/Grid';
import { getIdFromURL } from '@/services/Common';

import { makeStyles } from '@material-ui/core/styles';
import Typography from '@material-ui/core/Typography';
import PokemonCard from '../../02-Organisms/PokemonCard/PokemonCard';

const useStyles = makeStyles((theme) => ({
  root: {
    flexGrow: 1,
  },
  noResultsContainer: {
    textAlign: 'center',
  },
  noResults: {
    color: '#10243a',
    fontSize: 24,
    textTransform: 'uppercase',
    marginTop: theme.spacing(6),
  },
}));

enum SortDirection {
  SortIDAsc = 'SortIDAsc',
  SortIDDesc = 'SortIDDesc',
  SortNameAZ = 'SortNameAZ',
  SortNameZA = 'SortNameZA',
}

export const PokemonList: React.FC = () => {
  const classes = useStyles();

  const [pokemons, setPokemons] = useLocalStorage<Array<IPokemonData>>('pokemonsList', []);
  const [searchPokemon, setSearchPokemon] = useState<string>('');
  const [sortStatus, setSortStatus] = useState<string>(SortDirection.SortIDAsc);

  /**
   * Retrieves all pokemons and extract ids.
   */
  useEffect(() => {
    if (pokemons.length) {
      return;
    }

    pokemonListService
      .getAll()
      .then((response: any) => {
        setPokemons(response.data.results.map((poke) => ({ ...poke, id: getIdFromURL(poke.url) })));
      })
      .catch((e: any) => {
        console.warn(e);
      });
  }, []);

  /**
   * Handles search on input.
   * @param e Event.
   */
  const handleSearch: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    setSearchPokemon(e.target.value.toLowerCase());
  };

  /**
   * Filter pokemon by name in SearchBox.
   * @param pokemon All pokemons.
   */
  const filterPokemon = (pokemon) => pokemon.name.toLowerCase().includes(searchPokemon);

  /**
   * Sorts pokemon by ID or Name Desc and Asc.
   *
   * @param a Previous item.
   * @param b Next item.
   */
  const sortingLogic = (a: IPokemonData, b: IPokemonData) => {
    switch (sortStatus) {
      case SortDirection.SortIDDesc:
        return b.id - a.id;
      case SortDirection.SortNameAZ:
        return a.name.localeCompare(b.name);
      case SortDirection.SortNameZA:
        return b.name.localeCompare(a.name);
      default:
        return a.id - b.id;
    }
  };

  const results = pokemons.filter(filterPokemon).sort(sortingLogic);
  const handleSortChange = (event) => {
    setSortStatus(event.target.value);
  };

  return (
    <>
      <Grid container>
        <SearchBox placeholder="Pokemon name" handleSearch={handleSearch} />
        <select aria-label="Sort Pokémon" onChange={handleSortChange}>
          <option key={SortDirection.SortIDAsc} value={SortDirection.SortIDAsc}>
            Sort by Id: start-end
          </option>
          <option key={SortDirection.SortIDDesc} value={SortDirection.SortIDDesc}>
            Sort by Id: end-start
          </option>
          <option key={SortDirection.SortNameAZ} value={SortDirection.SortNameAZ}>
            Sort by Name: A-Z
          </option>
          <option key={SortDirection.SortNameZA} value={SortDirection.SortNameZA}>
            Sort by Name: Z-A
          </option>
        </select>
      </Grid>
      <Grid container className={classes.root} spacing={4}>
        {searchPokemon && results.length === 0 && (
          <Grid item xs={12} className={classes.noResultsContainer}>
            <Typography role="status" className={classes.noResults}>
              No results. Please try a different filter value.
            </Typography>
          </Grid>
        )}
        {results.map((pokemon) => (
          <Grid key={pokemon.name} item xs={12} sm={12} md={6} lg={4}>
            <PokemonCard pokemon={pokemon} />
          </Grid>
        ))}
      </Grid>
    </>
  );
};

export default PokemonList;
