'use client';

import { TableCardBody } from '@components/common/TableCardBody';
import { StatsNotReady } from '@components/StatsNotReady';
import { ClusterStatsStatus, usePerformanceInfo } from '@providers/stats/nraChainStats';
import { PerformanceInfo } from '@providers/stats/nraChainStats';
import { BarElement, CategoryScale, Chart, ChartData, ChartOptions, LinearScale, Tooltip } from 'chart.js';
import React from 'react';
import { Bar } from 'react-chartjs-2';
import CountUp from 'react-countup';

import { Button } from '@/app/components/shared/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { BaseTable } from '@/app/shared/ui/Table';

Chart.register(BarElement, CategoryScale, LinearScale, Tooltip);

const EPS_UPDATE_SEC = 6; // matches Aura block time

type Series = 'short' | 'medium' | 'long';
type SetSeries = (series: Series) => void;

const SERIES: Series[] = ['short', 'medium', 'long'];
const SERIES_INFO: Record<Series, { interval: string; label: (i: number) => number }> = {
    long: { interval: '6h', label: i => i * 12 },
    medium: { interval: '2h', label: i => i * 4 },
    short: { interval: '30m', label: i => i },
};

export function LiveExtrinsicsStatsCard() {
    const [series, setSeries] = React.useState<Series>('short');
    return (
        <Card ui="dashkit" className="e-mb-3 e-flex e-grow e-flex-col md:e-mb-6">
            <CardHeader ui="dashkit">
                <CardTitle as="h4" ui="dashkit">
                    Live Extrinsics Stats
                </CardTitle>
            </CardHeader>
            <EpsCardBody series={series} setSeries={setSeries} />
        </Card>
    );
}

function EpsCardBody({ series, setSeries }: { series: Series; setSeries: SetSeries }) {
    const performanceInfo = usePerformanceInfo();
    if (performanceInfo.status !== ClusterStatsStatus.Ready) {
        return <StatsNotReady error={performanceInfo.status === ClusterStatsStatus.Error} />;
    }
    return <EpsBarChart performanceInfo={performanceInfo} series={series} setSeries={setSeries} />;
}

const EPS_CHART_OPTIONS = (historyMaxEps: number): ChartOptions<'bar'> => ({
    animation: false,
    interaction: { intersect: false, mode: 'index' },
    maintainAspectRatio: false,
    plugins: {
        tooltip: {
            enabled: false,
            external(context) {
                let tooltipEl = document.getElementById('chartjs-tooltip');
                if (!tooltipEl) {
                    tooltipEl = document.createElement('div');
                    tooltipEl.id = 'chartjs-tooltip';
                    tooltipEl.innerHTML = '<div class="content"></div>';
                    document.body.appendChild(tooltipEl);
                }
                const tooltipModel = context.tooltip;
                if (tooltipModel.opacity === 0) {
                    tooltipEl.style.opacity = '0';
                    return;
                }
                tooltipEl.classList.remove('above', 'below', 'no-transform');
                tooltipEl.classList.add(tooltipModel.yAlign || 'no-transform');
                if (tooltipModel.body) {
                    const { label, raw } = tooltipModel.dataPoints[0];
                    const content = tooltipEl.querySelector('div');
                    if (content) {
                        content.innerHTML = `<div class="value">${raw} EPS</div><div class="label">${label}</div>`;
                    }
                }
                const pos = context.chart.canvas.getBoundingClientRect();
                tooltipEl.style.opacity = '1';
                tooltipEl.style.position = 'absolute';
                tooltipEl.style.left = `${pos.left + window.pageXOffset + tooltipModel.caretX}px`;
                tooltipEl.style.top = `${pos.top + window.pageYOffset + tooltipModel.caretY}px`;
                tooltipEl.style.pointerEvents = 'none';
            },
            intersect: false,
        },
    },
    resizeDelay: 0,
    scales: {
        x: { grid: { display: false }, ticks: { display: false } },
        y: {
            grid: { display: false },
            min: 0,
            suggestedMax: historyMaxEps,
            ticks: {
                count: 10,
                display: true,
                font: { size: 10 },
                precision: 0,
                stepSize: Math.max(1, Math.ceil(historyMaxEps / 10)),
                textStrokeColor: '#EEE',
            },
        },
    },
});

