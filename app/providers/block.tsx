'use client';

import { ApiPromise, WsProvider } from '@polkadot/api';
import * as Cache from '@providers/cache';
import { useCluster } from '@providers/cluster';
import React from 'react';

import { Logger } from '@/app/shared/lib/logger';

export enum FetchStatus {
    Fetching,
    FetchFailed,
    Fetched,
}

export enum ActionType {
    Update,
    Clear,
}

export type SubstrateExtrinsic = {
    index: number;
    section: string;
    method: string;
    signer: string | null;
    hash: string;
    nonce: number | null;
    tip: bigint | null;
    isSigned: boolean;
    args: Record<string, unknown>;
};

export type SubstrateEvent = {
    index: number;
    section: string;
    method: string;
    data: Record<string, unknown>;
    phase: 'initialization' | 'finalization' | { applyExtrinsic: number };
};

export type SubstrateBlock = {
    number: number;
    hash: string;
    parentHash: string;
    stateRoot: string;
    extrinsicsRoot: string;
    timestamp: number | null;
    author: string | null;
    extrinsics: SubstrateExtrinsic[];
    events: SubstrateEvent[];
};

type BlockData = {
    block?: SubstrateBlock;
};

type State = Cache.State<BlockData>;
type Dispatch = Cache.Dispatch<BlockData>;

const StateContext = React.createContext<State | undefined>(undefined);
const DispatchContext = React.createContext<Dispatch | undefined>(undefined);

export function BlockProvider({ children }: { children: React.ReactNode }) {
    const { url } = useCluster();
    const [state, dispatch] = Cache.useReducer<BlockData>(url);

    React.useEffect(() => {
        dispatch({ type: ActionType.Clear, url });
    }, [dispatch, url]);

    return (
        <StateContext.Provider value={state}>
            <DispatchContext.Provider value={dispatch}>{children}</DispatchContext.Provider>
        </StateContext.Provider>
    );
}

export function useBlock(key: number): Cache.CacheEntry<BlockData> | undefined {
    const context = React.useContext(StateContext);
    if (!context) throw new Error('useBlock must be used within a BlockProvider');
    return context.entries[key];
}

export async function fetchBlock(dispatch: Dispatch, url: string, blockNumber: number) {
    dispatch({ key: blockNumber, status: FetchStatus.Fetching, type: ActionType.Update, url });

    let status: FetchStatus;
    let data: BlockData | undefined;

    let api: ApiPromise | undefined;
    try {
        const provider = new WsProvider(url);
        api = await ApiPromise.create({ provider });

        const blockHash = await api.rpc.chain.getBlockHash(blockNumber);

        if (blockHash.isEmpty) {
            data = {};
            status = FetchStatus.Fetched;
        } else {
            const [signedBlock, timestampCodec, rawEvents] = await Promise.all([
                api.rpc.chain.getBlock(blockHash),
                api.query.timestamp.now.at(blockHash),
                api.query.system.events.at(blockHash),
            ]);

            const header = signedBlock.block.header;
            const timestamp = Number(timestampCodec.toString()) || null;

            // Resolve Aura author from pre-runtime digest
            let author: string | null = null;
            try {
                const validators = await (api.query as any).aura?.authorities.at?.(blockHash);
                if (validators) {
                    const slot = extractAuraSlot(signedBlock.block.header.digest.logs);
                    if (slot !== null) {
                        const idx = Number(slot) % validators.length;
                        author = validators[idx]?.toString() ?? null;
                    }
                }
            } catch {
                // Aura author resolution is best-effort
            }

            const extrinsics: SubstrateExtrinsic[] = signedBlock.block.extrinsics.map((ext, index) => {
                const { method, isSigned } = ext;
                return {
                    args: method.args.reduce<Record<string, unknown>>((acc, arg, i) => {
                        acc[`arg${i}`] = arg.toHuman();
                        return acc;
                    }, {}),
                    hash: ext.hash.toHex(),
                    index,
                    isSigned,
                    method: method.method,
                    nonce: isSigned ? ext.nonce.toNumber() : null,
                    section: method.section,
                    signer: isSigned ? ext.signer.toString() : null,
                    tip: isSigned ? BigInt(ext.tip.toString()) : null,
                };
            });

            const events: SubstrateEvent[] = (rawEvents as any).map((record: any, index: number) => {
                const { phase, event } = record;
                let decodedPhase: SubstrateEvent['phase'];
                if (phase.isApplyExtrinsic) {
                    decodedPhase = { applyExtrinsic: phase.asApplyExtrinsic.toNumber() };
                } else if (phase.isFinalization) {
                    decodedPhase = 'finalization';
                } else {
                    decodedPhase = 'initialization';
                }
                return {
                    index,
                    section: event.section,
                    method: event.method,
                    data: event.data.toHuman() as Record<string, unknown>,
                    phase: decodedPhase,
                };
            });

            data = {
                block: {
                    author,
                    events,
                    extrinsics,
                    extrinsicsRoot: header.extrinsicsRoot.toHex(),
                    hash: blockHash.toHex(),
                    number: blockNumber,
                    parentHash: header.parentHash.toHex(),
                    stateRoot: header.stateRoot.toHex(),
                    timestamp,
                },
            };
            status = FetchStatus.Fetched;
        }
    } catch (err) {
        status = FetchStatus.FetchFailed;
        Logger.error(err, { url });
    } finally {
        await api?.disconnect();
    }

    dispatch({ data, key: blockNumber, status: status!, type: ActionType.Update, url });
}

// Extract the Aura slot number from PreRuntime digest logs
function extractAuraSlot(logs: any[]): bigint | null {
    for (const log of logs) {
        try {
            if (log.isPreRuntime) {
                const [engineId, data] = log.asPreRuntime;
                if (engineId.toString() === 'aura') {
                    // Aura pre-runtime is a u64 slot number (little-endian)
                    const buf = Buffer.from(data.slice(2), 'hex');
                    return buf.readBigUInt64LE(0);
                }
            }
        } catch {
            // ignore malformed logs
        }
    }
    return null;
}

export function useFetchBlock() {
    const dispatch = React.useContext(DispatchContext);
    if (!dispatch) throw new Error('useFetchBlock must be used within a BlockProvider');
    const { url } = useCluster();
    return React.useCallback((key: number) => fetchBlock(dispatch, url, key), [dispatch, url]);
}
