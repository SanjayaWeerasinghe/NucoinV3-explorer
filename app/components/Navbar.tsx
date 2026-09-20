'use client';

import { useDisclosure } from '@mantine/hooks';
import { cn } from '@shared/utils';
import { pickClusterParams, useClusterPath } from '@utils/url';
import Link from 'next/link';
import { useSelectedLayoutSegments, useSearchParams } from 'next/navigation';
import React, { ReactNode } from 'react';
import { ChevronDown, Menu } from 'react-feather';

import { Popover, PopoverContent, PopoverTrigger } from '@/app/components/shared/ui/popover';
import { PALLETS } from '@/app/shared/model/pallets';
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
                        ⬡ NUCoin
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
                        <NavbarItem>
                            <PalletsDropdown active={selectedLayoutSegments[0] === 'pallet'} />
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

function PalletsDropdown({ active }: { active: boolean }) {
    const searchParams = useSearchParams();

    return (
        <Popover>
            <PopoverTrigger
                data-active={active ? 'true' : 'false'}
                className="e-inline-flex e-cursor-pointer e-items-center e-gap-1 e-border-0 e-bg-transparent e-p-0 e-font-inherit e-block e-px-2 e-py-2.5 e-text-dk-gray-700 hover:e-text-dk-white data-[active=true]:e-text-dk-white"
            >
                Pallets <ChevronDown size={12} aria-hidden />
            </PopoverTrigger>
            <PopoverContent align="start" className="e-w-auto e-min-w-[14rem] e-p-1">
                {PALLETS.map(pallet => (
                    <Link
                        key={pallet.section}
                        href={pickClusterParams(`/pallet/${pallet.section}`, searchParams ?? undefined)}
                        className="e-block e-rounded e-px-3 e-py-2 e-text-sm e-no-underline e-text-outer-space-200 hover:e-bg-outer-space-800 hover:e-text-white"
                    >
                        {pallet.label}
                    </Link>
                ))}
            </PopoverContent>
        </Popover>
    );
}
