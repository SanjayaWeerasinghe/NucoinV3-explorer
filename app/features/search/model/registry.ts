import { Logger } from '@/app/shared/lib/logger';

import type { SearchProvider, SearchProviderRegistry } from '../lib/types';
import { accountSearchProvider } from './account-search-provider';
import { blockSearchProvider } from './block-search-provider';
import { transactionSearchProvider } from './transaction-search-provider';

const allProviders: SearchProvider[] = [
    blockSearchProvider,
    transactionSearchProvider,
    accountSearchProvider,
];

const byPriority = (a: SearchProvider, b: SearchProvider) => b.priority - a.priority;

function buildTier(kind: SearchProvider['kind']): SearchProvider[] {
    const tier = allProviders.filter(p => p.kind === kind).sort(byPriority);

    const seen = new Map<number, string>();
    for (const p of tier) {
        const existing = seen.get(p.priority);
        if (existing) {
            Logger.warn(
                `Providers "${existing}" and "${p.name}" in "${kind}" tier share priority ${p.priority}. ` +
                    'Assign distinct priority values for deterministic display order.',
            );
        }
        seen.set(p.priority, p.name);
    }

    return tier;
}

export const searchProviders: SearchProviderRegistry = {
    fallback: buildTier('fallback'),
    local: buildTier('local'),
    remote: buildTier('remote'),
};
