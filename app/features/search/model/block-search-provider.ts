import { SearchGroup } from '../lib/filter-tabs';
import { parseNaturalNumber } from '../lib/parse-natural-number';
import type { SearchOptions, SearchProvider } from '../lib/types';

const HEX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export const blockSearchProvider: SearchProvider = {
    kind: 'local',
    name: 'block',
    priority: 20,
    search(query: string): SearchOptions[] {
        const trimmed = query.trim();

        // Numeric block number
        if (parseNaturalNumber(trimmed) !== undefined) {
            return [
                {
                    label: SearchGroup.Blocks,
                    options: [
                        {
                            label: `Block #${trimmed}`,
                            pathname: `/block/${trimmed}`,
                            type: 'block',
                            value: [trimmed],
                        },
                    ],
                },
            ];
        }

        // 0x-prefixed 32-byte block hash
        if (HEX_HASH_RE.test(trimmed)) {
            return [
                {
                    label: SearchGroup.Blocks,
                    options: [
                        {
                            label: `Block ${trimmed.slice(0, 10)}…${trimmed.slice(-6)}`,
                            pathname: `/block/${trimmed}`,
                            type: 'block',
                            value: [trimmed],
                        },
                    ],
                },
            ];
        }

        return [];
    },
};
