'use client';

import { useDebouncedValue } from '@mantine/hooks';
import { useCluster } from '@providers/cluster';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';

import { searchAnalytics } from '@/app/shared/lib/analytics';

import { computeFilterArgs, SearchGroup, type FilterId } from '../lib/filter-tabs';
import type { SearchItem, SearchOptions } from '../lib/types';
import { useSearch } from '../model/use-search';
import { useSearchAnalytics } from '../model/use-search-analytics';
import { useSearchNavigation } from '../model/use-search-navigation';
import { BaseSearch } from './BaseSearch';

// All providers are local/sync — 50ms is fast enough to debounce React batching
// without the user ever perceiving a delay.
export const SEARCH_DEBOUNCE_MS = 50;
// Give RPC a slightly longer window so we don't hammer it on every keystroke.
const HASH_RESOLVE_DEBOUNCE_MS = 250;

const HEX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

function wssToHttp(url: string): string {
    return url.replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://');
}

async function resolveHashType(
    hash: string,
    rpcHttpUrl: string,
): Promise<{ type: 'block'; number: number } | { type: 'unknown' }> {
    try {
        const res = await fetch(rpcHttpUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'chain_getBlock', params: [hash] }),
            signal: AbortSignal.timeout(3000),
        });
        const json = await res.json();
        if (json.result?.block?.header?.number) {
            return { type: 'block', number: parseInt(json.result.block.header.number, 16) };
        }
    } catch {
        // Not a block hash or RPC unavailable
    }
    return { type: 'unknown' };
}

export function SearchBar() {
    const [search, setSearch] = useState('');
    const [open, setOpen] = useState(false);
    const [activeFilter, setActiveFilter] = useState<FilterId>('all');

    // Fast debounce for local providers (block number, SS58, hex hash suggestions)
    const [debouncedSearch] = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);
    // Slightly longer debounce before firing the RPC hash-resolution request
    const [debouncedHashSearch] = useDebouncedValue(search, HASH_RESOLVE_DEBOUNCE_MS);

    const { url: clusterUrl } = useCluster();
    const router = useRouter();

    const { data: results = [], isLoading: isFetching } = useSearch(debouncedSearch);
    const isSearchPending = search.trim().length > 0 && search !== debouncedSearch;
    const isLoading = isFetching || isSearchPending;
    const navigate = useSearchNavigation();

    // Parallel RPC call: resolve whether a 0x hex hash is a block hash
    const trimmedHashSearch = debouncedHashSearch.trim();
    const { data: hashResolution } = useSWR(
        HEX_HASH_RE.test(trimmedHashSearch) ? ['hash-resolve', trimmedHashSearch, clusterUrl] : null,
        ([, hash, url]) => resolveHashType(hash, wssToHttp(url)),
        { revalidateIfStale: false, revalidateOnFocus: false, revalidateOnReconnect: false },
    );

    // When hash resolves as a block, replace the ambiguous pair with a definitive "Block #N" entry
    const resolvedResults = useMemo((): SearchOptions[] => {
        if (hashResolution?.type !== 'block') return results;
        return results
            .filter(g => g.label === SearchGroup.Blocks)
            .map(g => ({
                ...g,
                options: g.options.map(opt => ({
                    ...opt,
                    label: `Block #${hashResolution.number.toLocaleString()}`,
                })),
            }));
    }, [results, hashResolution]);

    const filters = useMemo(() => computeFilterArgs(resolvedResults, activeFilter), [resolvedResults, activeFilter]);

    // Prefetch the destination page as soon as the first result is known
    useEffect(() => {
        const first = resolvedResults[0]?.options[0];
        if (first?.pathname) router.prefetch(first.pathname);
    }, [resolvedResults, router]);

    useSearchAnalytics(debouncedSearch, isLoading, results);

    const handleValueChange = useCallback((next: string) => {
        setSearch(next);
        setActiveFilter('all');
    }, []);

    const handleSelect = useCallback(
        (option: SearchItem) => {
            searchAnalytics.trackResultSelected(option.type ?? 'unknown', option.verified);
            navigate(option);
            setSearch('');
            setOpen(false);
        },
        [navigate],
    );

    // Enter key: immediately navigate to the first visible result without requiring
    // the user to arrow-key down into the dropdown.
    const handleFirstResultSelect = useCallback(() => {
        const first = filters.filteredResults[0]?.options[0];
        if (first) handleSelect(first);
    }, [filters.filteredResults, handleSelect]);

    return (
        <BaseSearch
            {...filters}
            value={search}
            open={open}
            isLoading={isLoading}
            onValueChange={handleValueChange}
            onOpenChange={setOpen}
            onFilterChange={setActiveFilter}
            onSelect={handleSelect}
            onFirstResultSelect={handleFirstResultSelect}
        />
    );
}

export default SearchBar;
