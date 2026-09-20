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
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, User, Zap } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { BaseTable } from '@/app/shared/ui/Table';
import type { IndexedExtrinsic, ExtrinsicsCursor, IndexedTransfer, TransfersCursor } from '@/app/shared/lib/indexer-db';

// ─── Types ──────────────────────────────────────────────────────────────────

type AccountInfo = {
    address: string;
    nonce: number;
    free: bigint;
    reserved: bigint;
    total: bigint;
    isValidator: boolean;
};

const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = typeof PAGE_SIZES[number];
const NUC = 10n ** 18n;

async function fetchTransfers(address: string, cursor: TransfersCursor, pageSize: PageSize) {
    const params = new URLSearchParams({ pageSize: String(pageSize) });
    if (cursor) {
        params.set('cursorBlock', String(cursor.blockNumber));
        params.set('cursorEvent', String(cursor.eventIndex));
    }
    const res = await fetch(`/api/address/${address}/transfers?${params.toString()}`);
    if (!res.ok) throw new Error(`Failed to load transfers (${res.status})`);
    return res.json() as Promise<{ rows: IndexedTransfer[]; nextCursor: TransfersCursor }>;
}

async function fetchSignedExtrinsics(address: string, cursor: ExtrinsicsCursor, pageSize: PageSize) {
    const params = new URLSearchParams({ pageSize: String(pageSize), signer: address });
    if (cursor) {
        params.set('cursorBlock', String(cursor.blockNumber));
        params.set('cursorIndex', String(cursor.extIndex));
    }
    const res = await fetch(`/api/extrinsics?${params.toString()}`);
    if (!res.ok) throw new Error(`Failed to load extrinsics (${res.status})`);
    return res.json() as Promise<{ rows: IndexedExtrinsic[]; nextCursor: ExtrinsicsCursor }>;
}

// ─── Component ──────────────────────────────────────────────────────────────

