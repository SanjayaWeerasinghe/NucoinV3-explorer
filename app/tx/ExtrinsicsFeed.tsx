'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { displayTimestamp } from '@utils/date';
import { pickClusterParams } from '@utils/url';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Zap } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import type { IndexedExtrinsic, ExtrinsicsCursor } from '@/app/shared/lib/indexer-db';

// ─── Types ─────────────────────────────────────────────────────────────────

type ExtrinsicsResponse = {
    rows: IndexedExtrinsic[];
    nextCursor: ExtrinsicsCursor;
    hasAnyRows: boolean;
};

const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = typeof PAGE_SIZES[number];

// Refetch page 1 periodically so "recent" data stays fresh without a
// websocket subscription — this now reads from the indexed DB rather than
// scanning the live chain, so freshness is bounded by the indexer's own
// live-sync loop (effectively one block behind finalization).
const LIVE_POLL_MS = 6000;

async function fetchExtrinsics(opts: {
    section?: string;
    cursor: ExtrinsicsCursor;
    pageSize: PageSize;
}): Promise<ExtrinsicsResponse> {
    const params = new URLSearchParams({ pageSize: String(opts.pageSize) });
    if (opts.section) params.set('section', opts.section);
    if (opts.cursor) {
        params.set('cursorBlock', String(opts.cursor.blockNumber));
        params.set('cursorIndex', String(opts.cursor.extIndex));
    }
    const res = await fetch(`/api/extrinsics?${params.toString()}`);
    if (!res.ok) throw new Error(`Failed to load extrinsics (${res.status})`);
    return res.json();
}

// ─── Feed ──────────────────────────────────────────────────────────────────

export type ExtrinsicsFeedProps = {
    /** Page heading and card title prefix. */
    title: string;
    /** When set, only extrinsics from this pallet's `section` are shown. */
    filterSection?: string;
};

export function ExtrinsicsFeed({ title, filterSection }: ExtrinsicsFeedProps) {
    const searchParams = useSearchParams();

    const [rows, setRows] = useState<IndexedExtrinsic[]>([]);
    const [hasAnyRows, setHasAnyRows] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [fetching, setFetching] = useState(true);
    const [pageSize, setPageSize] = useState<PageSize>(25);
    const [pageIndex, setPageIndex] = useState(0);

    // A stack of cursors so "Newer" can step back to any prior page —
    // keyset pagination only naturally supports "next" (older), so we
    // remember where we've been. cursorStack[0] is always null (page 1).
    const cursorStack = useRef<ExtrinsicsCursor[]>([null]);
    const fetchIdRef = useRef(0);

    const load = useCallback(async (cursor: ExtrinsicsCursor, size: PageSize) => {
        const id = ++fetchIdRef.current;
        setFetching(true);
        try {
            const page = await fetchExtrinsics({ section: filterSection, cursor, pageSize: size });
            if (fetchIdRef.current !== id) return;
            setRows(page.rows);
            setHasAnyRows(page.hasAnyRows);
            setErrorMsg(null);
        } catch (err: unknown) {
            if (fetchIdRef.current !== id) return;
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load extrinsics');
        } finally {
            if (fetchIdRef.current === id) setFetching(false);
        }
    }, [filterSection]);

    // Initial load + reload whenever the filtered pallet changes.
    useEffect(() => {
        cursorStack.current = [null];
        setPageIndex(0);
        load(null, pageSize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filterSection]);

    // Keep page 1 fresh without a manual refresh.
    useEffect(() => {
        if (pageIndex !== 0) return;
        const interval = setInterval(() => load(null, pageSize), LIVE_POLL_MS);
        return () => clearInterval(interval);
    }, [pageIndex, pageSize, load]);

    const goNewer = useCallback(() => {
        if (pageIndex === 0) return;
        const newIndex = pageIndex - 1;
        setPageIndex(newIndex);
        load(cursorStack.current[newIndex], pageSize);
    }, [pageIndex, pageSize, load]);

    const goOlder = useCallback(() => {
        const lastRow = rows[rows.length - 1];
        if (!lastRow) return;
        const nextCursor: ExtrinsicsCursor = { blockNumber: lastRow.blockNumber, extIndex: lastRow.extIndex };
        const newIndex = pageIndex + 1;
        if (cursorStack.current.length <= newIndex) cursorStack.current.push(nextCursor);
        else cursorStack.current[newIndex] = nextCursor;
        setPageIndex(newIndex);
        load(nextCursor, pageSize);
    }, [pageIndex, pageSize, rows, load]);

    const changePageSize = useCallback((size: PageSize) => {
        setPageSize(size);
        cursorStack.current = [null];
        setPageIndex(0);
        load(null, size);
    }, [load]);

    if (errorMsg)
        return <PageContainer variant="pulled-up"><ErrorCard text={errorMsg} retry={() => load(cursorStack.current[pageIndex], pageSize)} /></PageContainer>;

    const isFirstPage = pageIndex === 0;
    const isLastPage = rows.length < pageSize;

    return (
        <PageContainer variant="pulled-up">
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700">Chain</h6>
                    <h2 className="e-mb-0 e-flex e-items-center e-gap-2">
                        {title}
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
                            {rows.length} extrinsics
                        </CardTitle>

                        <div className="e-flex e-items-center e-gap-2 e-text-xs e-text-dk-gray-700">
                            <span>Rows/page:</span>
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
                ) : rows.length === 0 ? (
                    <CardBody ui="dashkit" className="e-py-10 e-text-center e-text-sm e-text-dk-gray-700">
                        {hasAnyRows ? 'No more extrinsics.' : `No extrinsics indexed yet${filterSection ? ' for this pallet' : ''}.`}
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
                                    <ExtRowItem key={`${row.blockNumber}-${row.extIndex}`} row={row} searchParams={searchParams} />
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Pagination footer */}
                <div className="e-px-4 e-py-3 e-border-0 e-border-t e-border-solid e-border-dk-gray-700-dark e-flex e-items-center e-justify-between">
                    <button
                        onClick={goNewer}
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
        </PageContainer>
    );
}

// ─── Row ───────────────────────────────────────────────────────────────────

function ExtRowItem({
    row,
    searchParams,
}: {
    row: IndexedExtrinsic;
    searchParams: ReturnType<typeof useSearchParams>;
}) {
    const isDnc = row.section === 'digitalNotarizedContract';

    const txPath = pickClusterParams(
        `/tx/${row.extHash}`,
        searchParams ?? undefined,
        new URLSearchParams({ block: String(row.blockNumber) }),
    );
    const blockPath = pickClusterParams(`/block/${row.blockNumber}`, searchParams ?? undefined);

    return (
        <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800 e-transition-colors">
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700">
                <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">
                    {row.blockNumber}-{row.extIndex}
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
                {row.success === false && (
                    <Badge variant="destructive" className="e-ml-2 e-text-[10px]">failed</Badge>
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
                {row.timestamp ? displayTimestamp(new Date(row.timestamp).getTime(), true) : '—'}
            </td>
            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden xl:e-table-cell">
                <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">
                    {row.extHash.slice(0, 10)}…{row.extHash.slice(-8)}
                </Link>
            </td>
        </tr>
    );
}
