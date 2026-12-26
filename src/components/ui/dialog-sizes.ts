/**
 * The only widths a dialog may take. Below `sm` every size fills the viewport
 * minus a 1rem gutter on each side. `AlertDialogContent` uses `default`.
 */
export const dialogContentSizes = {
  default: 'sm:max-w-lg',
  wide: 'sm:max-w-5xl',
} as const;
