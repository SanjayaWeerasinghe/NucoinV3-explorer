'use client';

import useTabVisibility from '@utils/use-tab-visibility';
import React from 'react';

import { Logger } from '@/app/shared/lib/logger';
import type { ChainStats } from '@/app/shared/lib/indexer-db';

// Poll interval (ms) — matches Aura block time, so the numbers advance in
// step with the chain without needing a live RPC subscription.
export const STATS_POLL_MS = 6000;
export const PERF_HISTORY_LENGTH = 30; // number of recent blocks kept in the EPS sparkline

export enum ClusterStatsStatus {
    Loading,
    Ready,
    Error,
}

// Matches the shape consumed by page.tsx / StatsCardBody
export type EpochInfo = {
    absoluteSlot: bigint;  // best block number
    blockHeight: bigint;   // finalized block number
    epoch: bigint;         // "session" index (block / NUC_BLOCKS_PER_SESSION)
    slotIndex: bigint;     // position within current session
    slotsInEpoch: bigint;  // session length in blocks
};

export type RecentBlock = {
    number: bigint;
    hash: string;
    timestamp: number;
    extrinsicCount: number;
};

export type DashboardInfo = {
    status: ClusterStatsStatus;
    avgSlotTime_1h: number;   // avg block time (ms) — 6000 for Aura
    avgSlotTime_1min: number; // recent block time (ms)
    epochInfo: EpochInfo;
    blockTime?: number;       // latest block timestamp (ms)
    chainName?: string;
    specVersion?: number;
    finalizedBlock?: bigint;
    totalSupply?: bigint;     // balances.totalIssuance in planck
    tokenDecimals?: number;   // from system.properties
    tokenSymbol?: string;     // from system.properties
    recentBlocks: RecentBlock[];
};

export type PerformanceInfo = {
    status: ClusterStatsStatus;
    avgTps: number | null;    // extrinsics per second
    historyMaxTps: number;
    perfHistory: {
        short: (number | null)[];
        medium: (number | null)[];
        long: (number | null)[];
    };
    transactionCount: bigint; // total extrinsic count, from genesis
};

// ─── Contexts ─────────────────────────────────────────────────────────────────

type SetActive = React.Dispatch<React.SetStateAction<boolean>>;
type StatsProviderState = { setActive: SetActive; setTimedOut: () => void; retry: () => void; active: boolean };

export const StatsProviderContext = React.createContext<StatsProviderState | undefined>(undefined);
export const DashboardContext = React.createContext<{ info: DashboardInfo } | undefined>(undefined);
export const PerformanceContext = React.createContext<{ info: PerformanceInfo } | undefined>(undefined);

// ─── Initial state ────────────────────────────────────────────────────────────

const initialDashboard: DashboardInfo = {
    avgSlotTime_1h: 6000,
    avgSlotTime_1min: 6000,
    epochInfo: {
        absoluteSlot: 0n,
        blockHeight: 0n,
        epoch: 0n,
        slotIndex: 0n,
        slotsInEpoch: 600n,
    },
    recentBlocks: [],
    status: ClusterStatsStatus.Loading,
};

const initialPerformance: PerformanceInfo = {
    avgTps: null,
    historyMaxTps: 0,
    perfHistory: { long: [], medium: [], short: [] },
    status: ClusterStatsStatus.Loading,
    transactionCount: 0n,
};

function mapToDashboard(stats: ChainStats): DashboardInfo {
    return {
        avgSlotTime_1h: stats.avgSlotTimeTargetMs,
        avgSlotTime_1min: stats.avgSlotTimeRecentMs,
        blockTime: stats.blockTime ? new Date(stats.blockTime).getTime() : undefined,
        chainName: stats.chainName ?? undefined,
        epochInfo: {
            absoluteSlot: BigInt(stats.bestBlock),
            blockHeight: BigInt(stats.finalizedBlock),
            epoch: BigInt(stats.session),
            slotIndex: BigInt(stats.slotIndex),
            slotsInEpoch: BigInt(stats.slotsInEpoch),
        },
        finalizedBlock: BigInt(stats.finalizedBlock),
        recentBlocks: [],
        specVersion: stats.specVersion ?? undefined,
        status: ClusterStatsStatus.Ready,
        tokenDecimals: stats.tokenDecimals ?? undefined,
        tokenSymbol: stats.tokenSymbol ?? undefined,
        totalSupply: stats.totalSupply != null ? BigInt(stats.totalSupply) : undefined,
    };
}

function mapToPerformance(stats: ChainStats): PerformanceInfo {
    return {
        avgTps: stats.avgTps,
        historyMaxTps: stats.historyMaxTps,
        perfHistory: stats.perfHistory,
        status: ClusterStatsStatus.Ready,
        transactionCount: BigInt(stats.transactionCount),
    };
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export function NucChainStatsProvider({ children }: { children: React.ReactNode }) {
    const [active, setActive] = React.useState(false);
    const [dashboard, setDashboard] = React.useState<DashboardInfo>(initialDashboard);
    const [performance, setPerformance] = React.useState<PerformanceInfo>(initialPerformance);
    const { visible: isTabVisible } = useTabVisibility();
    const fetchIdRef = React.useRef(0);

    const fetchStats = React.useCallback(async () => {
        const id = ++fetchIdRef.current;
        try {
            const res = await fetch('/api/stats');
            if (!res.ok) throw new Error(`Failed to load stats (${res.status})`);
            const stats: ChainStats = await res.json();
            if (fetchIdRef.current !== id) return;
            setDashboard(mapToDashboard(stats));
            setPerformance(mapToPerformance(stats));
        } catch (err) {
            if (fetchIdRef.current !== id) return;
            Logger.error(err);
            setDashboard(d => ({ ...d, status: ClusterStatsStatus.Error }));
            setPerformance(p => ({ ...p, status: ClusterStatsStatus.Error }));
        }
    }, []);

    React.useEffect(() => {
        if (!active || !isTabVisible) return;
        fetchStats();
        const interval = setInterval(fetchStats, STATS_POLL_MS);
        return () => clearInterval(interval);
    }, [active, isTabVisible, fetchStats]);

    const setTimedOut = React.useCallback(() => {
        setDashboard(d => ({ ...d, status: ClusterStatsStatus.Error }));
        setPerformance(p => ({ ...p, status: ClusterStatsStatus.Error }));
        setActive(false);
    }, []);

    const retry = React.useCallback(() => {
        setDashboard(initialDashboard);
        setPerformance(initialPerformance);
        setActive(true);
    }, []);

    return (
        <StatsProviderContext.Provider value={{ active, retry, setActive, setTimedOut }}>
            <DashboardContext.Provider value={{ info: dashboard }}>
                <PerformanceContext.Provider value={{ info: performance }}>{children}</PerformanceContext.Provider>
            </DashboardContext.Provider>
        </StatsProviderContext.Provider>
    );
}

// ─── Hooks ────────────────────────────────────────────────────────────────────

export function useStatsProvider() {
    const ctx = React.useContext(StatsProviderContext);
    if (!ctx) throw new Error('useStatsProvider must be used within a StatsProvider');
    return ctx;
}

export function useDashboardInfo() {
    const ctx = React.useContext(DashboardContext);
    if (!ctx) throw new Error('useDashboardInfo must be used within a StatsProvider');
    return ctx.info;
}

export function usePerformanceInfo() {
    const ctx = React.useContext(PerformanceContext);
    if (!ctx) throw new Error('usePerformanceInfo must be used within a StatsProvider');
    return ctx.info;
}
