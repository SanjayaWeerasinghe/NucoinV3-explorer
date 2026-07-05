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
import { ChevronLeft, ChevronRight, Zap } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';

// ─── Types ─────────────────────────────────────────────────────────────────

type ExtRow = {
    id: string;
    blockNumber: number;
    index: number;
    hash: string;
    section: string;
    method: string;
    signer: string | null;
    isSigned: boolean;
    timestamp: number | null;
};

const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = typeof PAGE_SIZES[number];

// ─── Helpers ───────────────────────────────────────────────────────────────

async function extractBlockExtrinsics(api: ApiPromise, blockNumber: number): Promise<ExtRow[]> {
    try {
        const hash = await api.rpc.chain.getBlockHash(blockNumber);
        if (hash.isEmpty) return [];
        const [{ block }, tsCodec] = await Promise.all([
            api.rpc.chain.getBlock(hash),
            api.query.timestamp.now.at(hash),
        ]);
        const ts = Number(tsCodec.toString()) || null;
        return block.extrinsics.map((ext, index) => ({
            blockNumber,
            hash: ext.hash.toHex(),
            id: `${blockNumber}-${index}`,
            index,
            isSigned: ext.isSigned,
            method: ext.method.method,
            section: ext.method.section,
            signer: ext.isSigned ? ext.signer.toString() : null,
            timestamp: ts,
        }));
    } catch {
        return [];
    }
}

// ─── Page ──────────────────────────────────────────────────────────────────

export default function ExtrinsicsPage() {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();
    const searchParams = useSearchParams();

    const [connected, setConnected] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [rows, setRows] = useState<ExtRow[]>([]);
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
            const fetched = (await Promise.all(nums.map(n => extractBlockExtrinsics(api, n)))).flat();
            fetched.sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index);
            if (fetchIdRef.current !== id) return;
            setRows(fetched);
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
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load extrinsics');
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
                        Extrinsics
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
                            <Zap size={14} className="e-mr-1.5 e-inline-block e-align-middle" />
                            Blocks #{pageTo.toLocaleString()} — #{pageFrom.toLocaleString()} · {rows.length} extrinsics
                        </CardTitle>

                        <div className="e-flex e-items-center e-gap-2 e-text-xs e-text-dk-gray-700">
                            <span>Blocks/page:</span>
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
                {rows.length === 0 && fetching ? (
                    <CardBody ui="dashkit" className="e-flex e-items-center e-justify-center e-py-10">
                        <svg className="e-animate-spin e-text-accent-700" width="32" height="32" viewBox="0 0 32 32" fill="none" aria-label="Loading">
                            <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="3" strokeOpacity="0.2" />
                            <path d="M16 3a13 13 0 0 1 13 13" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                        </svg>
                    </CardBody>
                ) : (
                    <div className="e-overflow-x-auto">
                        <table className="e-w-full e-text-sm">
                            <thead>
                                <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                    <th className="e-px-4 e-py-2 e-font-medium">Index</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Block</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Pallet · Call</th>
                                    <th className="e-px-4 e-py-2 e-font-medium e-hidden md:e-table-cell">Signer</th>
                                    <th className="e-px-4 e-py-2 e-font-medium e-hidden lg:e-table-cell">Time</th>
                                    <th className="e-px-4 e-py-2 e-font-medium e-hidden xl:e-table-cell">Hash</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(row => (
                                    <ExtRowItem key={row.id} row={row} searchParams={searchParams} />
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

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
                        <span className="e-ml-2 e-font-mono">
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

// ─── Row ───────────────────────────────────────────────────────────────────

function ExtRowItem({
    row,
    searchParams,
}: {
    row: ExtRow;
    searchParams: ReturnType<typeof useSearchParams>;
}) {
    const isDnc = row.section === 'digitalNotarizedContract' || row.section === 'digital_notarized_contract';

    const txPath = pickClusterParams(
        `/tx/${row.hash}`,
        searchParams ?? undefined,
        new URLSearchParams({ block: String(row.blockNumber) }),
    );
    const blockPath = pickClusterParams(`/block/${row.blockNumber}`, searchParams ?? undefined);

    return (
        <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800 e-transition-colors">
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700">
                <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">
                    {row.blockNumber}-{row.index}
                </Link>
            </td>
            <td className="e-px-4 e-py-3 e-font-mono">
                <Link href={blockPath} className="e-text-accent-700 hover:e-text-accent-500">
                    #{row.blockNumber.toLocaleString()}
                </Link>
            </td>
            <td className="e-px-4 e-py-3">
                <span className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${isDnc ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-white'}`}>
                    {row.section}
                </span>
                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                <span className="e-font-mono e-text-xs e-text-dk-white">{row.method}</span>
                {!row.isSigned && (
                    <Badge variant="secondary" className="e-ml-2 e-text-[10px] e-opacity-60">inherent</Badge>
                )}
            </td>
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden md:e-table-cell">
                {row.signer ? (
                    <Link
                        href={pickClusterParams(`/address/${row.signer}`, searchParams ?? undefined)}
                        className="e-text-accent-700 hover:e-text-accent-500"
                    >
                        {row.signer.slice(0, 8)}…{row.signer.slice(-6)}
                    </Link>
                ) : (
                    <span className="e-text-dk-gray-700">—</span>
                )}
            </td>
            <td className="e-px-4 e-py-3 e-text-xs e-text-dk-gray-700 e-hidden lg:e-table-cell">
                {row.timestamp ? displayTimestamp(row.timestamp, true) : '—'}
            </td>
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden xl:e-table-cell">
                <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">
                    {row.hash.slice(0, 10)}…{row.hash.slice(-8)}
                </Link>
            </td>
        </tr>
    );
}
