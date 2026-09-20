'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { Slot } from '@components/common/Slot';
import { TableCardBody } from '@components/common/TableCardBody';
import { TimestampToggle } from '@components/common/TimestampToggle';
import { LiveExtrinsicsStatsCard } from '@components/LiveTransactionStatsCard';
import { StatsNotReady } from '@components/StatsNotReady';
import { useCluster } from '@providers/cluster';
import { StatsProvider } from '@providers/stats';
import {
    ClusterStatsStatus,
    useDashboardInfo,
    usePerformanceInfo,
    useStatsProvider,
} from '@providers/stats/nucChainStats';
import { ClusterStatus } from '@utils/cluster';
import { displayTimestamp } from '@utils/date';
import { slotsToHumanString } from '@utils/index';
import { percentage } from '@utils/math';
import { pickClusterParams } from '@utils/url';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Box, ChevronLeft, ChevronRight, Clock, Layers, Zap } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { useClusterPath } from '@utils/url';
import type { IndexedBlock, BlocksCursor } from '@/app/shared/lib/indexer-db';

export default function Page() {
    return (
        <StatsProvider>
            <div className="container e-mt-4">
                <HeroStatsRow />
                <div className="e-flex e-flex-col lg:e-flex-row lg:e-gap-6">
                    <div className="e-w-full lg:e-w-1/2">
                        <ChainStatsCard />
                    </div>
                    <div className="e-w-full lg:e-w-1/2">
                        <LiveExtrinsicsStatsCard />
                    </div>
                </div>
                <RecentBlocksCard />
            </div>
        </StatsProvider>
    );
}

// ─── Hero stat cards ─────────────────────────────────────────────────────────

function HeroStatsRow() {
    const dashboardInfo = useDashboardInfo();
    const performanceInfo = usePerformanceInfo();
    const { setActive } = useStatsProvider();
    const { cluster } = useCluster();

    React.useEffect(() => {
        setActive(true);
        return () => setActive(false);
    }, [setActive, cluster]);

    const isReady = dashboardInfo.status === ClusterStatsStatus.Ready;

    const bestBlock = isReady ? dashboardInfo.epochInfo.absoluteSlot : null;
    const finalizedBlock = isReady ? (dashboardInfo.finalizedBlock ?? dashboardInfo.epochInfo.blockHeight) : null;
    const avgBlockMs = isReady ? Math.round(dashboardInfo.avgSlotTime_1min) : null;
    const eps = isReady && performanceInfo.avgTps != null ? Math.round(performanceInfo.avgTps) : null;
    const totalSupplyFormatted = isReady && dashboardInfo.totalSupply != null
        ? formatSupply(dashboardInfo.totalSupply, dashboardInfo.tokenDecimals ?? 12, dashboardInfo.tokenSymbol ?? '')
        : null;

    return (
        <div className="e-grid e-grid-cols-2 lg:e-grid-cols-3 xl:e-grid-cols-5 e-gap-3 e-mb-6">
            <HeroCard
                icon={<Box size={16} />}
                label="Best Block"
                value={bestBlock !== null ? <BlockLink block={bestBlock} /> : <HeroSpinner />}
                live
            />
            <HeroCard
                icon={<Activity size={16} />}
                label="Finalized Block"
                value={finalizedBlock !== null ? finalizedBlock.toLocaleString() : <HeroSpinner />}
            />
            <HeroCard
                icon={<Clock size={16} />}
                label="Avg Block Time"
                value={avgBlockMs !== null ? `${avgBlockMs.toLocaleString()} ms` : <HeroSpinner />}
            />
            <HeroCard
                icon={<Zap size={16} />}
                label="Extrinsics / s"
                value={eps !== null ? eps.toLocaleString() : <HeroSpinner />}
                live
            />
            <HeroCard
                icon={<Layers size={16} />}
                label="Total Supply"
                value={totalSupplyFormatted !== null ? totalSupplyFormatted : <HeroSpinner />}
            />
        </div>
    );
}

function formatSupply(planck: bigint, decimals: number, symbol: string): string {
    const divisor = 10n ** BigInt(decimals);
    const whole = planck / divisor;
    const frac = planck % divisor;
    // Show up to 2 decimal places
    const fracStr = frac.toString().padStart(decimals, '0').slice(0, 2);
    const wholeFormatted = whole.toLocaleString();
    const base = fracStr === '00' ? wholeFormatted : `${wholeFormatted}.${fracStr}`;
    return symbol ? `${base} ${symbol}` : base;
}

function HeroSpinner() {
    return (
        <svg className="e-animate-spin e-text-accent-700" width="20" height="20" viewBox="0 0 32 32" fill="none" aria-label="Loading">
            <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="3" strokeOpacity="0.2" />
            <path d="M16 3a13 13 0 0 1 13 13" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
    );
}

