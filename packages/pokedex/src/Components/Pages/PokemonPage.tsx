import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Alert,
  Col,
  Container,
  ListGroup as Ul,
  ListGroupItem as Li,
  Row
} from 'react-bootstrap';
import EvolutionChain from '../UI/EvolutionChain';
import { useGlobalContext } from '../../Services/Context';
import PokemonCard from '../UI/PokemonCard';
import Spinner from '../UI/Spinner';
import LoadError from '../UI/LoadError';
import { loadPokemonDetail, PokemonDetail } from '../../Services/pokedexData';
import { DataError, toDataError } from '../../Services/DataError';

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; error: DataError }
  | { status: 'not_found' }
  | { status: 'ready'; detail: PokemonDetail };

/**
 * Outputs the list of pokemon weight, height, order, type name, abilities,
 * moves.
 * @param props The pokemon.
 * @constructor Functional component of pokemon page.
 */
const PokemonPage: React.FC = (props) => {
  const params = useParams<any>();
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { language } = useGlobalContext();

  useEffect(() => {
    if (!params.name) {
      return undefined;
    }
    let current = true;
    setState({ status: 'loading' });
    loadPokemonDetail(params.name)
      .then((detail) => current && setState(detail ? { status: 'ready', detail } : { status: 'not_found' }))
      .catch((error) => current && setState({ status: 'error', error: toDataError(error) }));
    return () => {
      current = false;
    };
  }, [params.name, attempt]);

  if (state.status === 'loading') {
    return (
      <h1><Spinner/>Loading...</h1>);
  }
  if (state.status === 'error') {
    return <LoadError title={`Couldn't load "${params.name}"`} error={state.error} onRetry={() => setAttempt(attempt + 1)}/>;
  }
  if (state.status === 'not_found') {
    return (
      <Alert variant="warning" className="not-found">
        <h1 className="h4">{`No Pokémon called "${params.name}"`}</h1>
        <Link to="/">Back to the list</Link>
      </Alert>);
  }

  const { pokemon, species: pokemonSpecies, warnings } = state.detail;
  const name = (pokemonSpecies?.names as Array<{ name: string; language?: { name: string } }> | undefined)
    ?.find(n => n.language?.name === language)?.name || params.name;

  return (
    <>
      <Container>
        <Row>
          <Col className="pokemon">
            <h1>{`My name is "${name}"`}</h1>
            {warnings.map(warning => (
              <Alert key={warning} variant="warning" className="partial-warning">{warning}</Alert>))}
            <PokemonCard pokemon={pokemon}/>
          </Col>
          <Col className="card card-header text-dark text-center">
            <h3>Base stats</h3>
            <Ul className="pokemon-base-stats flex-wrap" horizontal>
              {pokemon.stats.map(st => (
                <Li key={st.stat.name}>{st.stat.name} - {st.base_stat}</Li>))}
            </Ul>
            <hr/>
            <h3>Abilities</h3>
            <Ul className="pokemon-abilities flex-wrap" horizontal>
              {pokemon.abilities.map(ability => (
                <Li key={ability.ability.name}>{ability.ability.name}</Li>))}
            </Ul>
            <hr/>
            <h3>Properties</h3>
            <Ul className="pokemon-properties flex-wrap" horizontal>
              <Li>{`weight - ${pokemon.weight}`}</Li>
              <Li>{`height - ${pokemon.height}`}</Li>
              <Li>{`order - ${pokemon.order}`}</Li>
            </Ul>
            <hr/>
            <h3>Types</h3>
            <Ul className="pokemon-types flex-wrap" horizontal>
              {pokemon.types.map(typ => (
                <Li key={typ.type.name}>{typ.type.name}</Li>))}
            </Ul>
            <hr/>
          </Col>
        </Row>
        <Row>
          <Col>
            {pokemonSpecies && <EvolutionChain pokemon={pokemon}
                                               pokemonSpecies={pokemonSpecies}/>}
          </Col>
        </Row>
        <Row>
          <Col>
            <h3>Moves</h3>
            <Ul className="pokemon-moves flex-wrap" horizontal>
              {pokemon.moves.map(move => (
                <Li key={move.move.name}>
                  <Link
                    to={`/move/${move.move.name}`}>
                    <h5>{move.move.name}</h5>
                  </Link>
                </Li>))}
            </Ul>
          </Col>
        </Row>


      </Container>
    </>);
};

export default PokemonPage;
