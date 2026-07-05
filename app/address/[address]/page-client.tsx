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
import { User } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { BaseTable } from '@/app/shared/ui/Table';

// ─── Types ─────────────────────────────────────────────────────────────────

type AccountInfo = {
    address: string;
    nonce: number;
    free: bigint;
    reserved: bigint;
    total: bigint;
    isValidator: boolean;
};

type ExtRow = {
    blockNumber: number;
    index: number;
    hash: string;
    section: string;
    method: string;
    tip: bigint | null;
};

type Phase =
    | { status: 'connecting' }
    | { status: 'loading'; progress: string }
    | { status: 'ready'; account: AccountInfo; extrinsics: ExtRow[] }
    | { status: 'not_found' }
    | { status: 'error'; message: string };

const SCAN_DEPTH = 100;
const SCAN_BATCH = 20;

// ─── Component ─────────────────────────────────────────────────────────────

export function AddressPageClient({ address }: { address: string }) {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();
    const searchParams = useSearchParams();
    const [phase, setPhase] = useState<Phase>({ status: 'connecting' });

    const load = useCallback(async (sharedApi: typeof api) => {
        if (!sharedApi) return;
        setPhase({ status: 'connecting' });

        try {
            // Fetch account info
            const accountData = await sharedApi.query.system.account(address);
            const { nonce, data } = accountData as any;
            const free = BigInt(data.free.toString());
            const reserved = BigInt(data.reserved.toString());
            const total = free + reserved;

            // Check if validator
            let isValidator = false;
            try {
                const validators = await (sharedApi.query as any).aura?.authorities();
                if (validators) {
                    isValidator = validators.some((v: any) => v.toString() === address);
                }
            } catch { /* best-effort */ }

            const account: AccountInfo = {
                address,
                free,
                isValidator,
                nonce: nonce.toNumber(),
                reserved,
                total,
            };

            // Scan recent blocks for extrinsics signed by this address
            const header = await sharedApi.rpc.chain.getHeader();
            const best = header.number.toNumber();
            const startBlock = Math.max(0, best - SCAN_DEPTH);
            const found: ExtRow[] = [];

            for (let bn = best; bn >= startBlock; bn -= SCAN_BATCH) {
                const batch = Array.from({ length: SCAN_BATCH }, (_, i) => bn - i).filter(n => n >= startBlock);
                setPhase({ status: 'loading', progress: `Scanning block #${bn.toLocaleString()}…` });

                await Promise.all(batch.map(async n => {
                    try {
                        const hash = await sharedApi.rpc.chain.getBlockHash(n);
                        if (hash.isEmpty) return;
                        const { block: { extrinsics } } = await sharedApi.rpc.chain.getBlock(hash);
                        extrinsics.forEach((ext, i) => {
                            if (ext.isSigned && ext.signer.toString() === address) {
                                found.push({
                                    blockNumber: n,
                                    hash: ext.hash.toHex(),
                                    index: i,
                                    method: ext.method.method,
                                    section: ext.method.section,
                                    tip: BigInt(ext.tip.toString()),
                                });
                            }
                        });
                    } catch { /* skip */ }
                }));
            }

            found.sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index);

            setPhase({ status: 'ready', account, extrinsics: found });
        } catch (err: unknown) {
            setPhase({ status: 'error', message: err instanceof Error ? err.message : 'Failed to load account' });
        }
    }, [address]);

    useEffect(() => {
        if (api) load(api);
    }, [api, load]);

    if (clusterStatus === ClusterStatus.Failure)
        return <PageContainer variant="pulled-up"><ErrorCard text="RPC not responding." /></PageContainer>;

    if (phase.status === 'connecting')
        return <PageContainer variant="pulled-up"><LoadingCard message="Connecting to node…" /></PageContainer>;

    if (phase.status === 'loading')
        return <PageContainer variant="pulled-up"><LoadingCard message={phase.progress} /></PageContainer>;

    if (phase.status === 'error')
        return <PageContainer variant="pulled-up"><ErrorCard text={phase.message} retry={() => load(api)} /></PageContainer>;

    if (phase.status === 'not_found')
        return <PageContainer variant="pulled-up"><ErrorCard text={`Account ${address} not found`} /></PageContainer>;

    const { account, extrinsics } = phase;
    const isDnc = (section: string) =>
        section === 'digitalNotarizedContract' || section === 'digital_notarized_contract';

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

            {/* Account Overview */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">Overview</CardTitle>
                </CardHeader>
                <TableCardBody>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Address</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">
                            {account.address}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Free Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">
                            {formatBalance(account.free)}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Reserved Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">
                            {formatBalance(account.reserved)}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Total Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-font-bold">
                            {formatBalance(account.total)}
                        </BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Nonce</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{account.nonce}</BaseTable.Cell>
                    </BaseTable.Row>
                </TableCardBody>
            </Card>

            {/* Extrinsic History */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">
                        Extrinsic History
                        <span className="e-ml-2 e-text-sm e-font-normal e-text-dk-gray-700">
                            (last {SCAN_DEPTH} blocks)
                        </span>
                    </CardTitle>
                </CardHeader>

                {extrinsics.length === 0 ? (
                    <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">
                        No extrinsics found in the last {SCAN_DEPTH} blocks
                    </CardBody>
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
                                {extrinsics.map(ext => {
                                    const isNra = isDnc(ext.section);
                                    const txPath = pickClusterParams(
                                        `/tx/${ext.hash}`,
                                        searchParams ?? undefined,
                                        new URLSearchParams({ block: String(ext.blockNumber) }),
                                    );
                                    const blockPath = pickClusterParams(
                                        `/block/${ext.blockNumber}`,
                                        searchParams ?? undefined,
                                    );
                                    return (
                                        <tr
                                            key={`${ext.blockNumber}-${ext.index}`}
                                            className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800"
                                        >
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700">
                                                {ext.blockNumber}-{ext.index}
                                            </td>
                                            <td className="e-px-4 e-py-3 e-font-mono">
                                                <Link href={blockPath} className="e-text-accent-700 hover:e-text-accent-500">
                                                    #{ext.blockNumber.toLocaleString()}
                                                </Link>
                                            </td>
                                            <td className="e-px-4 e-py-3">
                                                <span className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${isNra ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-white'}`}>
                                                    {ext.section}
                                                </span>
                                                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                                <span className="e-font-mono e-text-xs e-text-dk-white">{ext.method}</span>
                                            </td>
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden md:e-table-cell">
                                                <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">
                                                    {ext.hash.slice(0, 10)}…{ext.hash.slice(-8)}
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </PageContainer>
    );
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function formatBalance(planck: bigint): string {
    // Display raw planck units — replace with token decimals once known
    if (planck === 0n) return '0';
    const str = planck.toString();
    // Insert comma separators
    return str.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