function HeroCard({
    icon,
    label,
    value,
    live = false,
}: {
    icon: React.ReactNode;
    label: string;
    value: React.ReactNode;
    live?: boolean;
}) {
    return (
        <Card ui="dashkit">
            <CardBody ui="dashkit" className="e-py-4">
                <div className="e-flex e-items-center e-gap-1.5 e-text-dk-gray-700 e-text-xs e-mb-2">
                    {icon}
                    <span className="e-uppercase e-tracking-wide">{label}</span>
                    {live && (
                        <span className="e-ml-auto e-flex e-items-center e-gap-1">
                            <span className="e-inline-block e-h-1.5 e-w-1.5 e-rounded-full e-bg-green-500 e-animate-pulse" />
                            <span className="e-text-[10px] e-text-green-500">LIVE</span>
                        </span>
                    )}
                </div>
                <div className="e-text-xl e-font-bold e-font-mono e-text-dk-white">{value}</div>
            </CardBody>
        </Card>
    );
}

function BlockLink({ block }: { block: bigint }) {
    const path = useClusterPath({ pathname: `/block/${block}` });
    return (
        <Link href={path} className="e-text-accent-700 hover:e-text-accent-500">
            #{block.toLocaleString()}
        </Link>
    );
}

// ─── Chain Stats table ────────────────────────────────────────────────────────

function ChainStatsCard() {
    const dashboardInfo = useDashboardInfo();
    const performanceInfo = usePerformanceInfo();
    const { setActive, retry } = useStatsProvider();
    const { cluster, status: clusterStatus } = useCluster();

    React.useEffect(() => {
        setActive(true);
        return () => setActive(false);
    }, [setActive, cluster]);

    if (clusterStatus === ClusterStatus.Failure) {
        return <ErrorCard text="Could not connect to node" retry={retry} />;
    }

    if (dashboardInfo.status !== ClusterStatsStatus.Ready) {
        const error = dashboardInfo.status === ClusterStatsStatus.Error;
        return (
            <Card ui="dashkit" flex="grow" className="e-mb-3 md:e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h4" ui="dashkit">Live Chain Stats</CardTitle>
                </CardHeader>
                <StatsNotReady error={error} />
            </Card>
        );
    }

    const { avgSlotTime_1min, avgSlotTime_1h, epochInfo, blockTime, chainName, specVersion, finalizedBlock, totalSupply, tokenDecimals, tokenSymbol } =
        dashboardInfo;
    const { slotIndex, slotsInEpoch, absoluteSlot, epoch } = epochInfo;

    const recentBlockMs = Math.round(avgSlotTime_1min);
    const hourlyBlockMs = Math.round(avgSlotTime_1h);
    const sessionProgressPct = `${percentage(slotIndex, slotsInEpoch, 2).toFixed(1)}%`;
    const sessionTimeRemaining = slotsToHumanString(Number(slotsInEpoch - slotIndex), hourlyBlockMs);

    return (
        <Card ui="dashkit" flex="grow" className="e-mb-3 md:e-mb-6">
            <CardHeader ui="dashkit">
                <CardTitle as="h4" ui="dashkit">Live Chain Stats</CardTitle>
            </CardHeader>
            <TableCardBody layout="expanded" className="[&_td:first-child]:!e-w-2/5 md:[&_td:first-child]:!e-w-auto">
                {chainName && (
                    <tr>
                        <td className="e-w-full">Chain</td>
                        <td className="e-text-right e-font-mono">{chainName}</td>
                    </tr>
                )}
                {specVersion !== undefined && (
                    <tr>
                        <td className="e-w-full">Runtime Version</td>
                        <td className="e-text-right e-font-mono">{specVersion}</td>
                    </tr>
                )}
                <tr>
                    <td className="e-w-full">Best Block</td>
                    <td className="e-text-right e-font-mono">
                        <Slot slot={absoluteSlot} link />
                    </td>
                </tr>
                {finalizedBlock !== undefined && (
                    <tr>
                        <td className="e-w-full">Finalized Block</td>
                        <td className="e-text-right e-font-mono">
                            <Slot slot={finalizedBlock} />
                        </td>
                    </tr>
                )}
                {blockTime && (
                    <tr>
                        <td className="e-w-full">Block Timestamp</td>
                        <td className="e-text-right e-font-mono">
                            <TimestampToggle unixTimestamp={blockTime} shorter />
                        </td>
                    </tr>
                )}
                {totalSupply != null && (
                    <tr>
                        <td className="e-w-full">Total Supply</td>
                        <td className="e-text-right e-font-mono">
                            {formatSupply(totalSupply, tokenDecimals ?? 12, tokenSymbol ?? '')}
                        </td>
                    </tr>
                )}
                <tr>
                    <td className="e-w-full">Block Time (recent)</td>
                    <td className="e-text-right e-font-mono">{recentBlockMs} ms</td>
                </tr>
                <tr>
                    <td className="e-w-full">Block Time (target)</td>
                    <td className="e-text-right e-font-mono">{hourlyBlockMs} ms</td>
                </tr>
                <tr>
                    <td className="e-w-full">Session</td>
                    <td className="e-text-right e-font-mono">{epoch.toLocaleString()}</td>
                </tr>
                <tr>
                    <td className="e-w-full">Session Progress</td>
                    <td className="e-text-right e-font-mono">
                        <span>{sessionProgressPct}</span>
                        <SessionProgressBar pct={Number(percentage(slotIndex, slotsInEpoch, 2))} />
                    </td>
                </tr>
                <tr>
                    <td className="e-w-full">Session Time Remaining</td>
                    <td className="e-text-right e-font-mono">~{sessionTimeRemaining}</td>
                </tr>
            </TableCardBody>
        </Card>
    );
}

