import React from 'react';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Typography from '@mui/material/Typography';
import { Box } from '@mui/material';
import { Link } from 'react-router-dom';
import { Spinner } from '@monorepo/components';
import IPokemonSimpleComponent from '@/types/IPokemonSimpleComponent';
import PokemonImage from '../PokemonImage/PokemonImage';
import CaptureButton from '../../01-Atoms/Form/CaptureButton/CaptureButton';

/**
 * The pokemon card.
 *
 * @param props Pokemon.
 *
 * @constructor the functional component for pokemon card.
 */
export const PokemonCard: React.FC<IPokemonSimpleComponent> = ({ pokemon }) => {
  if (!pokemon) {
    return <Spinner />;
  }

  return (
    <Card className="pokemon-card card text-dark text-center">
      <PokemonImage pokemon={pokemon} />
      <CardContent>
        <Box>
          <Link className="" to={`/pokemon/${pokemon.name}`}>
            <Typography className="pokemon-name" gutterBottom variant="h5" component="div">
              {pokemon.name}
              {pokemon.id && (
                <>
                  <br />
                  <span className="pokemon-id">(#{pokemon.id})</span>
                </>
              )}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Lizards are a widespread group of squamate reptiles, with over 6,000 species, ranging
              across all continents except Antarctica
            </Typography>
          </Link>
        </Box>
      </CardContent>
      <CaptureButton pokemon={pokemon} />
    </Card>
  );
};

export default PokemonCard;
