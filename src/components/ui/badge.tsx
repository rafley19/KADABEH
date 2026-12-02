import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils/cn';

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium tracking-tight',
  {
    variants: {
      variant: {
        default: 'bg-[#111111] text-white',
        secondary: 'bg-[#F5F5F4] text-[#6B6B68] border border-[#EAEAE8]',
        success: 'bg-[#ECFDF3] text-[#166534] border border-[#DCFCE7]',
        warning: 'bg-[#FFFBEB] text-[#92400E] border border-[#FEF3C7]',
        danger: 'bg-[#FEF2F2] text-[#991B1B] border border-[#FEE2E2]',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
