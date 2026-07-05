import React from 'react';

import { NucChainStatsProvider } from './nucChainStats';

type Props = { children: React.ReactNode };
export function StatsProvider({ children }: Props) {
    return <NucChainStatsProvider>{children}</NucChainStatsProvider>;
}