function SessionProgressBar({ pct }: { pct: number }) {
    return (
        <div className="e-mt-1 e-h-1 e-w-full e-rounded-full e-bg-dk-gray-700-dark">
            <div
                className="e-h-1 e-rounded-full e-bg-accent-700 e-transition-all e-duration-500"
                style={{ width: `${Math.min(pct, 100)}%` }}
            />
        </div>
    );
}

// ─── Recent Blocks — paginated, backed by the indexed DB ──────────────────────

const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = typeof PAGE_SIZES[number];
const LIVE_POLL_MS = 6000;

async function fetchBlocksPage(cursor: BlocksCursor, pageSize: PageSize) {
    const params = new URLSearchParams({ pageSize: String(pageSize) });
    if (cursor != null) params.set('cursor', String(cursor));
    const res = await fetch(`/api/blocks?${params.toString()}`);
    if (!res.ok) throw new Error(`Failed to load blocks (${res.status})`);
    return res.json() as Promise<{ rows: IndexedBlock[]; nextCursor: BlocksCursor }>;
}

function RecentBlocksCard() {
    const { status: clusterStatus } = useCluster();
    const searchParams = useSearchParams();

    const [blocks, setBlocks] = useState<IndexedBlock[]>([]);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [fetching, setFetching] = useState(true);
    const [pageSize, setPageSize] = useState<PageSize>(25);
    const [pageIndex, setPageIndex] = useState(0);

    const cursorStack = useRef<BlocksCursor[]>([null]);
    const fetchIdRef = useRef(0);

    const load = useCallback(async (cursor: BlocksCursor, size: PageSize) => {
        const id = ++fetchIdRef.current;
        setFetching(true);
        try {
            const page = await fetchBlocksPage(cursor, size);
            if (fetchIdRef.current !== id) return;
            setBlocks(page.rows);
            setErrorMsg(null);
        } catch (err: unknown) {
            if (fetchIdRef.current !== id) return;
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load blocks');
        } finally {
            if (fetchIdRef.current === id) setFetching(false);
        }
    }, []);

    useEffect(() => {
        load(null, pageSize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (pageIndex !== 0) return;
        const interval = setInterval(() => load(null, pageSize), LIVE_POLL_MS);
        return () => clearInterval(interval);
    }, [pageIndex, pageSize, load]);

    const navigate = useCallback((newIndex: number) => {
        setPageIndex(newIndex);
        load(cursorStack.current[newIndex], pageSize);
    }, [pageSize, load]);

    const goOlder = useCallback(() => {
        const lastRow = blocks[blocks.length - 1];
        if (!lastRow) return;
        const newIndex = pageIndex + 1;
        if (cursorStack.current.length <= newIndex) cursorStack.current.push(lastRow.number);
        else cursorStack.current[newIndex] = lastRow.number;
        navigate(newIndex);
    }, [pageIndex, blocks, navigate]);

    const changePageSize = useCallback((size: PageSize) => {
        setPageSize(size);
        cursorStack.current = [null];
        setPageIndex(0);
        load(null, size);
    }, [load]);

    if (clusterStatus === ClusterStatus.Failure) return null;
    if (blocks.length === 0 && fetching && !errorMsg) {
        return (
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h4" ui="dashkit">
                        <Box size={14} className="e-mr-1.5 e-inline-block e-align-middle" />
                        Recent Blocks
                    </CardTitle>
                </CardHeader>
                <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">Loading…</CardBody>
            </Card>
        );
    }
    if (errorMsg) return <ErrorCard text={errorMsg} retry={() => load(cursorStack.current[pageIndex], pageSize)} />;

    const isFirstPage = pageIndex === 0;
    const isLastPage = blocks.length < pageSize;

    return (
        <Card ui="dashkit" className="e-mb-6">
            <CardHeader ui="dashkit">
                <div className="e-flex e-items-center e-justify-between e-flex-wrap e-gap-3">
                    <CardTitle as="h4" ui="dashkit">
                        <Box size={14} className="e-mr-1.5 e-inline-block e-align-middle" />
                        Recent Blocks
                        {isFirstPage && (
                            <span className="e-ml-2 e-inline-block e-h-2 e-w-2 e-rounded-full e-bg-green-500 e-animate-pulse e-align-middle" />
                        )}
                    </CardTitle>
                    <div className="e-flex e-items-center e-gap-3">
                        <div className="e-flex e-items-center e-gap-2 e-text-xs e-text-dk-gray-700">
                            <span>Per page:</span>
                            {PAGE_SIZES.map(s => (
                                <button
                                    key={s}
                                    onClick={() => changePageSize(s)}
                                    disabled={fetching}
                                    className={`e-px-3 e-py-1 e-rounded e-text-xs e-font-mono e-transition-colors disabled:e-opacity-50 ${
                                        pageSize === s
                                            ? 'e-bg-accent-700 e-text-dk-white'
                                            : 'e-bg-dk-gray-800 e-text-dk-gray-700 hover:e-text-dk-white'
                                    }`}
                                >
                                    {s}
                                </button>
                            ))}
                        </div>
                        <Link
                            href={pickClusterParams('/block', searchParams ?? undefined)}
                            className="e-text-xs e-text-accent-700 hover:e-text-accent-500"
                        >
                            View all →
                        </Link>
                    </div>
                </div>
            </CardHeader>

            <div className="e-overflow-x-auto">
                <table className="e-w-full e-text-sm">
                    <thead>
                        <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                            <th className="e-px-4 e-py-2 e-font-medium">Block</th>
                            <th className="e-px-4 e-py-2 e-font-medium">Time</th>
                            <th className="e-px-4 e-py-2 e-font-medium">Extrinsics</th>
                            <th className="e-px-4 e-py-2 e-font-medium e-hidden md:e-table-cell">Author</th>
                            <th className="e-px-4 e-py-2 e-font-medium e-hidden lg:e-table-cell">Hash</th>
                        </tr>
                    </thead>
                    <tbody>
                        {blocks.map((b, i) => {
                            const blockPath = pickClusterParams(`/block/${b.number}`, searchParams ?? undefined);
                            return (
                                <tr key={b.number} className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800 e-transition-colors">
                                    <td className="e-px-4 e-py-3 e-font-mono e-font-bold">
                                        <Link href={blockPath} className="e-text-accent-700 hover:e-text-accent-500">
                                            #{b.number.toLocaleString()}
                                        </Link>
                                        {isFirstPage && i === 0 && (
                                            <Badge className="e-ml-2 e-bg-green-900 e-text-green-400 e-text-[10px]">latest</Badge>
                                        )}
                                    </td>
                                    <td className="e-px-4 e-py-3 e-text-dk-gray-700 e-text-xs">
                                        {b.timestamp ? displayTimestamp(new Date(b.timestamp).getTime(), true) : '—'}
                                    </td>
                                    <td className="e-px-4 e-py-3 e-font-mono">{b.extrinsicsCount}</td>
                                    <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden md:e-table-cell">
                                        {b.author
                                            ? <span className="e-text-dk-gray-700">{b.author.slice(0, 8)}…{b.author.slice(-6)}</span>
                                            : <span className="e-text-dk-gray-700">—</span>}
                                    </td>
                                    <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700 e-hidden lg:e-table-cell">
                                        {b.hash.slice(0, 14)}…{b.hash.slice(-8)}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Pagination footer */}
            <div className="e-px-4 e-py-3 e-border-0 e-border-t e-border-solid e-border-dk-gray-700-dark e-flex e-items-center e-justify-between">
                <button
                    onClick={() => navigate(pageIndex - 1)}
                    disabled={isFirstPage || fetching}
                    className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                >
                    <ChevronLeft size={14} />
                    Newer
                </button>

                <span className="e-text-xs e-text-dk-gray-700">Page {pageIndex + 1}</span>

                <button
                    onClick={goOlder}
                    disabled={isLastPage || fetching}
                    className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                >
                    Older
                    <ChevronRight size={14} />
                </button>
            </div>
        </Card>
    );
}
