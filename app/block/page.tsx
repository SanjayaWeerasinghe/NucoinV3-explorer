'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { LoadingCard } from '@components/common/LoadingCard';
import { useApi } from '@providers/api';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import { displayTimestamp } from '@utils/date';
import { pickClusterParams } from '@utils/url';
import { ApiPromise } from '@polkadot/api';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, ChevronLeft, ChevronRight } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';

const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = typeof PAGE_SIZES[number];

type BlockRow = {
    number: number;
    hash: string;
    timestamp: number | null;
    extrinsicCount: number;
    author: string | null;
};

function extractAuraSlot(logs: any[]): bigint | null {
    for (const log of logs) {
        try {
            if (log.isPreRuntime) {
                const [engineId, data] = log.asPreRuntime;
                if (engineId.toString() === 'aura') {
                    const buf = Buffer.from(data.slice(2), 'hex');
                    return buf.readBigUInt64LE(0);
                }
            }
        } catch { /* ignore */ }
    }
    return null;
}

async function fetchBlockRow(api: ApiPromise, number: number): Promise<BlockRow | null> {
    try {
        const hash = await api.rpc.chain.getBlockHash(number);
        if (hash.isEmpty) return null;
        const [{ block }, tsCodec] = await Promise.all([
            api.rpc.chain.getBlock(hash),
            api.query.timestamp.now.at(hash),
        ]);
        const ts = Number(tsCodec.toString()) || null;
        let author: string | null = null;
        try {
            const validators = await (api.query as any).aura?.authorities.at?.(hash);
            if (validators) {
                const slot = extractAuraSlot(block.header.digest.logs);
                if (slot !== null) author = validators[Number(slot) % validators.length]?.toString() ?? null;
            }
        } catch { /* best-effort */ }
        return { author, extrinsicCount: block.extrinsics.length, hash: hash.toHex(), number, timestamp: ts };
    } catch {
        return null;
    }
}

export default function BlocksPage() {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();
    const searchParams = useSearchParams();

    const [connected, setConnected] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [blocks, setBlocks] = useState<BlockRow[]>([]);
    const [fetching, setFetching] = useState(false);
    const [page, setPage] = useState(0);
    const [pageSize, setPageSize] = useState<PageSize>(25);
    const [tip, setTip] = useState(0);

    const apiRef = useRef<ApiPromise | null>(null);
    const tipRef = useRef(0);
    const pageRef = useRef(0);
    const pageSizeRef = useRef<PageSize>(25);
    const fetchIdRef = useRef(0);
    const unsubRef = useRef<(() => void) | undefined>(undefined);

    const doFetch = useCallback(async (api: ApiPromise, currentTip: number, p: number, size: PageSize) => {
        const id = ++fetchIdRef.current;
        setFetching(true);
        try {
            const from = Math.max(0, currentTip - p * size);
            const to = Math.max(0, from - size + 1);
            const nums: number[] = [];
            for (let n = from; n >= to; n--) nums.push(n);
            const rows = (await Promise.all(nums.map(n => fetchBlockRow(api, n)))).filter(Boolean) as BlockRow[];
            if (fetchIdRef.current !== id) return;
            setBlocks(rows);
        } finally {
            if (fetchIdRef.current === id) setFetching(false);
        }
    }, []);

    const navigate = useCallback((newPage: number) => {
        pageRef.current = newPage;
        setPage(newPage);
        if (apiRef.current) doFetch(apiRef.current, tipRef.current, newPage, pageSizeRef.current);
    }, [doFetch]);

    const changePageSize = useCallback((size: PageSize) => {
        pageSizeRef.current = size;
        setPageSize(size);
        if (apiRef.current) doFetch(apiRef.current, tipRef.current, pageRef.current, size);
    }, [doFetch]);

    const start = useCallback(async (sharedApi: ApiPromise) => {
        unsubRef.current?.();
        apiRef.current = sharedApi;
        setConnected(false);
        setErrorMsg(null);
        setPage(0);
        pageRef.current = 0;

        try {
            const header = await sharedApi.rpc.chain.getHeader();
            const initialTip = header.number.toNumber();
            tipRef.current = initialTip;
            setTip(initialTip);
            setConnected(true);

            await doFetch(sharedApi, initialTip, 0, pageSizeRef.current);

            const unsub = await sharedApi.rpc.chain.subscribeNewHeads(async header => {
                const newTip = header.number.toNumber();
                if (newTip <= tipRef.current) return;
                tipRef.current = newTip;
                setTip(newTip);
                if (pageRef.current === 0) doFetch(sharedApi, newTip, 0, pageSizeRef.current);
            });
            unsubRef.current = unsub as unknown as () => void;
        } catch (err: unknown) {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load blocks');
        }
    }, [doFetch]);

    useEffect(() => {
        if (!api) return;
        start(api);
        return () => { unsubRef.current?.(); };
    }, [api, start]);

    if (clusterStatus === ClusterStatus.Failure)
        return <PageContainer variant="pulled-up"><ErrorCard text="RPC not responding." /></PageContainer>;

    if (!connected && !errorMsg)
        return <PageContainer variant="pulled-up"><LoadingCard message="Connecting to chain…" /></PageContainer>;

    if (errorMsg)
        return <PageContainer variant="pulled-up"><ErrorCard text={errorMsg} retry={() => api && start(api)} /></PageContainer>;

    const pageFrom = Math.max(0, tip - page * pageSize);
    const pageTo = Math.max(0, pageFrom - pageSize + 1);
    const totalPages = tip > 0 ? Math.ceil((tip + 1) / pageSize) : 1;
    const isFirstPage = page === 0;
    const isLastPage = pageTo === 0;

    return (
        <PageContainer variant="pulled-up">
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700">Chain</h6>
                    <h2 className="e-mb-0 e-flex e-items-center e-gap-2">
                        Blocks
                        {isFirstPage && (
                            <span className="e-inline-block e-h-2 e-w-2 e-rounded-full e-bg-green-500 e-animate-pulse" />
                        )}
                    </h2>
                </div>
            </div>

            <Card ui="dashkit">
                {/* Card header: title + page size */}
                <CardHeader ui="dashkit">
                    <div className="e-flex e-items-center e-justify-between e-flex-wrap e-gap-3">
                        <CardTitle as="h4" ui="dashkit">
                            <Box size={14} className="e-mr-1.5 e-inline-block e-align-middle" />
                            Blocks #{pageTo.toLocaleString()} — #{pageFrom.toLocaleString()}
                        </CardTitle>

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
                    </div>
                </CardHeader>

                {/* Table */}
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
                                            {b.timestamp ? displayTimestamp(b.timestamp, true) : '—'}
                                        </td>
                                        <td className="e-px-4 e-py-3 e-font-mono">{b.extrinsicCount}</td>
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
                        onClick={() => navigate(page - 1)}
                        disabled={isFirstPage || fetching}
                        className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                    >
                        <ChevronLeft size={14} />
                        Newer
                    </button>

                    <span className="e-text-xs e-text-dk-gray-700">
                        Page {page + 1} of ~{totalPages.toLocaleString()}
                        <span className="e-ml-2 e-text-dk-gray-700 e-font-mono">
                            (tip #{tip.toLocaleString()})
                        </span>
                    </span>

                    <button
                        onClick={() => navigate(page + 1)}
                        disabled={isLastPage || fetching}
                        className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                    >
                        Older
                        <ChevronRight size={14} />
                    </button>
                </div>
            </Card>
        </PageContainer>
    );
}
