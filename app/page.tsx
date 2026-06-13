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
} from '@providers/stats/nraChainStats';
import { ClusterStatus } from '@utils/cluster';
import { slotsToHumanString } from '@utils/index';
import { percentage } from '@utils/math';
import Link from 'next/link';
import React from 'react';
import { Activity, Box, Clock, Zap } from 'react-feather';

import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { useClusterPath } from '@utils/url';

export default function Page() {
    return (
        <StatsProvider>
            <div className="container e-mt-4">
                <HeroStatsRow />
                <div className="e-flex e-flex-col lg:e-flex-row lg:e-gap-6 e-mt-2">
                    <div className="e-w-full lg:e-w-1/2">
                        <ChainStatsCard />
                    </div>
                    <div className="e-w-full lg:e-w-1/2">
                        <LiveExtrinsicsStatsCard />
                    </div>
                </div>
            </div>
        </StatsProvider>
    );
}

// ─── Hero stat mini-cards ─────────────────────────────────────────────────────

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

    return (
        <div className="e-grid e-grid-cols-2 lg:e-grid-cols-4 e-gap-3 e-mb-6">
            <HeroCard
                icon={<Box size={16} />}
                label="Best Block"
                value={bestBlock !== null ? <BlockLink block={bestBlock} /> : '—'}
                live
            />
            <HeroCard
                icon={<Activity size={16} />}
                label="Finalized Block"
                value={finalizedBlock !== null ? finalizedBlock.toLocaleString() : '—'}
            />
            <HeroCard
                icon={<Clock size={16} />}
                label="Avg Block Time"
                value={avgBlockMs !== null ? `${avgBlockMs.toLocaleString()} ms` : '—'}
            />
            <HeroCard
                icon={<Zap size={16} />}
                label="Extrinsics / s"
                value={eps !== null ? eps.toLocaleString() : '—'}
                live
            />
        </div>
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

// ─── Live Chain Stats table ────────────────────────────────────────────────────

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

    if (
        dashboardInfo.status !== ClusterStatsStatus.Ready ||
        performanceInfo.status !== ClusterStatsStatus.Ready
    ) {
        const error =
            dashboardInfo.status === ClusterStatsStatus.Error ||
            performanceInfo.status === ClusterStatsStatus.Error;
        return (
            <Card ui="dashkit" flex="grow" className="e-mb-3 md:e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h4" ui="dashkit">
                        Live Chain Stats
                    </CardTitle>
                </CardHeader>
                <StatsNotReady error={error} />
            </Card>
        );
    }

    const { avgSlotTime_1min, avgSlotTime_1h, epochInfo, blockTime, chainName, specVersion, finalizedBlock } =
        dashboardInfo;
    const { slotIndex, slotsInEpoch, absoluteSlot, epoch } = epochInfo;

    const recentBlockMs = Math.round(avgSlotTime_1min);
    const hourlyBlockMs = Math.round(avgSlotTime_1h);
    const sessionProgressPct = `${percentage(slotIndex, slotsInEpoch, 2).toFixed(1)}%`;
    const sessionTimeRemaining = slotsToHumanString(Number(slotsInEpoch - slotIndex), hourlyBlockMs);

    return (
        <Card ui="dashkit" flex="grow" className="e-mb-3 md:e-mb-6">
            <CardHeader ui="dashkit">
                <CardTitle as="h4" ui="dashkit">
                    Live Chain Stats
                </CardTitle>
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
                <tr>
                    <td className="e-w-full">Block Time (recent)</td>
                    <td className="e-text-right e-font-mono">{recentBlockMs} ms</td>
                </tr>
                <tr>
                    <td className="e-w-full">Block Time (avg)</td>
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
