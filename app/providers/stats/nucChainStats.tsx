'use client';

import { useApi } from '@providers/api';
import useTabVisibility from '@utils/use-tab-visibility';
import React from 'react';

import { Logger } from '@/app/shared/lib/logger';

// Polling intervals (ms)
export const BLOCK_INFO_INTERVAL = 3000;
export const PERF_HISTORY_LENGTH = 30; // number of recent blocks to keep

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
    transactionCount: bigint; // cumulative extrinsic count
};

// ─── Action types ─────────────────────────────────────────────────────────────

export enum DashboardInfoActionType {
    SetBlockInfo,
    SetFinalizedBlock,
    SetError,
    Reset,
}

export enum PerformanceInfoActionType {
    SetBlockSamples,
    SetError,
    Reset,
}

type BlockSample = { blockTime: number; extrinsicCount: number };

type DashboardAction =
    | { type: DashboardInfoActionType.SetBlockInfo; data: { epochInfo: EpochInfo; blockTime: number; chainName: string; specVersion: number; finalizedBlock: bigint; recentBlock: RecentBlock; totalSupply: bigint; tokenDecimals: number; tokenSymbol: string } }
    | { type: DashboardInfoActionType.SetFinalizedBlock; data: bigint }
    | { type: DashboardInfoActionType.SetError; data: string }
    | { type: DashboardInfoActionType.Reset; data: DashboardInfo };

type PerformanceAction =
    | { type: PerformanceInfoActionType.SetBlockSamples; data: BlockSample[] }
    | { type: PerformanceInfoActionType.SetError; data: string }
    | { type: PerformanceInfoActionType.Reset; data: PerformanceInfo };

// ─── Reducers ─────────────────────────────────────────────────────────────────

const NUC_BLOCKS_PER_SESSION = 600n;
const NUC_AURA_BLOCK_TIME_MS = 6000;

export function dashboardInfoReducer(state: DashboardInfo, action: DashboardAction): DashboardInfo {
    switch (action.type) {
        case DashboardInfoActionType.SetBlockInfo:
            return {
                ...state,
                blockTime: action.data.blockTime,
                chainName: action.data.chainName,
                epochInfo: action.data.epochInfo,
                finalizedBlock: action.data.finalizedBlock,
                recentBlocks: [action.data.recentBlock, ...state.recentBlocks].slice(0, 6),
                specVersion: action.data.specVersion,
                tokenDecimals: action.data.tokenDecimals,
                tokenSymbol: action.data.tokenSymbol,
                totalSupply: action.data.totalSupply,
                status: ClusterStatsStatus.Ready,
            };
        case DashboardInfoActionType.SetFinalizedBlock:
            return { ...state, finalizedBlock: action.data };
        case DashboardInfoActionType.SetError:
            return { ...state, status: ClusterStatsStatus.Error };
        case DashboardInfoActionType.Reset:
            return action.data;
        default:
            return state;
    }
}

export function performanceInfoReducer(state: PerformanceInfo, action: PerformanceAction): PerformanceInfo {
    switch (action.type) {
        case PerformanceInfoActionType.SetBlockSamples: {
            const samples = action.data;
            if (samples.length < 1) return state;
            if (samples.length < 2) {
                // First block received — enough to mark Ready; EPS computes on the next block
                return { ...state, status: ClusterStatsStatus.Ready };
            }

            // Extrinsics per second from consecutive block timestamps
            const epsSeries: number[] = [];
            let totalExtrinsics = BigInt(0);
            for (let i = 1; i < samples.length; i++) {
                const dt = samples[i - 1].blockTime - samples[i].blockTime;
                const extrinsics = samples[i - 1].extrinsicCount;
                totalExtrinsics += BigInt(extrinsics);
                if (dt > 0) epsSeries.push(extrinsics / (dt / 1000));
            }

            const short = epsSeries.slice(0, 30).reverse();
            const medium = downsample(short, 4);
            const long = downsample(medium, 3);

            const perfHistory = {
                long: round(long.slice(0, 30)),
                medium: round(medium.slice(0, 30)),
                short: round(short.slice(0, 30)),
            };

            const avgTps = short[short.length - 1] ?? null;
            const historyMaxTps = Math.max(...short, ...medium, ...long, 0);

            return {
                ...state,
                avgTps,
                historyMaxTps,
                perfHistory,
                status: ClusterStatsStatus.Ready,
                transactionCount: state.transactionCount + totalExtrinsics,
            };
        }
        case PerformanceInfoActionType.SetError:
            return { ...state, status: ClusterStatsStatus.Error };
        case PerformanceInfoActionType.Reset:
            return action.data;
        default:
            return state;
    }
}

