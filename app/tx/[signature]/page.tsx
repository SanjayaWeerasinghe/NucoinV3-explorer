import { SignatureProps } from '@utils/index';
import { Metadata } from 'next/types';

import { ExtrinsicDetailsPageClient } from './page-client';

type Props = Readonly<{
    params: Promise<SignatureProps>;
}>;

export async function generateMetadata(props: Props): Promise<Metadata> {
    const { signature: hash } = await props.params;
    return {
        description: `Details of extrinsic ${hash} on the NUCoin`,
        title: `Extrinsic ${hash.slice(0, 16)}… | NUCoin Explorer`,
    };
}

export default async function ExtrinsicDetailsPage(props: Props) {
    const params = await props.params;
    return <ExtrinsicDetailsPageClient params={params} />;
}
