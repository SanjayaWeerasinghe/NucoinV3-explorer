import { NextResponse } from 'next/server';

import { queryExtrinsics } from '@/app/shared/lib/indexer-db';

const MAX_PAGE_SIZE = 200;

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);

    const section = searchParams.get('section')?.trim() || undefined;
    const signer = searchParams.get('signer')?.trim() || undefined;
    const pageSizeParam = Number(searchParams.get('pageSize'));
    const pageSize = Number.isFinite(pageSizeParam) && pageSizeParam > 0
        ? Math.min(pageSizeParam, MAX_PAGE_SIZE)
        : 25;

    const cursorBlock = searchParams.get('cursorBlock');
    const cursorIndex = searchParams.get('cursorIndex');
    const cursor = cursorBlock !== null && cursorIndex !== null
        ? { blockNumber: Number(cursorBlock), extIndex: Number(cursorIndex) }
        : null;

    try {
        const page = await queryExtrinsics({ section, signer, cursor, pageSize });
        return NextResponse.json(page);
    } catch (err) {
        console.error('GET /api/extrinsics failed:', err);
        return NextResponse.json({ error: 'Failed to query indexed extrinsics' }, { status: 500 });
    }
}
