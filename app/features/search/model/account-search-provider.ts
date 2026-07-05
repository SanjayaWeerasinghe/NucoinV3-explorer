import { SearchGroup } from '../lib/filter-tabs';
import type { SearchOptions, SearchProvider } from '../lib/types';

// SS58 addresses: base58 alphabet, 47–50 chars (covers all Substrate network prefixes)
const SS58_RE = /^[1-9A-HJ-NP-Za-km-z]{47,50}$/;
// Raw 32-byte public key as hex
const HEX_PUBKEY_RE = /^0x[0-9a-fA-F]{64}$/;

export const accountSearchProvider: SearchProvider = {
    kind: 'fallback',
    name: 'account',
    priority: 30,
    search(query: string): SearchOptions[] {
        const trimmed = query.trim();

        if (SS58_RE.test(trimmed) || HEX_PUBKEY_RE.test(trimmed)) {
            return [
                {
                    label: SearchGroup.Accounts,
                    options: [
                        {
                            label: trimmed.startsWith('0x')
                                ? `Account ${trimmed.slice(0, 10)}…${trimmed.slice(-6)}`
                                : trimmed,
                            pathname: `/address/${trimmed}`,
                            type: 'address',
                            value: [trimmed],
                        },
                    ],
                },
            ];
        }

        return [];
    },
};
