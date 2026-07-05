import { NextResponse } from 'next/server';
export async function GET() {
    return NextResponse.json({ country: null, success: false }, { status: 404 });
}
