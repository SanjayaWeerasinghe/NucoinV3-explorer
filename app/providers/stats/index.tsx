import React from 'react';

import { NraChainStatsProvider } from './nraChainStats';

type Props = { children: React.ReactNode };
export function StatsProvider({ children }: Props) {
    return <NraChainStatsProvider>{children}</NraChainStatsProvider>;
}
