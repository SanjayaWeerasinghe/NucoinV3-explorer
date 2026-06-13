'use client';

import { useDisclosure } from '@mantine/hooks';
import { cn } from '@shared/utils';
import { useClusterPath } from '@utils/url';
import Link from 'next/link';
import { useSelectedLayoutSegments } from 'next/navigation';
import React, { ReactNode } from 'react';
import { Menu } from 'react-feather';

import { NavbarItem, NavbarLink, NavbarList } from '@/app/shared/ui/Navbar';

import { ClusterStatusButton } from './ClusterStatusButton';

export interface INavbarProps {
    children?: ReactNode;
}

export function Navbar({ children }: INavbarProps) {
    const [navOpened, navHandlers] = useDisclosure(false);
    const homePath = useClusterPath({ pathname: '/' });
    const extrinsicsPath = useClusterPath({ pathname: '/tx' });
    const blocksPath = useClusterPath({ pathname: '/block' });
    const selectedLayoutSegments = useSelectedLayoutSegments();

    return (
        <nav className="e-flex e-flex-wrap e-items-center e-bg-dk-gray-800-dark e-py-3 e-text-dk-white">
            <div
                // Per-breakpoint max-widths mirror Bootstrap `.container` (sm 540 / md 720 / lg 960 / xl 1140 / xxl 1320) so logo + links land in the same gutter as before the shell migration.
                className="e-mx-auto e-flex e-w-full e-flex-wrap e-items-center e-justify-between e-px-6 sm:e-max-w-[540px] md:e-max-w-[720px] lg:e-max-w-[960px] xl:e-max-w-[1140px] xxl:e-max-w-[1320px]"
            >
                <Link href={homePath} className="e-flex e-items-center e-gap-2 e-no-underline">
                    <span className="e-text-xl e-font-bold e-tracking-tight e-text-dk-white">
                        ⬡ NRA Freedom Blockchain
                    </span>
                </Link>

                <button
                    type="button"
                    aria-label="Toggle navigation"
                    onClick={navHandlers.toggle}
                    className="e-rounded-dk e-border e-border-solid e-border-transparent e-bg-transparent e-px-0 e-py-1 e-text-dk-gray-700 lg:e-hidden"
                >
                    <Menu size={24} aria-hidden />
                </button>

                <div
                    className="e-flex e-hidden e-h-full e-grow e-items-center e-pl-6 e-pr-2 xl:e-block"
                    style={{ minWidth: 0 }}
                >
                    {children}
                </div>

                <div
                    className={cn(
                        'e-ml-auto e-shrink-0',
                        navOpened
                            ? 'e-flex e-w-full e-flex-col'
                            : 'e-hidden lg:e-flex lg:e-w-auto lg:e-flex-row lg:e-items-center',
                    )}
                >
                    <NavbarList className="e-mr-auto e-flex-col lg:e-flex-row">
                        <NavbarItem>
                            <NavbarLink asChild active={selectedLayoutSegments[0] === 'tx'}>
                                <Link href={extrinsicsPath}>Extrinsics</Link>
                            </NavbarLink>
                        </NavbarItem>
                        <NavbarItem>
                            <NavbarLink asChild active={selectedLayoutSegments[0] === 'block'}>
                                <Link href={blocksPath}>Blocks</Link>
                            </NavbarLink>
                        </NavbarItem>
                    </NavbarList>
                </div>

                <div className="e-ml-[3px] e-hidden e-shrink-0 lg:e-block">
                    <ClusterStatusButton />
                </div>
            </div>
        </nav>
    );
}
