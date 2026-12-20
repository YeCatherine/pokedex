import React from 'react';
import Box, { BoxProps } from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { Header } from '../Header/Header';

type Props = BoxProps & {
  headerProps?: BoxProps;
  children: React.ReactNode;
};

export function Main({ headerProps = undefined, children, ...props }: Props) {
  return (
    <Box {...props}>
      <Header {...headerProps} />
      <Stack component="main" spacing={2}>
        {children}
      </Stack>
    </Box>
  );
}
