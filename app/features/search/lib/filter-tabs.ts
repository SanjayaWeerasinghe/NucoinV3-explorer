import type { SearchOptions } from './types';

export type FilterId = 'all' | 'blocks' | 'transactions' | 'accounts';

export type FilterTab = {
    groups: SearchGroup[] | null;
    id: FilterId;
    label: string;
};

export enum SearchGroup {
    Accounts = 'Accounts',
    Blocks = 'Blocks',
    Transactions = 'Transactions',
}

export const FILTER_TABS: FilterTab[] = [
    { groups: null, id: 'all', label: 'All' },
    { groups: [SearchGroup.Blocks], id: 'blocks', label: 'Blocks' },
    { groups: [SearchGroup.Transactions], id: 'transactions', label: 'Extrinsics' },
    { groups: [SearchGroup.Accounts], id: 'accounts', label: 'Accounts' },
];

export type ComputedFilterArgs = {
    activeFilter: FilterId;
    counts: Record<FilterId, number>;
    filteredResults: SearchOptions[];
    visibleTabs: FilterTab[];
};

export function computeFilterArgs(results: SearchOptions[], activeFilter: FilterId = 'all'): ComputedFilterArgs {
    let total = 0;
    const byGroup = new Map<SearchGroup, number>();
    for (const g of results) {
        byGroup.set(g.label as SearchGroup, g.options.length);
        total += g.options.length;
    }

    const counts = Object.fromEntries(
        FILTER_TABS.map(tab => [
            tab.id,
            tab.groups === null ? total : tab.groups.reduce((sum, label) => sum + (byGroup.get(label) ?? 0), 0),
        ]),
    ) as Record<FilterId, number>;

    const nonAllWithCounts = FILTER_TABS.filter(t => t.id !== 'all' && counts[t.id] > 0);
    // Hide "All" when its count would duplicate the only non-"all" tab.
    const hideAll = nonAllWithCounts.length === 1;
    const visibleTabs = hideAll ? nonAllWithCounts : FILTER_TABS.filter(t => t.id === 'all' || counts[t.id] > 0);
    const effectiveActive: FilterId = hideAll && activeFilter === 'all' ? nonAllWithCounts[0].id : activeFilter;

    const activeGroups = FILTER_TABS.find(t => t.id === effectiveActive)?.groups;
    const filtered = activeGroups ? results.filter(g => activeGroups.includes(g.label as SearchGroup)) : results;

    if (effectiveActive !== 'all') {
        return { activeFilter: effectiveActive, counts, filteredResults: filtered, visibleTabs };
    }

    // Order: Blocks → Extrinsics → Accounts
    const order = [SearchGroup.Blocks, SearchGroup.Transactions, SearchGroup.Accounts];
    const reordered = [...filtered].sort(
        (a, b) => order.indexOf(a.label as SearchGroup) - order.indexOf(b.label as SearchGroup),
    );

    return { activeFilter: effectiveActive, counts, filteredResults: reordered, visibleTabs };
}
