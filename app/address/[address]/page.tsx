import { Metadata } from 'next/types';

import { AddressPageClient } from './page-client';

type Props = Readonly<{ params: Promise<{ address: string }> }>;

export async function generateMetadata(props: Props): Promise<Metadata> {
    const { address } = await props.params;
    return {
        description: `Account details and extrinsic history for ${address} on the NUCoin`,
        title: `Account ${address.slice(0, 12)}… | NUCoin Explorer`,
    };
}

export default async function AddressPage(props: Props) {
    const { address } = await props.params;
    return <AddressPageClient address={address} />;
}
