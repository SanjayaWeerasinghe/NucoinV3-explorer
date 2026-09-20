import { NextResponse } from 'next/server';

import { queryBlocks } from '@/app/shared/lib/indexer-db';

const MAX_PAGE_SIZE = 200;

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);

    const pageSizeParam = Number(searchParams.get('pageSize'));
    const pageSize = Number.isFinite(pageSizeParam) && pageSizeParam > 0
        ? Math.min(pageSizeParam, MAX_PAGE_SIZE)
        : 25;

    const cursorParam = searchParams.get('cursor');
    const cursor = cursorParam !== null ? Number(cursorParam) : undefined;

    try {
        const page = await queryBlocks({ cursor, pageSize });
        return NextResponse.json(page);
    } catch (err) {
        console.error('GET /api/blocks failed:', err);
        return NextResponse.json({ error: 'Failed to query indexed blocks' }, { status: 500 });
    }
}
