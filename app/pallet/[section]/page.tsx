'use client';

import { use } from 'react';

import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { findPalletBySection } from '@/app/shared/model/pallets';

import { ExtrinsicsFeed } from '../../tx/ExtrinsicsFeed';

export default function PalletPage({ params }: { params: Promise<{ section: string }> }) {
    const { section } = use(params);
    const pallet = findPalletBySection(section);

    if (!pallet) {
        return (
            <PageContainer variant="pulled-up">
                <div className="e-py-10 e-text-center e-text-sm e-text-dk-gray-700">
                    Unknown pallet &ldquo;{section}&rdquo;.
                </div>
            </PageContainer>
        );
    }

    return <ExtrinsicsFeed title={pallet.label} filterSection={pallet.section} />;
}
