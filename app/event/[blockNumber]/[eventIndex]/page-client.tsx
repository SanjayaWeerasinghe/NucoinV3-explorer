'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { LoadingCard } from '@components/common/LoadingCard';
import { TableCardBody } from '@components/common/TableCardBody';
import { useApi } from '@providers/api';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import { pickClusterParams } from '@utils/url';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { Zap } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { BaseTable } from '@/app/shared/ui/Table';

// ─── Types ──────────────────────────────────────────────────────────────────

type EventDetail = {
    blockNumber: number;
    blockHash: string;
    eventIndex: number;
    phase: 'initialization' | 'finalization' | number;
    pallet: string;
    method: string;
    data: Record<string, unknown>;
    // For balance events: also surface the invoker (event just before this one)
    invoker: { pallet: string; method: string } | null;
};

type LoadState =
    | { status: 'loading' }
    | { status: 'ready'; detail: EventDetail }
    | { status: 'error'; message: string };

const NUC = 10n ** 18n;

// ─── Component ──────────────────────────────────────────────────────────────

export function EventDetailPageClient({ blockNumber, eventIndex }: { blockNumber: number; eventIndex: number }) {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();
    const searchParams = useSearchParams();
    const [state, setState] = useState<LoadState>({ status: 'loading' });

    const load = useCallback(async (sharedApi: typeof api) => {
        if (!sharedApi) return;
        setState({ status: 'loading' });
        try {
            const blockHash = await sharedApi.rpc.chain.getBlockHash(blockNumber);
            if (blockHash.isEmpty) throw new Error(`Block #${blockNumber} not found`);

            const rawEvents = await sharedApi.query.system.events.at(blockHash);
            const evArr = rawEvents as any;

            if (eventIndex < 0 || eventIndex >= evArr.length) {
                throw new Error(`Event index ${eventIndex} out of range (block has ${evArr.length} events)`);
            }

            const record = evArr[eventIndex];
            const { phase: evPhase, event } = record;

            let phase: EventDetail['phase'];
            if (evPhase.isApplyExtrinsic) phase = evPhase.asApplyExtrinsic.toNumber();
            else if (evPhase.isFinalization) phase = 'finalization';
            else phase = 'initialization';

            // Resolve invoker: event immediately before this one (if different pallet)
            let invoker: EventDetail['invoker'] = null;
            if (eventIndex > 0) {
                const prev = evArr[eventIndex - 1];
                if (prev.event.section !== event.section) {
                    invoker = { pallet: prev.event.section, method: prev.event.method };
                }
            }

            const argNames: string[] =
                (event.meta as any)?.fields?.map((f: any) => f.name?.toString() ?? '') ?? [];
            const data = event.data.reduce<Record<string, unknown>>((acc, val: any, i: number) => {
                const key = argNames[i] || `field${i}`;
                acc[key] = val.toHuman();
                return acc;
            }, {});

            setState({
                status: 'ready',
                detail: {
                    blockHash: blockHash.toHex(),
                    blockNumber,
                    data,
                    eventIndex,
                    invoker,
                    method: event.method,
                    pallet: event.section,
                    phase,
                },
            });
        } catch (err: unknown) {
            setState({ status: 'error', message: err instanceof Error ? err.message : 'Failed to load event' });
        }
    }, [blockNumber, eventIndex]);

    useEffect(() => { if (api) load(api); }, [api, load]);

    if (clusterStatus === ClusterStatus.Failure)
        return <PageContainer variant="pulled-up"><ErrorCard text="RPC not responding." /></PageContainer>;
    if (state.status === 'loading')
        return <PageContainer variant="pulled-up"><LoadingCard message="Loading event…" /></PageContainer>;
    if (state.status === 'error')
        return <PageContainer variant="pulled-up"><ErrorCard text={state.message} retry={() => load(api)} /></PageContainer>;

    const { detail: d } = state;
    const isCoinIssuance = d.pallet === 'coinIssuance' || d.pallet === 'coinissuance';
    const phaseLabel =
        d.phase === 'initialization' ? 'Initialization (automatic)'
        : d.phase === 'finalization' ? 'Finalization (automatic)'
        : `Extrinsic #${d.phase}`;

    return (
        <PageContainer variant="pulled-up">
            {/* Header */}
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700 e-flex e-items-center e-gap-2">
                        {d.phase === 'initialization' && <Zap size={14} className="e-text-yellow-400" />}
                        Event Detail
                    </h6>
                    <h2 className="e-mb-0 e-break-all e-text-xl e-font-mono e-flex e-items-center e-gap-3">
                        <span className="e-bg-dk-gray-800 e-rounded e-px-2 e-py-1 e-text-sm">{d.pallet}</span>
                        <span className="e-text-dk-gray-700">·</span>
                        {d.method}
                        {isCoinIssuance && (
                            <Badge className="e-bg-accent-700 e-text-white e-text-xs e-shrink-0">CoinIssuance</Badge>
                        )}
                    </h2>
                </div>
            </div>

            {/* Overview */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">Overview</CardTitle>
                </CardHeader>
                <TableCardBody>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Block</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">
                            <Link
                                href={pickClusterParams(`/block/${d.blockNumber}`, searchParams ?? undefined)}
                                className="e-text-accent-700 hover:e-text-accent-500"
                            >
                                #{d.blockNumber.toLocaleString()}
                            </Link>
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Block Hash</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">{d.blockHash}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Event Index</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{d.blockNumber}-{d.eventIndex}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Phase</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right">
                            <Badge variant={d.phase === 'initialization' ? 'default' : 'secondary'}
                                className={d.phase === 'initialization' ? 'e-bg-yellow-600 e-text-white' : ''}>
                                {phaseLabel}
                            </Badge>
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Pallet</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right">
                            <span className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${isCoinIssuance ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-white'}`}>
                                {d.pallet}
                            </span>
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Event</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-text-xs">{d.method}</BaseTable.Cell>
                    </BaseTable.Row>
                    {d.invoker && (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Invoked By</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-text-xs">
                                <span className="e-bg-dk-gray-800 e-rounded e-px-1.5 e-py-0.5 e-text-dk-white">{d.invoker.pallet}</span>
                                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                <span>{d.invoker.method}</span>
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    )}
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Signed</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right">
                            <Badge variant="secondary" className="e-opacity-60">
                                {d.phase === 'initialization' || d.phase === 'finalization' ? 'Automatic' : 'Inherent / Signed'}
                            </Badge>
                        </BaseTable.Cell>
                    </BaseTable.Row>
                </TableCardBody>
            </Card>

            {/* Event Data */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">Event Data</CardTitle>
                </CardHeader>
                <TableCardBody>
                    {Object.keys(d.data).length === 0 ? (
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-text-dk-gray-700 e-text-center e-py-4" colSpan={2}>
                                No data fields
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    ) : (
                        Object.entries(d.data).map(([key, value]) => (
                            <BaseTable.Row key={key}>
                                <BaseTable.Cell className="e-w-2/5 e-font-mono e-text-xs e-text-dk-gray-700 e-align-top e-pt-4">
                                    {key}
                                </BaseTable.Cell>
                                <BaseTable.Cell className="e-text-right e-font-mono e-text-xs e-break-all">
                                    <EventFieldValue fieldKey={key} value={value} searchParams={searchParams} />
                                </BaseTable.Cell>
                            </BaseTable.Row>
                        ))
                    )}
                </TableCardBody>
            </Card>
        </PageContainer>
    );
}

// ─── Field renderer ─────────────────────────────────────────────────────────

function EventFieldValue({
    fieldKey,
    value,
    searchParams,
}: {
    fieldKey: string;
    value: unknown;
    searchParams: ReturnType<typeof useSearchParams>;
}): React.ReactElement {
    // Amount fields — display as NUC
    if ((fieldKey === 'amount' || fieldKey === 'freeBalance') && typeof value === 'string') {
        const raw = value.replace(/,/g, '');
        try {
            const planck = BigInt(raw);
            return <span>{formatNuc(planck)}</span>;
        } catch { /* fall through */ }
    }

    // Address fields — make clickable
    if ((fieldKey === 'who' || fieldKey === 'from' || fieldKey === 'to' || fieldKey === 'account') && typeof value === 'string') {
        const href = pickClusterParams(`/address/${value}`, searchParams ?? undefined);
        return (
            <Link href={href} className="e-text-accent-700 hover:e-text-accent-500 e-break-all">
                {value}
            </Link>
        );
    }

    if (value === null || value === undefined) return <span className="e-text-dk-gray-700">—</span>;
    if (typeof value === 'string') return <span>{value}</span>;
    if (typeof value === 'number') return <span>{value.toLocaleString()}</span>;
    if (typeof value === 'boolean') return <span className={value ? 'e-text-green-500' : 'e-text-red-400'}>{String(value)}</span>;

    return (
        <pre className="e-text-left e-whitespace-pre-wrap e-text-xs e-m-0 e-p-2 e-rounded e-bg-dk-gray-800 e-max-w-full e-overflow-auto">
            {JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}
        </pre>
    );
}

function formatNuc(planck: bigint): string {
    if (planck === 0n) return '0 NUC';
    const whole = planck / NUC;
    const frac  = planck % NUC;
    if (frac === 0n) return `${whole.toLocaleString()} NUC`;
    const fracStr = frac.toString().padStart(18, '0').slice(0, 4).replace(/0+$/, '');
    return `${whole.toLocaleString()}.${fracStr} NUC`;
}
