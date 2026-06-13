'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { LoadingCard } from '@components/common/LoadingCard';
import { BlockProvider, FetchStatus, useBlock, useFetchBlock } from '@providers/block';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import { displayTimestamp, displayTimestampUtc } from '@utils/date';
import { notFound, useSearchParams } from 'next/navigation';
import React, { PropsWithChildren, use } from 'react';

import { Card, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { type NavigationTab, NavigationTabs } from '@/app/shared/ui/navigation-tabs';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { StickyHeader } from '@/app/shared/ui/sticky-header/StickyHeader';
import { BaseTable } from '@/app/shared/ui/Table';
import { TableCardBody } from '@/app/components/common/TableCardBody';
import { pickClusterParams } from '@/app/utils/url';

type SlotParams = { slot: string };
type Props = PropsWithChildren<{ params: Promise<SlotParams> }>;
type InnerProps = PropsWithChildren<{ params: SlotParams }>;

function BlockLayoutInner({ children, params: { slot } }: InnerProps) {
    const blockNumber = Number(slot);
    if (isNaN(blockNumber) || blockNumber < 0 || blockNumber >= Number.MAX_SAFE_INTEGER || blockNumber % 1 !== 0) {
        notFound();
    }

    const cachedBlock = useBlock(blockNumber);
    const fetchBlock = useFetchBlock();
    const { status } = useCluster();
    const refresh = () => fetchBlock(blockNumber);

    React.useEffect(() => {
        if (!cachedBlock && status === ClusterStatus.Connected) refresh();
    }, [blockNumber, status]); // eslint-disable-line react-hooks/exhaustive-deps

    let content: React.ReactNode;

    if (!cachedBlock || cachedBlock.status === FetchStatus.Fetching) {
        content = <LoadingCard message="Loading block" />;
    } else if (cachedBlock.data === undefined || cachedBlock.status === FetchStatus.FetchFailed) {
        content = <ErrorCard retry={refresh} text="Failed to fetch block" />;
    } else if (cachedBlock.data.block === undefined) {
        content = <ErrorCard retry={refresh} text={`Block ${blockNumber} was not found`} />;
    } else {
        const { block } = cachedBlock.data;

        content = (
            <>
                <Card ui="dashkit">
                    <CardHeader ui="dashkit">
                        <CardTitle as="h3" ui="dashkit">
                            Overview
                        </CardTitle>
                    </CardHeader>
                    <TableCardBody>
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Block Number</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono">
                                #{block.number.toLocaleString()}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Block Hash</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                                {block.hash}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Parent Hash</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                                {block.parentHash}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">State Root</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                                {block.stateRoot}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Extrinsics Root</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                                {block.extrinsicsRoot}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                        {block.timestamp ? (
                            <>
                                <BaseTable.Row>
                                    <BaseTable.Cell>Timestamp (Local)</BaseTable.Cell>
                                    <BaseTable.Cell className="e-text-right e-font-mono">
                                        {displayTimestamp(block.timestamp, true)}
                                    </BaseTable.Cell>
                                </BaseTable.Row>
                                <BaseTable.Row>
                                    <BaseTable.Cell>Timestamp (UTC)</BaseTable.Cell>
                                    <BaseTable.Cell className="e-text-right e-font-mono">
                                        {displayTimestampUtc(block.timestamp, true)}
                                    </BaseTable.Cell>
                                </BaseTable.Row>
                            </>
                        ) : (
                            <BaseTable.Row>
                                <BaseTable.Cell className="e-w-full">Timestamp</BaseTable.Cell>
                                <BaseTable.Cell className="e-text-right">Unavailable</BaseTable.Cell>
                            </BaseTable.Row>
                        )}
                        {block.author && (
                            <BaseTable.Row>
                                <BaseTable.Cell className="e-w-full">Block Author (Aura)</BaseTable.Cell>
                                <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                                    {block.author}
                                </BaseTable.Cell>
                            </BaseTable.Row>
                        )}
                        <BaseTable.Row>
                            <BaseTable.Cell className="e-w-full">Extrinsics</BaseTable.Cell>
                            <BaseTable.Cell className="e-text-right e-font-mono">
                                {block.extrinsics.length}
                            </BaseTable.Cell>
                        </BaseTable.Row>
                    </TableCardBody>
                </Card>
                <MoreSection blockNumber={blockNumber}>{children}</MoreSection>
            </>
        );
    }

    return (
        <PageContainer variant="pulled-up">
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700">Details</h6>
                    <h2 className="e-mb-0">Block #{blockNumber.toLocaleString()}</h2>
                </div>
            </div>
            {content}
        </PageContainer>
    );
}

export default function BlockLayout(props: Props) {
    const params = use(props.params);
    return (
        <BlockProvider>
            <BlockLayoutInner params={params}>{props.children}</BlockLayoutInner>
        </BlockProvider>
    );
}

const TABS: NavigationTab[] = [{ path: '', title: 'Extrinsics' }];

function MoreSection({ children, blockNumber }: { children: React.ReactNode; blockNumber: number }) {
    const searchParams = useSearchParams();
    const buildHref = React.useCallback(
        (path: string) => pickClusterParams(`/block/${blockNumber}/${path}`, searchParams ?? undefined),
        [blockNumber, searchParams],
    );

    return (
        <>
            <StickyHeader>
                <PageContainer>
                    <NavigationTabs buildHref={buildHref} tabs={TABS} />
                </PageContainer>
            </StickyHeader>
            {children}
        </>
    );
}