function downsample(series: number[], factor: number): number[] {
    return series.reduce((result: number[], num: number, i: number) => {
        const idx = Math.floor(i / factor);
        if (result.length < idx + 1) result.push(0);
        const mean = result[idx];
        result[idx] = mean + (num - mean) / ((i % factor) + 1);
        return result;
    }, []);
}

function round(series: number[]): number[] {
    return series.map(n => Math.round(n));
}

// ─── Contexts ─────────────────────────────────────────────────────────────────

type SetActive = React.Dispatch<React.SetStateAction<boolean>>;
type StatsProviderState = { setActive: SetActive; setTimedOut: () => void; retry: () => void; active: boolean };

export const StatsProviderContext = React.createContext<StatsProviderState | undefined>(undefined);
export const DashboardContext = React.createContext<{ info: DashboardInfo } | undefined>(undefined);
export const PerformanceContext = React.createContext<{ info: PerformanceInfo } | undefined>(undefined);

// ─── Initial state ────────────────────────────────────────────────────────────

const initialDashboard: DashboardInfo = {
    avgSlotTime_1h: NUC_AURA_BLOCK_TIME_MS,
    avgSlotTime_1min: NUC_AURA_BLOCK_TIME_MS,
    epochInfo: {
        absoluteSlot: 0n,
        blockHeight: 0n,
        epoch: 0n,
        slotIndex: 0n,
        slotsInEpoch: NUC_BLOCKS_PER_SESSION,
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

// ─── Provider ─────────────────────────────────────────────────────────────────

export function NucChainStatsProvider({ children }: { children: React.ReactNode }) {
    const { api } = useApi();
    const [active, setActive] = React.useState(false);
    const [dashboard, dispatchDashboard] = React.useReducer(dashboardInfoReducer, initialDashboard);
    const [performance, dispatchPerformance] = React.useReducer(performanceInfoReducer, initialPerformance);
    const { visible: isTabVisible } = useTabVisibility();
    const blockSamplesRef = React.useRef<BlockSample[]>([]);

    React.useEffect(() => {
        if (!active || !isTabVisible || !api) return;

        let unsubHeads: (() => void) | undefined;
        let unsubFinalized: (() => void) | undefined;
        let stale = false;

        (async () => {
            try {
                const chainName = (await api.rpc.system.chain()).toString();
                const runtimeVersion = await api.rpc.state.getRuntimeVersion();
                const specVersion = runtimeVersion.specVersion.toNumber();

                let tokenDecimals = 12;
                let tokenSymbol = 'UNIT';
                try {
                    const props = await api.rpc.system.properties();
                    const dec = props.tokenDecimals.unwrapOr(null);
                    const sym = props.tokenSymbol.unwrapOr(null);
                    if (dec && dec.length > 0) tokenDecimals = dec[0].toNumber();
                    if (sym && sym.length > 0) tokenSymbol = sym[0].toString();
                } catch { /* use defaults */ }

                // Subscribe to best blocks
                unsubHeads = (await api.rpc.chain.subscribeNewHeads(async (header) => {
                    if (stale) return;
                    try {
                        const blockNumber = BigInt(header.number.toNumber());
                        const blockHash = header.hash;

                        // Get timestamp, extrinsic count, and total supply in parallel
                        const [timestampCodec, signedBlock, totalIssuanceCodec] = await Promise.all([
                            api!.query.timestamp.now.at(blockHash),
                            api!.rpc.chain.getBlock(blockHash),
                            api!.query.balances.totalIssuance.at(blockHash),
                        ]);
                        const blockTime = Number(timestampCodec.toString());
                        const extrinsicCount = signedBlock.block.extrinsics.length;
                        const totalSupply = BigInt(totalIssuanceCodec.toString());

                        // Maintain rolling sample window
                        blockSamplesRef.current = [
                            { blockTime, extrinsicCount },
                            ...blockSamplesRef.current,
                        ].slice(0, PERF_HISTORY_LENGTH + 1);

                        if (stale) return;

                        const session = blockNumber / NUC_BLOCKS_PER_SESSION;
                        const slotIndex = blockNumber % NUC_BLOCKS_PER_SESSION;

                        // Derive avg block time from recent samples
                        const samples = blockSamplesRef.current;
                        let avgBlock1min = NUC_AURA_BLOCK_TIME_MS;
                        if (samples.length >= 2) {
                            const dt = samples[0].blockTime - samples[Math.min(5, samples.length - 1)].blockTime;
                            const count = Math.min(5, samples.length - 1);
                            if (dt > 0 && count > 0) avgBlock1min = dt / count;
                        }

                        dispatchDashboard({
                            data: {
                                blockTime,
                                chainName,
                                epochInfo: {
                                    absoluteSlot: blockNumber,
                                    blockHeight: blockNumber,
                                    epoch: session,
                                    slotIndex,
                                    slotsInEpoch: NUC_BLOCKS_PER_SESSION,
                                },
                                finalizedBlock: blockNumber,
                                recentBlock: {
                                    extrinsicCount,
                                    hash: blockHash.toHex(),
                                    number: blockNumber,
                                    timestamp: blockTime,
                                },
                                specVersion,
                                tokenDecimals,
                                tokenSymbol,
                                totalSupply,
                            },
                            type: DashboardInfoActionType.SetBlockInfo,
                        });

                        dispatchPerformance({
                            data: blockSamplesRef.current,
                            type: PerformanceInfoActionType.SetBlockSamples,
                        });
                    } catch (err) {
                        if (!stale) Logger.error(err);
                    }
                })) as unknown as () => void;

                // Subscribe to finalized heads — only update finalizedBlock, never overwrite best block
                unsubFinalized = (await api.rpc.chain.subscribeFinalizedHeads((header) => {
                    if (stale) return;
                    dispatchDashboard({
                        data: BigInt(header.number.toNumber()),
                        type: DashboardInfoActionType.SetFinalizedBlock,
                    });
                })) as unknown as () => void;
            } catch (err) {
                if (!stale) {
                    Logger.error(err);
                    dispatchDashboard({ data: String(err), type: DashboardInfoActionType.SetError });
                    dispatchPerformance({ data: String(err), type: PerformanceInfoActionType.SetError });
                }
            }
        })();

        return () => {
            stale = true;
            unsubHeads?.();
            unsubFinalized?.();
        };
    }, [active, isTabVisible, api]);

    // Reset when API disconnects (cluster change)
    React.useEffect(() => {
        if (!api) {
            blockSamplesRef.current = [];
            dispatchDashboard({ data: initialDashboard, type: DashboardInfoActionType.Reset });
            dispatchPerformance({ data: initialPerformance, type: PerformanceInfoActionType.Reset });
        }
    }, [api]);

    const setTimedOut = React.useCallback(() => {
        dispatchDashboard({ data: 'Stats timed out', type: DashboardInfoActionType.SetError });
        dispatchPerformance({ data: 'Stats timed out', type: PerformanceInfoActionType.SetError });
        setActive(false);
    }, []);

    const retry = React.useCallback(() => {
        blockSamplesRef.current = [];
        dispatchDashboard({ data: initialDashboard, type: DashboardInfoActionType.Reset });
        dispatchPerformance({ data: initialPerformance, type: PerformanceInfoActionType.Reset });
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
