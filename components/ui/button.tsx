import { cva, type VariantProps } from "class-variance-authority";

export const buttonStyle = cva(
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 button-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-brand-deep focus-visible:outline-brand",
        secondary: "border border-border bg-white text-foreground hover:bg-surface",
        danger: "bg-destructive text-destructive-foreground hover:opacity-90 focus-visible:outline-destructive",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

export type ButtonVariant = VariantProps<typeof buttonStyle>["variant"];
