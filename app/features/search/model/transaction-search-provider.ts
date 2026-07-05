import { SearchGroup } from '../lib/filter-tabs';
import type { SearchOptions, SearchProvider } from '../lib/types';

// Substrate extrinsic hash: 0x followed by 64 hex chars (32 bytes)
const HEX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export const transactionSearchProvider: SearchProvider = {
    kind: 'local',
    name: 'transaction',
    priority: 19,
    search(query: string): SearchOptions[] {
        const trimmed = query.trim();
        if (!HEX_HASH_RE.test(trimmed)) return [];

        return [
            {
                label: SearchGroup.Transactions,
                options: [
                    {
                        label: `Extrinsic ${trimmed.slice(0, 10)}…${trimmed.slice(-6)}`,
                        pathname: `/tx/${trimmed}`,
                        type: 'tx',
                        value: [trimmed],
                    },
                ],
            },
        ];
    },
};
