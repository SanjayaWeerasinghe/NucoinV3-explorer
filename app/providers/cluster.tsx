'use client';

import { ApiPromise, WsProvider } from '@polkadot/api';
import { Cluster, clusterFromSlug, clusterName, ClusterStatus, clusterUrl, DEFAULT_CLUSTER } from '@utils/cluster';
import { localStorageIsAvailable } from '@utils/local-storage';
import { ReadonlyURLSearchParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import React, { createContext, useContext, useEffect, useReducer, useState } from 'react';

import { Logger } from '@/app/shared/lib/logger';

import { EpochSchedule } from '../utils/epoch-schedule';

type Action = State;

interface EpochInfo {
    absoluteSlot: bigint;
    blockHeight: bigint;
    epoch: bigint;
    slotIndex: bigint;
    slotsInEpoch: bigint;
}

export interface ClusterInfo {
    firstAvailableBlock: bigint;
    epochSchedule: EpochSchedule;
    epochInfo: EpochInfo;
    genesisHash: string;
    // NRA Freedom Blockchain metadata
    chainName: string;
    specVersion: number;
}

type Dispatch = (action: Action) => void;
type SetShowModal = React.Dispatch<React.SetStateAction<boolean>>;

interface State {
    cluster: Cluster;
    customUrl: string;
    clusterInfo?: ClusterInfo;
    status: ClusterStatus;
}

const DEFAULT_CUSTOM_URL = 'ws://localhost:9944';

// Aura block time in ms for the NRA Freedom Blockchain (6 seconds = standard Substrate default)
const NRA_SLOT_DURATION_MS = 6000n;
// Display period: group blocks into logical "sessions" of this size for UI purposes
const NRA_BLOCKS_PER_SESSION = 600n;

function clusterReducer(state: State, action: Action): State {
    switch (action.status) {
        case ClusterStatus.Connected:
        case ClusterStatus.Failure: {
            if (state.cluster !== action.cluster || state.customUrl !== action.customUrl) return state;
            return action;
        }
        case ClusterStatus.Connecting:
            return action;
    }
}

export function parseQuery(searchParams: ReadonlyURLSearchParams | null): Cluster {
    const clusterParam = searchParams?.get('cluster');
    if (clusterParam) {
        return clusterFromSlug(clusterParam) ?? DEFAULT_CLUSTER;
    }
    return DEFAULT_CLUSTER;
}

export type { State as ClusterState };

export const ModalContext = createContext<[boolean, SetShowModal] | undefined>(undefined);
export const StateContext = createContext<State | undefined>(undefined);
export const DispatchContext = createContext<Dispatch | undefined>(undefined);

type ClusterProviderProps = { children: React.ReactNode };
export function ClusterProvider({ children }: ClusterProviderProps) {
    const [state, dispatch] = useReducer(clusterReducer, {
        cluster: DEFAULT_CLUSTER,
        customUrl: DEFAULT_CUSTOM_URL,
        status: ClusterStatus.Connecting,
    });
    const modalState = useState(false);
    const searchParams = useSearchParams();
    const cluster = parseQuery(searchParams);
    const enableCustomUrl =
        cluster === Cluster.Custom ||
        (localStorageIsAvailable() && localStorage.getItem('enableCustomUrl') !== null);

    const customUrl = (enableCustomUrl ? searchParams?.get('customUrl') || undefined : undefined) ?? state.customUrl;
    const pathname = usePathname();
    const router = useRouter();

    useEffect(() => {
        if (!enableCustomUrl && searchParams?.has('customUrl')) {
            const newSearchParams = new URLSearchParams();
            searchParams.forEach((value, key) => {
                if (key === 'customUrl') return;
                newSearchParams.set(key, value);
            });
            const nextQueryString = newSearchParams.toString();
            router.push(`${pathname}${nextQueryString ? `?${nextQueryString}` : ''}`);
        }
    }, [enableCustomUrl]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        updateCluster(dispatch, cluster, customUrl);
    }, [cluster, customUrl]);

    return (
        <StateContext.Provider value={state}>
            <DispatchContext.Provider value={dispatch}>
                <ModalContext.Provider value={modalState}>{children}</ModalContext.Provider>
            </DispatchContext.Provider>
        </StateContext.Provider>
    );
}

async function updateCluster(dispatch: Dispatch, cluster: Cluster, customUrl: string) {
    dispatch({ cluster, customUrl, status: ClusterStatus.Connecting });

    let api: ApiPromise | undefined;

    try {
        const wsUrl = clusterUrl(cluster, customUrl);
        const provider = new WsProvider(wsUrl);
        api = await ApiPromise.create({ provider });

        const [header, runtimeVersion] = await Promise.all([
            api.rpc.chain.getHeader(),
            api.rpc.state.getRuntimeVersion(),
        ]);

        const blockHeight = BigInt(header.number.toNumber());
        const genesisHash = api.genesisHash.toHex();
        const chainName = (await api.rpc.system.chain()).toString();
        const specVersion = runtimeVersion.specVersion.toNumber();

        // Aura-based NRA Freedom Blockchain — derive slot from block number and slot duration
        // Aura slot duration is in ms; each block = one slot
        let slotDuration = NRA_SLOT_DURATION_MS;
        try {
            const durOpt = api.consts.aura?.slotDuration;
            if (durOpt) slotDuration = BigInt(durOpt.toString());
        } catch {
            // Use default
        }

        // For display purposes, map blocks to "sessions" (no staking/BABE on NRA Freedom Blockchain)
        const currentSession = blockHeight / NRA_BLOCKS_PER_SESSION;
        const slotIndexInSession = blockHeight % NRA_BLOCKS_PER_SESSION;

        dispatch({
            cluster,
            clusterInfo: {
                chainName,
                epochInfo: {
                    absoluteSlot: blockHeight,
                    blockHeight,
                    epoch: currentSession,
                    slotIndex: slotIndexInSession,
                    slotsInEpoch: NRA_BLOCKS_PER_SESSION,
                },
                epochSchedule: {
                    firstNormalEpoch: 0n,
                    firstNormalSlot: 0n,
                    slotsPerEpoch: NRA_BLOCKS_PER_SESSION,
                },
                firstAvailableBlock: 1n,
                genesisHash,
                specVersion,
            },
            customUrl,
            status: ClusterStatus.Connected,
        });
    } catch (error) {
        Logger.error(error, { clusterUrl: clusterUrl(cluster, customUrl) });
        dispatch({ cluster, customUrl, status: ClusterStatus.Failure });
    } finally {
        await api?.disconnect();
    }
}

export function useUpdateCustomUrl() {
    const dispatch = useContext(DispatchContext);
    if (!dispatch) throw new Error('useUpdateCustomUrl must be used within a ClusterProvider');
    return (customUrl: string) => updateCluster(dispatch, Cluster.Custom, customUrl);
}

export function useCluster() {
    const context = useContext(StateContext);
    if (!context) throw new Error('useCluster must be used within a ClusterProvider');
    return {
        ...context,
        name: clusterName(context.cluster),
        url: clusterUrl(context.cluster, context.customUrl),
    };
}

export function useClusterModal() {
    const context = useContext(ModalContext);
    if (!context) throw new Error('useClusterModal must be used within a ClusterProvider');
    return context;
}
