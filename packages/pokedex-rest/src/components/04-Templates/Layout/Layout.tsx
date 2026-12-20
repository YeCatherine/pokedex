import React from 'react';
import Grid from '@mui/material/Grid';
import { makeStyles } from '@material-ui/core/styles';
import Container from '@material-ui/core/Container';
import Typography from '@material-ui/core/Typography';
import Card from '@material-ui/core/Card';
import CircularProgress from '@material-ui/core/CircularProgress';

type Props = {
  children: React.ReactNode;
  top?: React.ReactNode;
  sidebar?: React.ReactNode;
  title?: string;
  loading?: boolean;
  logo?: string;
};

const useStyles = makeStyles((theme) => ({
  root: {
    textAlign: 'center',
  },
  pokemonLogo: {
    maxWidth: '90%',
    width: 400,
  },
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    color: '#5db9ff',
    fontSize: 24,
    textTransform: 'uppercase',
  },
  loadingText: {
    marginTop: theme.spacing(2),
  },
}));

const Layout = ({
  children,
  sidebar = undefined,
  top = undefined,
  loading = true,
  logo = undefined,
  title = undefined,
}: Props) => {
  const classes = useStyles();
  return (
    <main className={classes.root}>
      <Container>
        {logo && <img src={logo} alt="" className={classes.pokemonLogo} />}
        {title && (
          <Typography variant="srOnly">
            <h1>{title}</h1>
          </Typography>
        )}
        {loading ? (
          <>
            {top && <Card variant="outlined">{top}</Card>}
            <Grid container className={classes.root} spacing={4}>
              {sidebar !== undefined && (
                <Grid item xs={12} md={3}>
                  <Card variant="outlined">{sidebar}</Card>
                </Grid>
              )}
              <Grid item xs={12} md={sidebar === undefined ? 12 : 9}>
                {children}
              </Grid>
            </Grid>
          </>
        ) : (
          <div className={classes.loadingContainer}>
            <CircularProgress color="inherit" size={60} />
            <Typography className={classes.loadingText}>Loading</Typography>
          </div>
        )}
      </Container>
    </main>
  );
};
export default Layout;
