'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { LoadingCard } from '@components/common/LoadingCard';
import { TableCardBody } from '@components/common/TableCardBody';
import { useApi } from '@providers/api';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import { SignatureProps } from '@utils/index';
import { pickClusterParams } from '@utils/url';
import { ApiPromise } from '@polkadot/api';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { BaseTable } from '@/app/shared/ui/Table';

// ─── Types ────────────────────────────────────────────────────────────────────

type ExtrinsicOutcome =
    | { success: true }
    | { success: false; errorName: string | null; errorMessage: string };

type FoundExtrinsic = {
    blockNumber: number;
    blockHash: string;
    index: number;
    section: string;
    method: string;
    signer: string | null;
    hash: string;
    nonce: number | null;
    tip: bigint | null;
    isSigned: boolean;
    args: Record<string, unknown>;
    outcome: ExtrinsicOutcome | null;
};

type SearchPhase =
    | { status: 'idle' }
    | { status: 'connecting' }
    | { status: 'searching'; scanBlock: number; bestBlock: number }
    | { status: 'found'; ext: FoundExtrinsic }
    | { status: 'not_found' }
    | { status: 'error'; message: string };

// ─── Scan helpers ─────────────────────────────────────────────────────────────

const MAX_SCAN = 200;
const BATCH = 20;

async function findOutcome(
    api: ApiPromise,
    blockHash: string,
    extrinsicIndex: number,
): Promise<ExtrinsicOutcome | null> {
    try {
        const apiAt = await api.at(blockHash);
        const events = await apiAt.query.system.events();
        for (const record of events as any) {
            const { event, phase } = record;
            if (!phase.isApplyExtrinsic || phase.asApplyExtrinsic.toNumber() !== extrinsicIndex) continue;
            if (event.section === 'system' && event.method === 'ExtrinsicSuccess') {
                return { success: true };
            }
            if (event.section === 'system' && event.method === 'ExtrinsicFailed') {
                const [dispatchError] = event.data;
                if (dispatchError.isModule) {
                    try {
                        const decoded = api.registry.findMetaError(dispatchError.asModule);
                        return {
                            errorMessage: decoded.docs.join(' ') || `${decoded.section}.${decoded.name}`,
                            errorName: `${decoded.section}.${decoded.name}`,
                            success: false,
                        };
                    } catch {
                        return { errorMessage: dispatchError.toString(), errorName: null, success: false };
                    }
                }
                return { errorMessage: dispatchError.toString(), errorName: null, success: false };
            }
        }
    } catch {
        /* events unavailable for this block — leave outcome undetermined */
    }
    return null;
}

async function checkBlock(api: ApiPromise, hash: string, blockNumber: number): Promise<FoundExtrinsic | null> {
    try {
        const blockHash = await api.rpc.chain.getBlockHash(blockNumber);
        if (blockHash.isEmpty) return null;
        const {
            block: { extrinsics },
        } = await api.rpc.chain.getBlock(blockHash);
        for (let i = 0; i < extrinsics.length; i++) {
            const ext = extrinsics[i];
            if (ext.hash.toHex() !== hash) continue;
            const { method, isSigned } = ext;
            const argNames: string[] = (method.meta as any)?.args?.map((a: any) => a.name.toString()) ?? [];
            const args = method.args.reduce<Record<string, unknown>>((acc, arg, j) => {
                acc[argNames[j] ?? `arg${j}`] = arg.toHuman();
                return acc;
            }, {});
            const outcome = isSigned ? await findOutcome(api, blockHash.toHex(), i) : null;
            return {
                args,
                blockHash: blockHash.toHex(),
                blockNumber,
                hash,
                index: i,
                isSigned,
                method: method.method,
                nonce: isSigned ? ext.nonce.toNumber() : null,
                outcome,
                section: method.section,
                signer: isSigned ? ext.signer.toString() : null,
                tip: isSigned ? BigInt(ext.tip.toString()) : null,
            };
        }
    } catch {
        /* block unavailable or RPC error — skip */
    }
    return null;
}

// ─── Component ────────────────────────────────────────────────────────────────

type Props = Readonly<{ params: SignatureProps }>;