function EpsBarChart({
    performanceInfo,
    series,
    setSeries,
}: {
    performanceInfo: PerformanceInfo;
    series: Series;
    setSeries: SetSeries;
}) {
    const { perfHistory, avgTps, historyMaxTps } = performanceInfo;
    const averageEps = Math.round(avgTps != null ? avgTps : 0).toLocaleString('en-US');
    const seriesData = perfHistory[series];
    const chartOptions = React.useMemo<ChartOptions<'bar'>>(() => EPS_CHART_OPTIONS(historyMaxTps), [historyMaxTps]);
    const seriesLength = seriesData.length;

    const chartData: ChartData<'bar'> = {
        datasets: [
            {
                backgroundColor: '#7C3AED',
                borderWidth: 0,
                data: seriesData.map(val => val || 0),
                hoverBackgroundColor: '#9F67FF',
            },
        ],
        labels: seriesData.map((_, i) => `${SERIES_INFO[series].label(seriesLength - i)}min ago`),
    };

    return (
        <div className="e-flex e-grow e-flex-col">
            <TableCardBody layout="expanded" className="[&_td:first-child]:!e-w-2/5 md:[&_td:first-child]:!e-w-auto">
                <BaseTable.Row>
                    <BaseTable.Cell className="e-w-full">Extrinsic count</BaseTable.Cell>
                    <BaseTable.Cell className="e-text-right e-font-mono">
                        <AnimatedExtrinsicCount info={performanceInfo} />
                    </BaseTable.Cell>
                </BaseTable.Row>
                <BaseTable.Row>
                    <BaseTable.Cell className="e-w-full">Extrinsics per second (EPS)</BaseTable.Cell>
                    <BaseTable.Cell className="e-text-right e-font-mono">{averageEps}</BaseTable.Cell>
                </BaseTable.Row>
            </TableCardBody>

            <hr className="e-my-0" />

            <CardBody ui="dashkit" className="e-flex e-grow e-flex-col e-py-3">
                <div className="e-flex e-w-full e-justify-between e-items-center">
                    <span className="e-mb-0">EPS history</span>
                    <div>
                        {SERIES.map(key => (
                            <Button
                                key={key}
                                ui="dashkit"
                                variant="white"
                                size="sm"
                                active={series === key}
                                className="e-ml-1.5"
                                onClick={() => setSeries(key)}
                            >
                                {SERIES_INFO[key].interval}
                            </Button>
                        ))}
                    </div>
                </div>

                <div id="perf-history" className="e-mt-3 e-grow" style={{ minHeight: '200px' }}>
                    <Bar data={chartData} options={chartOptions} style={{ height: '100%' }} />
                </div>

                <p className="e-mt-3 e-mb-0 e-text-center e-text-xs e-text-dk-gray-700">
                    Extrinsics per second on the NRA Freedom Blockchain — updated every block (~6s)
                </p>
            </CardBody>
        </div>
    );
}

function AnimatedExtrinsicCount({ info }: { info: PerformanceInfo }) {
    const countRef = React.useRef(0);
    const stateRef = React.useRef({ lastUpdate: 0, period: 0, start: 0 });
    const state = stateRef.current;

    const { transactionCount, avgTps } = info;
    const count = Number(transactionCount);

    if (count !== countRef.current) {
        if (state.lastUpdate > 0) {
            const elapsed = Date.now() - state.lastUpdate;
            const elapsedPeriods = elapsed / (EPS_UPDATE_SEC * 1000);
            state.start = Math.floor(state.start + elapsedPeriods * state.period);
            state.period = Math.max(count - state.start, 1);
        } else {
            state.period = EPS_UPDATE_SEC * (avgTps != null ? avgTps : 0);
            state.start = count - state.period;
        }
        state.lastUpdate = Date.now();
        countRef.current = count;
    }

    const COUNT_PERIODS = 3;
    return (
        <CountUp
            start={state.start}
            end={state.start + COUNT_PERIODS * state.period}
            duration={EPS_UPDATE_SEC * COUNT_PERIODS}
            delay={0}
            useEasing={false}
            preserveValue
            separator=","
        />
    );
}