export function AddressPageClient({ address }: { address: string }) {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();

    const [account, setAccount] = useState<AccountInfo | null>(null);
    const [accountError, setAccountError] = useState<string | null>(null);

    const loadAccount = useCallback(async (sharedApi: any) => {
        setAccount(null);
        setAccountError(null);
        try {
            const accountData = await sharedApi.query.system.account(address);
            const { nonce, data } = accountData as any;
            const free = BigInt(data.free.toString());
            const reserved = BigInt(data.reserved.toString());

            let isValidator = false;
            try {
                const validators = await (sharedApi.query as any).aura?.authorities();
                if (validators) isValidator = validators.some((v: any) => v.toString() === address);
            } catch { /* best-effort */ }

            setAccount({ address, free, isValidator, nonce: nonce.toNumber(), reserved, total: free + reserved });
        } catch (err: unknown) {
            setAccountError(err instanceof Error ? err.message : 'Failed to load account');
        }
    }, [address]);

    useEffect(() => {
        if (api) loadAccount(api);
    }, [api, loadAccount]);

    if (clusterStatus === ClusterStatus.Failure)
        return <PageContainer variant="pulled-up"><ErrorCard text="RPC not responding." /></PageContainer>;
    if (!account && !accountError)
        return <PageContainer variant="pulled-up"><LoadingCard message="Loading account…" /></PageContainer>;
    if (accountError)
        return <PageContainer variant="pulled-up"><ErrorCard text={accountError} retry={() => api && loadAccount(api)} /></PageContainer>;
    if (!account) return null;

    return (
        <PageContainer variant="pulled-up">
            {/* Header */}
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700">Account</h6>
                    <h2 className="e-mb-0 e-break-all e-text-xl e-font-mono e-flex e-items-center e-gap-3">
                        <User size={18} className="e-shrink-0 e-text-accent-700" />
                        {account.address}
                        {account.isValidator && (
                            <Badge className="e-bg-accent-700 e-text-white e-text-xs e-shrink-0">Validator</Badge>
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
                        <BaseTable.Cell className="e-w-full">Address</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">{account.address}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Free Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{formatNuc(account.free)}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Reserved Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{formatNuc(account.reserved)}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Total Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-font-bold">{formatNuc(account.total)}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Nonce</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{account.nonce}</BaseTable.Cell>
                    </BaseTable.Row>
                </TableCardBody>
            </Card>

            <TransferHistoryCard address={address} />
            <SignedExtrinsicsCard address={address} />
        </PageContainer>
    );
}

// ─── Transfer History ───────────────────────────────────────────────────────

function TransferHistoryCard({ address }: { address: string }) {
    const searchParams = useSearchParams();
    const [rows, setRows] = useState<IndexedTransfer[]>([]);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [fetching, setFetching] = useState(true);
    const [pageSize, setPageSize] = useState<PageSize>(25);
    const [pageIndex, setPageIndex] = useState(0);

    const cursorStack = useRef<TransfersCursor[]>([null]);
    const fetchIdRef = useRef(0);

    const load = useCallback(async (cursor: TransfersCursor, size: PageSize) => {
        const id = ++fetchIdRef.current;
        setFetching(true);
        try {
            const page = await fetchTransfers(address, cursor, size);
            if (fetchIdRef.current !== id) return;
            setRows(page.rows);
            setErrorMsg(null);
        } catch (err: unknown) {
            if (fetchIdRef.current !== id) return;
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load transfers');
        } finally {
            if (fetchIdRef.current === id) setFetching(false);
        }
    }, [address]);

    useEffect(() => {
        cursorStack.current = [null];
        setPageIndex(0);
        load(null, pageSize);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [address]);

    const goNewer = useCallback(() => {
        if (pageIndex === 0) return;
        const newIndex = pageIndex - 1;
        setPageIndex(newIndex);
        load(cursorStack.current[newIndex], pageSize);
    }, [pageIndex, pageSize, load]);

    const goOlder = useCallback(() => {
        const lastRow = rows[rows.length - 1];
        if (!lastRow) return;
        const nextCursor: TransfersCursor = { blockNumber: lastRow.blockNumber, eventIndex: lastRow.eventIndex };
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

    const isFirstPage = pageIndex === 0;
    const isLastPage = rows.length < pageSize;

    return (
        <Card ui="dashkit" className="e-mb-6">
            <CardHeader ui="dashkit">
                <div className="e-flex e-items-center e-justify-between e-flex-wrap e-gap-3">
                    <CardTitle as="h3" ui="dashkit">Transfer History</CardTitle>
                    <div className="e-flex e-items-center e-gap-2 e-text-xs e-text-dk-gray-700">
                        <span>Per page:</span>
                        {PAGE_SIZES.map(s => (
                            <button key={s}
                                onClick={() => changePageSize(s)}
                                disabled={fetching}
                                className={`e-px-3 e-py-1 e-rounded e-text-xs e-font-mono e-transition-colors disabled:e-opacity-50 ${
                                    pageSize === s ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-gray-700 hover:e-text-dk-white'
                                }`}
                            >{s}</button>
                        ))}
                    </div>
                </div>
            </CardHeader>

            {errorMsg ? (
                <CardBody ui="dashkit" className="e-text-center e-text-destructive">{errorMsg}</CardBody>
            ) : rows.length === 0 && fetching ? (
                <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700 e-animate-pulse">Loading…</CardBody>
            ) : rows.length === 0 ? (
                <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">No transfers found</CardBody>
            ) : (
                <div className="e-overflow-x-auto">
                    <table className="e-w-full e-text-sm">
                        <thead>
                            <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                <th className="e-px-4 e-py-2 e-font-medium">Block</th>
                                <th className="e-px-4 e-py-2 e-font-medium">Type</th>
                                <th className="e-px-4 e-py-2 e-font-medium">Invoked By</th>
                                <th className="e-px-4 e-py-2 e-font-medium">Counterparty</th>
                                <th className="e-px-4 e-py-2 e-font-medium e-text-right">Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(t => {
                                const eventPath = pickClusterParams(`/event/${t.blockNumber}/${t.eventIndex}`, searchParams ?? undefined);
                                const cpPath = t.counterparty
                                    ? pickClusterParams(`/address/${t.counterparty}`, searchParams ?? undefined)
                                    : null;
                                return (
                                    <tr key={`${t.blockNumber}-${t.eventIndex}`}
                                        className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800">
                                        <td className="e-px-4 e-py-3 e-font-mono">
                                            <Link href={eventPath} className="e-text-accent-700 hover:e-text-accent-500">
                                                #{t.blockNumber.toLocaleString()}
                                            </Link>
                                            {t.invokedAuto && (
                                                <Zap size={11} className="e-inline e-ml-1 e-text-yellow-400" title="Automatic — on_initialize" />
                                            )}
                                        </td>
                                        <td className="e-px-4 e-py-3">
                                            {t.direction === 'in'     && <span className="e-flex e-items-center e-gap-1 e-text-green-400"><ArrowDownLeft size={14} /> IN</span>}
                                            {t.direction === 'out'    && <span className="e-flex e-items-center e-gap-1 e-text-red-400"><ArrowUpRight size={14} /> OUT</span>}
                                            {t.direction === 'minted' && <span className="e-flex e-items-center e-gap-1 e-text-accent-700"><Zap size={14} /> MINT</span>}
                                            {t.direction === 'burned' && <span className="e-flex e-items-center e-gap-1 e-text-dk-gray-700"><ArrowUpRight size={14} /> BURN</span>}
                                        </td>
                                        <td className="e-px-4 e-py-3 e-font-mono e-text-xs">
                                            <span className="e-bg-dk-gray-800 e-rounded e-px-1.5 e-py-0.5 e-text-dk-white">{t.invokerSection}</span>
                                            <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                            <span className="e-text-dk-white">{t.invokerMethod}</span>
                                            {t.invokedAuto && <span className="e-ml-1 e-text-dk-gray-700 e-text-[10px]">(auto)</span>}
                                        </td>
                                        <td className="e-px-4 e-py-3 e-font-mono e-text-xs">
                                            {cpPath && t.counterparty ? (
                                                <Link href={cpPath} className="e-text-accent-700 hover:e-text-accent-500 e-break-all">
                                                    {t.counterparty.slice(0, 8)}…{t.counterparty.slice(-6)}
                                                </Link>
                                            ) : (
                                                <span className="e-text-dk-gray-700">
                                                    {t.direction === 'minted' ? '(coinissuance)' : '(protocol)'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="e-px-4 e-py-3 e-font-mono e-text-right e-font-medium">
                                            <span className={t.direction === 'in' || t.direction === 'minted' ? 'e-text-green-400' : 'e-text-red-400'}>
                                                {t.direction === 'out' || t.direction === 'burned' ? '−' : '+'}
                                                {formatNuc(BigInt(t.amount))}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            <div className="e-px-4 e-py-3 e-border-0 e-border-t e-border-solid e-border-dk-gray-700-dark e-flex e-items-center e-justify-between">
                <button
                    onClick={goNewer}
                    disabled={isFirstPage || fetching}
                    className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                >
                    <ChevronLeft size={14} /> Newer
                </button>
                <span className="e-text-xs e-text-dk-gray-700">Page {pageIndex + 1}</span>
                <button
                    onClick={goOlder}
                    disabled={isLastPage || fetching}
                    className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                >
                    Older <ChevronRight size={14} />
                </button>
            </div>
        </Card>
    );
}

// ─── Signed Extrinsics ──────────────────────────────────────────────────────

function SignedExtrinsicsCard({ address }: { address: string }) {
    const searchParams = useSearchParams();
    const [rows, setRows] = useState<IndexedExtrinsic[]>([]);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [fetching, setFetching] = useState(true);
    const [pageIndex, setPageIndex] = useState(0);
    const pageSize: PageSize = 25;

    const cursorStack = useRef<ExtrinsicsCursor[]>([null]);
    const fetchIdRef = useRef(0);

    const load = useCallback(async (cursor: ExtrinsicsCursor) => {
        const id = ++fetchIdRef.current;
        setFetching(true);
        try {
            const page = await fetchSignedExtrinsics(address, cursor, pageSize);
            if (fetchIdRef.current !== id) return;
            setRows(page.rows);
            setErrorMsg(null);
        } catch (err: unknown) {
            if (fetchIdRef.current !== id) return;
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load extrinsics');
        } finally {
            if (fetchIdRef.current === id) setFetching(false);
        }
    }, [address]);

    useEffect(() => {
        cursorStack.current = [null];
        setPageIndex(0);
        load(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [address]);

    const goNewer = useCallback(() => {
        if (pageIndex === 0) return;
        const newIndex = pageIndex - 1;
        setPageIndex(newIndex);
        load(cursorStack.current[newIndex]);
    }, [pageIndex, load]);

    const goOlder = useCallback(() => {
        const lastRow = rows[rows.length - 1];
        if (!lastRow) return;
        const nextCursor: ExtrinsicsCursor = { blockNumber: lastRow.blockNumber, extIndex: lastRow.extIndex };
        const newIndex = pageIndex + 1;
        if (cursorStack.current.length <= newIndex) cursorStack.current.push(nextCursor);
        else cursorStack.current[newIndex] = nextCursor;
        setPageIndex(newIndex);
        load(nextCursor);
    }, [pageIndex, rows, load]);

    const isFirstPage = pageIndex === 0;
    const isLastPage = rows.length < pageSize;

    return (
        <Card ui="dashkit" className="e-mb-6">
            <CardHeader ui="dashkit">
                <CardTitle as="h3" ui="dashkit">Signed Extrinsics</CardTitle>
            </CardHeader>
            {errorMsg ? (
                <CardBody ui="dashkit" className="e-text-center e-text-destructive">{errorMsg}</CardBody>
            ) : rows.length === 0 && fetching ? (
                <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700 e-animate-pulse">Loading…</CardBody>
            ) : rows.length === 0 ? (
                <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">No signed extrinsics found</CardBody>
            ) : (
                <div className="e-overflow-x-auto">
                    <table className="e-w-full e-text-sm">
                        <thead>
                            <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                <th className="e-px-4 e-py-2 e-font-medium">Index</th>
                                <th className="e-px-4 e-py-2 e-font-medium">Block</th>
                                <th className="e-px-4 e-py-2 e-font-medium">Pallet · Call</th>
                                <th className="e-px-4 e-py-2 e-font-medium e-hidden md:e-table-cell">Hash</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(ext => {
                                const isDnc = ext.section === 'digitalNotarizedContract';
                                const txPath = pickClusterParams(`/tx/${ext.extHash}`, searchParams ?? undefined, new URLSearchParams({ block: String(ext.blockNumber) }));
                                const blockPath = pickClusterParams(`/block/${ext.blockNumber}`, searchParams ?? undefined);
                                return (
                                    <tr key={`${ext.blockNumber}-${ext.extIndex}`}
                                        className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800">
                                        <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700">{ext.blockNumber}-{ext.extIndex}</td>
                                        <td className="e-px-4 e-py-3 e-font-mono">
                                            <Link href={blockPath} className="e-text-accent-700 hover:e-text-accent-500">#{ext.blockNumber.toLocaleString()}</Link>
                                        </td>
                                        <td className="e-px-4 e-py-3">
                                            <span className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${isDnc ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-white'}`}>{ext.section}</span>
                                            <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                            <span className="e-font-mono e-text-xs e-text-dk-white">{ext.method}</span>
                                            {ext.success === false && (
                                                <Badge variant="destructive" className="e-ml-2 e-text-[10px]">failed</Badge>
                                            )}
                                        </td>
                                        <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden md:e-table-cell">
                                            <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">{ext.extHash.slice(0, 10)}…{ext.extHash.slice(-8)}</Link>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            <div className="e-px-4 e-py-3 e-border-0 e-border-t e-border-solid e-border-dk-gray-700-dark e-flex e-items-center e-justify-between">
                <button
                    onClick={goNewer}
                    disabled={isFirstPage || fetching}
                    className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                >
                    <ChevronLeft size={14} /> Newer
                </button>
                <span className="e-text-xs e-text-dk-gray-700">Page {pageIndex + 1}</span>
                <button
                    onClick={goOlder}
                    disabled={isLastPage || fetching}
                    className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                >
                    Older <ChevronRight size={14} />
                </button>
            </div>
        </Card>
    );
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatNuc(planck: bigint): string {
    if (planck === 0n) return '0 NUC';
    const whole = planck / NUC;
    const frac  = planck % NUC;
    if (frac === 0n) return `${whole.toLocaleString()} NUC`;
    const fracStr = frac.toString().padStart(18, '0').slice(0, 4).replace(/0+$/, '');
    return `${whole.toLocaleString()}.${fracStr} NUC`;
}
