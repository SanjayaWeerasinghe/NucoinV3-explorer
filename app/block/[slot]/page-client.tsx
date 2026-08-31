'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { LoadingCard } from '@components/common/LoadingCard';
import { type SubstrateEvent, type SubstrateExtrinsic, useBlock, useFetchBlock } from '@providers/block';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import { pickClusterParams } from '@utils/url';
import Link from 'next/link';
import { notFound, useSearchParams } from 'next/navigation';
import React from 'react';
import { CheckCircle, XCircle } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { BaseTable } from '@/app/shared/ui/Table';
import { FetchStatus } from '@providers/block';

type Props = Readonly<{ params: { slot: string } }>;

export default function BlockExtrinsicsTabClient({ params: { slot } }: Props) {
    const blockNumber = Number(slot);
    if (isNaN(blockNumber) || blockNumber < 0 || blockNumber % 1 !== 0) notFound();

    const cachedBlock = useBlock(blockNumber);
    const fetchBlock = useFetchBlock();
    const { status } = useCluster();
    const searchParams = useSearchParams();

    React.useEffect(() => {
        if (!cachedBlock && status === ClusterStatus.Connected) fetchBlock(blockNumber);
    }, [blockNumber, status]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!cachedBlock || cachedBlock.status === FetchStatus.Fetching) {
        return <LoadingCard message="Loading extrinsics" />;
    }
    if (cachedBlock.status === FetchStatus.FetchFailed) {
        return <ErrorCard text="Failed to fetch block" retry={() => fetchBlock(blockNumber)} />;
    }
    if (!cachedBlock.data?.block) return null;

    const { extrinsics, events } = cachedBlock.data.block;

    const initEvents = events.filter(e => e.phase === 'initialization');
    const finalEvents = events.filter(e => e.phase === 'finalization');
    const extrinsicEvents = (idx: number) =>
        events.filter(e => typeof e.phase === 'object' && (e.phase as any).applyExtrinsic === idx);

    return (
        <PageContainer>
            {/* Initialization events (e.g. coinissuance on_initialize) */}
            {initEvents.length > 0 && (
                <Card ui="dashkit" className="e-mb-4">
                    <CardHeader ui="dashkit">
                        <CardTitle as="h4" ui="dashkit">
                            Initialization Events ({initEvents.length})
                        </CardTitle>
                    </CardHeader>
                    <div className="e-overflow-x-auto">
                        <table className="e-w-full e-text-sm">
                            <thead>
                                <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                    <th className="e-px-4 e-py-2 e-font-medium">#</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Pallet · Event</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Data</th>
                                </tr>
                            </thead>
                            <tbody>
                                {initEvents.map(ev => (
                                    <EventRow key={ev.index} ev={ev} />
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Extrinsics */}
            <Card ui="dashkit">
                <CardHeader ui="dashkit">
                    <CardTitle as="h4" ui="dashkit">
                        Extrinsics ({extrinsics.length})
                    </CardTitle>
                </CardHeader>
                {extrinsics.length === 0 ? (
                    <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">
                        No extrinsics in this block
                    </CardBody>
                ) : (
                    <div className="e-overflow-x-auto">
                        <table className="e-w-full e-text-sm">
                            <thead>
                                <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                    <th className="e-px-4 e-py-2 e-font-medium">Index</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Pallet · Call</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Signer</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Hash</th>
                                </tr>
                            </thead>
                            <tbody>
                                {extrinsics.map(ext => (
                                    <React.Fragment key={ext.index}>
                                        <ExtrinsicRow
                                            ext={ext}
                                            blockNumber={blockNumber}
                                            searchParams={searchParams}
                                        />
                                        {extrinsicEvents(ext.index).map(ev => (
                                            <tr key={ev.index} className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-bg-dk-gray-900">
                                                <td className="e-px-4 e-py-2 e-pl-8 e-text-dk-gray-700 e-text-xs">↳ event</td>
                                                <td className="e-px-4 e-py-2 e-font-mono e-text-xs" colSpan={3}>
                                                    <span className="e-bg-dk-gray-800 e-rounded e-px-1.5 e-py-0.5 e-text-dk-white">{ev.section}</span>
                                                    <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                                    <span className="e-text-dk-white">{ev.method}</span>
                                                    <span className="e-ml-2 e-text-dk-gray-700">{formatEventData(ev.data)}</span>
                                                </td>
                                            </tr>
                                        ))}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Finalization events */}
            {finalEvents.length > 0 && (
                <Card ui="dashkit" className="e-mt-4">
                    <CardHeader ui="dashkit">
                        <CardTitle as="h4" ui="dashkit">
                            Finalization Events ({finalEvents.length})
                        </CardTitle>
                    </CardHeader>
                    <div className="e-overflow-x-auto">
                        <table className="e-w-full e-text-sm">
                            <thead>
                                <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                    <th className="e-px-4 e-py-2 e-font-medium">#</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Pallet · Event</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Data</th>
                                </tr>
                            </thead>
                            <tbody>
                                {finalEvents.map(ev => (
                                    <EventRow key={ev.index} ev={ev} />
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
        </PageContainer>
    );
}

function formatEventData(data: Record<string, unknown>): string {
    try {
        return JSON.stringify(data);
    } catch {
        return '';
    }
}

function EventRow({ ev }: { ev: SubstrateEvent }) {
    return (
        <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800">
            <td className="e-px-4 e-py-3 e-font-mono e-text-dk-gray-700 e-text-xs">{ev.index}</td>
            <td className="e-px-4 e-py-3">
                <span className="e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 e-bg-dk-gray-800 e-text-dk-white">
                    {ev.section}
                </span>
                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                <span className="e-font-mono e-text-xs e-text-dk-white">{ev.method}</span>
            </td>
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700 e-break-all">
                {formatEventData(ev.data)}
            </td>
        </tr>
    );
}

function ExtrinsicRow({
    ext,
    blockNumber,
    searchParams,
}: {
    ext: SubstrateExtrinsic;
    blockNumber: number;
    searchParams: ReturnType<typeof useSearchParams>;
}) {
    const txPath = pickClusterParams(
        `/tx/${ext.hash}`,
        searchParams ?? undefined,
        new URLSearchParams({ block: String(blockNumber) }),
    );

    // Highlight NRA-specific custom pallets
    const isDnc = ext.section === 'digitalNotarizedContract' || ext.section === 'digital_notarized_contract';

    return (
        <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800">
            <td className="e-px-4 e-py-3 e-font-mono e-text-dk-gray-700">
                {blockNumber}-{ext.index}
            </td>
            <td className="e-px-4 e-py-3">
                <span
                    className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${isDnc ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-white'}`}
                >
                    {ext.section}
                </span>
                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                <span className="e-font-mono e-text-xs e-text-dk-white">{ext.method}</span>
                {!ext.isSigned && (
                    <Badge variant="secondary" className="e-ml-2 e-text-xs e-opacity-60">
                        inherent
                    </Badge>
                )}
            </td>
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs">
                {ext.signer ? (
                    <Link
                        href={pickClusterParams(`/address/${ext.signer}`, searchParams ?? undefined)}
                        className="e-text-accent-700 hover:e-text-accent-500 e-break-all"
                    >
                        {ext.signer.slice(0, 8)}…{ext.signer.slice(-6)}
                    </Link>
                ) : (
                    <span className="e-text-dk-gray-700">—</span>
                )}
            </td>
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs">
                <Link
                    href={txPath}
                    className="e-text-accent-700 hover:e-text-accent-500 e-break-all"
                >
                    {ext.hash.slice(0, 10)}…{ext.hash.slice(-8)}
                </Link>
            </td>
        </tr>
    );
}