export function ExtrinsicDetailsPageClient({ params: { signature: hash } }: Props) {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();
    const searchParams = useSearchParams();
    const blockHintRaw = searchParams?.get('block');
    const blockHint =
        blockHintRaw !== null && blockHintRaw !== undefined ? Number(blockHintRaw) : undefined;

    const [phase, setPhase] = useState<SearchPhase>({ status: 'idle' });

    const search = useCallback(async (sharedApi: ApiPromise) => {
        if (!hash.startsWith('0x') || hash.length < 10) {
            setPhase({ status: 'error', message: `"${hash}" is not a valid extrinsic hash` });
            return;
        }

        setPhase({ status: 'connecting' });

        try {
            // Check block hint first (set when navigating from block page)
            if (blockHint !== undefined && !isNaN(blockHint)) {
                setPhase({ status: 'searching', scanBlock: blockHint, bestBlock: blockHint });
                const found = await checkBlock(sharedApi, hash, blockHint);
                if (found) {
                    setPhase({ status: 'found', ext: found });
                    return;
                }
            }

            // Scan backwards in parallel batches
            const header = await sharedApi.rpc.chain.getHeader();
            const bestBlock = header.number.toNumber();
            const startBlock = Math.max(0, bestBlock - MAX_SCAN);

            for (let bn = bestBlock; bn >= startBlock; bn -= BATCH) {
                setPhase({ status: 'searching', scanBlock: bn, bestBlock });
                const batch: number[] = [];
                for (let j = 0; j < BATCH && bn - j >= startBlock; j++) batch.push(bn - j);
                const results = await Promise.all(batch.map(n => checkBlock(sharedApi, hash, n)));
                const found = results.find(r => r !== null) ?? null;
                if (found) {
                    setPhase({ status: 'found', ext: found });
                    return;
                }
            }

            setPhase({ status: 'not_found' });
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Failed to search for extrinsic';
            setPhase({ status: 'error', message: msg });
        }
    }, [hash, blockHint]);

    useEffect(() => {
        if (api) search(api);
    }, [api, search]);

    if (clusterStatus === ClusterStatus.Failure) {
        return (
            <PageContainer variant="pulled-up">
                <ErrorCard text="RPC is not responding. Please change your network and try again." />
            </PageContainer>
        );
    }

    if (phase.status === 'idle' || phase.status === 'connecting') {
        return (
            <PageContainer variant="pulled-up">
                <LoadingCard message="Connecting to node…" />
            </PageContainer>
        );
    }

    if (phase.status === 'searching') {
        const scanned = phase.bestBlock - phase.scanBlock;
        const total = Math.min(MAX_SCAN, phase.bestBlock);
        const pct = total > 0 ? Math.round((scanned / total) * 100) : 0;
        return (
            <PageContainer variant="pulled-up">
                <LoadingCard
                    message={`Searching for extrinsic… block #${phase.scanBlock.toLocaleString()} (${pct}%)`}
                />
            </PageContainer>
        );
    }

    if (phase.status === 'not_found') {
        return (
            <PageContainer variant="pulled-up">
                <ErrorCard
                    text={`Extrinsic ${hash} was not found in the last ${MAX_SCAN} blocks`}
                    retry={search}
                />
            </PageContainer>
        );
    }

    if (phase.status === 'error') {
        return (
            <PageContainer variant="pulled-up">
                <ErrorCard text={phase.message} retry={search} />
            </PageContainer>
        );
    }

    const { ext } = phase;
    const isDnc =
        ext.section === 'digitalNotarizedContract' || ext.section === 'digital_notarized_contract';

    return (
        <PageContainer variant="pulled-up">
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700">Details</h6>
                    <h2 className="e-mb-0 e-break-all e-text-xl e-font-mono">{ext.hash}</h2>
                </div>
            </div>

            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">
                        Overview
                        {isDnc && (
                            <Badge className="e-ml-2 e-bg-accent-700 e-text-white e-text-xs">
                                Digital Notarized Contract
                            </Badge>
                        )}
                    </CardTitle>
                </CardHeader>
                <TableCardBody>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Extrinsic Hash</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                            {ext.hash}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Block</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">
                            <Link
                                href={pickClusterParams(`/block/${ext.blockNumber}`, searchParams ?? undefined)}
                                className="e-text-accent-700 hover:e-text-accent-500"
                            >
                                #{ext.blockNumber.toLocaleString()}
                            </Link>
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Block Hash</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                            {ext.blockHash}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Extrinsic Index</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">
                            {ext.blockNumber}-{ext.index}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    {ext.outcome && (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Status</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right">
                                {ext.outcome.success ? (
                                    <Badge className="e-bg-green-700 e-text-white">Success</Badge>
                                ) : (
                                    <Badge className="e-bg-red-700 e-text-white">Failed</Badge>
                                )}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    )}
                    {ext.outcome && !ext.outcome.success && (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Error</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-text-xs e-break-all e-text-red-400">
                                {ext.outcome.errorName ? `${ext.outcome.errorName}: ` : ''}
                                {ext.outcome.errorMessage}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    )}
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Pallet</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right">
                            <span
                                className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${
                                    isDnc
                                        ? 'e-bg-accent-700 e-text-dk-white'
                                        : 'e-bg-dk-gray-800 e-text-dk-white'
                                }`}
                            >
                                {ext.section}
                            </span>
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Call</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-text-xs">
                            {ext.method}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Signed</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right">
                            {ext.isSigned ? (
                                <Badge className="e-bg-green-700 e-text-white">Yes</Badge>
                            ) : (
                                <Badge variant="secondary" className="e-opacity-60">
                                    Inherent
                                </Badge>
                            )}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    {ext.signer && (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Signer</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                                <Link
                                    href={pickClusterParams(
                                        `/address/${ext.signer}`,
                                        searchParams ?? undefined,
                                    )}
                                    className="e-text-accent-700 hover:e-text-accent-500"
                                >
                                    {ext.signer}
                                </Link>
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    )}
                    {ext.nonce !== null && (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Nonce</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono">{ext.nonce}</BaseTable.Cell>
                        </BaseTable.Row>
                    )}
                    {ext.tip !== null && (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Tip</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono">
                                {ext.tip.toLocaleString()}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    )}
                </TableCardBody>
            </Card>

            <ArgsCard args={ext.args} isDnc={isDnc} />
        </PageContainer>
    );
}

// ─── Args display ─────────────────────────────────────────────────────────────

function ArgsCard({ args, isDnc }: { args: Record<string, unknown>; isDnc: boolean }) {
    const hasArgs = Object.keys(args).length > 0;
    return (
        <Card ui="dashkit" className="e-mb-6">
            <CardHeader ui="dashkit">
                <CardTitle as="h3" ui="dashkit">
                    {isDnc ? 'Contract Arguments' : 'Extrinsic Arguments'}
                </CardTitle>
            </CardHeader>
            {!hasArgs ? (
                <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">
                    No arguments
                </CardBody>
            ) : (
                <TableCardBody>
                    {Object.entries(args).map(([key, value]) => (
                        <BaseTable.Row key={key}>
                            <BaseTable.Cell className="e-w-2/5 e-font-mono e-text-xs e-text-dk-gray-700 e-align-top e-pt-4">
                                {key}
                            </BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-text-xs e-break-all">
                                <ArgValue value={value} />
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    ))}
                </TableCardBody>
            )}
        </Card>
    );
}

function ArgValue({ value }: { value: unknown }): React.ReactElement {
    if (value === null || value === undefined) {
        return <span className="e-text-dk-gray-700">null</span>;
    }
    if (typeof value === 'string') {
        return <span>{value}</span>;
    }
    if (typeof value === 'number') {
        return <span>{value.toLocaleString()}</span>;
    }
    if (typeof value === 'bigint') {
        return <span>{value.toLocaleString()}</span>;
    }
    if (typeof value === 'boolean') {
        return <span className={value ? 'e-text-green-500' : 'e-text-red-400'}>{String(value)}</span>;
    }
    return (
        <pre className="e-text-left e-whitespace-pre-wrap e-text-xs e-m-0 e-p-2 e-rounded e-bg-dk-gray-800 e-max-w-full e-overflow-auto">
            {JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}
        </pre>
    );
}
